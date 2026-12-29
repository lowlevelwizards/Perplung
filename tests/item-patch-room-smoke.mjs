import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {Predict,CloseCode} from "@colyseus/sdk";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {createOnlineClient,mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {itemIndex,itemsChanged,changedItemIdsSince} from "../src/game/item-index.js";
import {advanceResourceGrowth,berrySource} from "../src/game/forage-growth.js";
import {layoutForWorld} from "../src/game/world.js";

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn)=>{for(let i=0;i<240;i++){const value=fn();if(value)return value;await sleep(50);}throw Error("Item patch timeout");};
let server,connections=[];
try{
  server=await startServer(25697);
  const endpoint="http://127.0.0.1:25697";
  const owner=await connectRoom(endpoint,{create:true});connections.push(owner);
  const client=await createOnlineClient(owner,Predict);
  const join=async n=>{while(connections.length<n)connections.push(await connectRoom(endpoint,{roomId:owner.room.roomId}));};
  await join(4);
  const observer=connections[1],mirror=await observer.checkpoint(),host=matchMaker.getLocalRoomById(owner.room.roomId),w=host.sim.state;
  observer.onState(state=>mirrorState(mirror,state,observer.id,observer.itemChangesSince(mirror.itemRevision,state.itemRevision)));
  const cache=itemIndex(mirror),ownerCache=itemIndex(client.world());
  const after=async revision=>wait(()=>connections.every(c=>c.state().itemRevision>=revision)&&mirror.itemRevision>=revision&&client.world().itemRevision>=revision);
  const seed=Object.values(w.items).slice(0,100).filter(i=>i.location.type==="ground");
  let prior=w.itemRevision;
  for(const item of seed)item.rotation[1]+=.025;
  itemsChanged(w,seed.map(i=>i.id));host.project();await after(w.itemRevision);
  for(const c of connections)assert.deepEqual(new Set(c.itemChangesSince(prior,c.state().itemRevision)),new Set(seed.map(i=>i.id)));
  assert.equal(itemIndex(mirror),cache);assert.equal(itemIndex(client.world()),ownerCache);

  // Exercise the existing confirmed command path with four real sockets.
  const stick=w.items["stick-0"];
  Object.assign(w.players[owner.id].motion,createMotion(stick.x,stick.z));host.project();
  prior=w.itemRevision;assert((await client.command({type:"pickup",id:stick.id})).ok);
  await after(w.itemRevision);
  assert.equal(mirror.items[stick.id].location.playerId,owner.id);
  assert.deepEqual(changedItemIdsSince(mirror,prior),[stick.id]);
  assert.equal(itemIndex(mirror),cache);
  console.log("4 clients: historical rows",observer.state().items.size,"decoded item IDs for pickup",observer.itemChangesSince(prior,observer.state().itemRevision).length);

  // Add four more real sockets only after the large map already exists.
  await join(8);
  const before=w.itemRevision,rows=seed.filter(i=>i.id!==stick.id).slice(0,2);
  for(const item of rows){item.rotation[1]+=.13;itemsChanged(w,[item.id]);}
  host.project();await after(w.itemRevision);
  for(const c of connections)assert.deepEqual(new Set(c.itemChangesSince(before,c.state().itemRevision)),new Set(rows.map(i=>i.id)));
  assert.deepEqual(new Set(changedItemIdsSince(mirror,before)),new Set(rows.map(i=>i.id)));
  console.log("8 clients: historical rows",observer.state().items.size,"two coalesced revisions decoded",observer.itemChangesSince(before,observer.state().itemRevision).length);

  // A regrown berry gets a distinct stable identity while its parent is held.
  const berry=Object.values(w.items).find(i=>i.kind==="berry");
  Object.assign(w.players[owner.id].motion,createMotion(berry.x,berry.z));host.project();
  assert((await client.command({type:"pickup",id:berry.id})).ok);
  await after(w.itemRevision);
  prior=w.itemRevision;w.resourceGrowth[berry.id].due=w.tick;for(const p of Object.values(w.players)){p.motion.position.x=99;p.motion.position.z=99;}advanceResourceGrowth(w,layoutForWorld(w));host.project();await after(w.itemRevision);
  const fresh=Object.values(w.items).find(i=>i.id!==berry.id&&berrySource(i.id)===berry.id);
  assert(fresh);assert.equal(mirror.items[fresh.id].location.type,"ground");assert.deepEqual(changedItemIdsSince(mirror,prior),[fresh.id]);
  assert.equal(cache.berryFamily(berry.id).length,2);
  // A loose resource needs an explicit mesh spec even if it was not
  // present in the original seed. All clients retain its pigmentation.
  prior=w.itemRevision;w.resourceGrowth[stick.id].due=w.tick;
  for(const p of Object.values(w.players)){p.motion.position.x=99;p.motion.position.z=99;}
  advanceResourceGrowth(w,layoutForWorld(w));host.project();await after(w.itemRevision);
  const wood=w.items[w.resourceGrowth[stick.id].active];assert(wood&&wood.id!==stick.id);
  assert.equal(mirror.items[wood.id].color,wood.color);assert.deepEqual(mirror.items[wood.id].scale,wood.scale);
  assert.equal(client.world().items[wood.id].location.type,"ground");assert.equal(w.items[stick.id].location.type,"inventory");

  // Same-room automatic reconnect: let a change occur while disconnected,
  // then ensure the complete map can recover and narrow tracking resumes.
  observer.room.reconnection.minUptime=0;observer.room.reconnection.delay=600;
  observer.room.reconnection.minDelay=600;
  let dropped=false,reconnected=false;
  observer.room.onDrop(()=>{dropped=true;});observer.room.onReconnect(()=>{reconnected=true;});
  observer.room.connection.close(CloseCode.MAY_TRY_RECONNECT);
  await wait(()=>dropped&&!w.players[observer.id].connected);
  prior=w.itemRevision;rows[0].rotation[1]+=.21;itemsChanged(w,[rows[0].id]);host.project();
  await wait(()=>reconnected&&mirror.itemRevision>=w.itemRevision);
  assert(Math.abs(mirror.items[rows[0].id].rotation[1]-rows[0].rotation[1])<1e-5);
  assert.equal(observer.itemChangesSince(prior,observer.state().itemRevision),null);
  assert.equal(itemIndex(mirror),cache);
  prior=w.itemRevision;rows[1].rotation[1]+=.21;itemsChanged(w,[rows[1].id]);host.project();await after(w.itemRevision);
  assert.deepEqual(observer.itemChangesSince(prior,observer.state().itemRevision),[rows[1].id]);
  assert.deepEqual(changedItemIdsSince(mirror,prior),[rows[1].id]);
  console.log("Regrown identity, confirmed pickup, revision coalescing, automatic reconnect and resumed incremental tracking passed.");
}finally{
  for(const c of connections.reverse())try{await c.leave();}catch{}
  if(server)await server.gracefullyShutdown(false);
}
