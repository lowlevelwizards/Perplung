import {basketFind} from "../src/game/crafting.js";
import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom,reconnectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {itemsChanged} from "../src/game/item-index.js";
import {surfaceAt} from "../src/environment/terrain.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn)=>{for(let i=0;i<60;i++){const v=fn();if(v)return v;await sleep(50);}throw Error("Crafting patch timeout");};
let server,a,b,c;
try{
  server=await startServer(25679);
  a=await connectRoom("http://127.0.0.1:25679");
  const first=await a.checkpoint();
  b=await connectRoom("http://127.0.0.1:25679",{roomId:a.room.roomId});
  const mirror=await b.checkpoint();
  const host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state;
  const move=(client,x,z)=>{Object.assign(w.players[client.id].motion,createMotion(x,z,0));host.project();};
  const basket=Object.values(first.items).find(i=>i.kind==="basket"&&basketFind(first.seed,i.id).kind==="cloth");
  move(a,basket.x,basket.z);move(b,basket.x,basket.z);
  const results=await Promise.all([a.command({type:"pickup",id:basket.id}),b.command({type:"pickup",id:basket.id})]);
  assert.equal(results.filter(r=>r.ok).length,1);
  let winner=results[0].ok?a:b;const cloth=w.items[basket.id+":cloth"];
  await wait(()=>b.state().items.get(cloth.id)?.spec);
  mirrorState(mirror,b.state(),b.id);
  assert.equal(mirror.items[cloth.id].kind,"cloth");assert.equal(mirror.items[basket.id+":open"].kind,"openBasket");
  // Reusable basket preserves the original item identity across a second
  // opening, including the container location on the other client.
  move(winner,cloth.x,cloth.z);
  assert((await winner.command({type:"pickup",id:cloth.id})).ok);
  move(winner,basket.x,basket.z);
  assert((await winner.command({type:"storeBasket",basketId:basket.id+":open",id:cloth.id,slot:w.players[winner.id].selected})).ok);
  await wait(()=>b.state().items.get(cloth.id)?.location==="basket");
  mirrorState(mirror,b.state(),b.id);assert.equal(mirror.items[cloth.id].location.containerId,basket.id);
  const reopened=await winner.command({type:"pickup",id:basket.id});assert(reopened.ok);assert.equal(reopened.id,cloth.id);
  // Move materials into a clear test workspace; actual pickup, drop, craft,
  // ignition and ownership still use the authenticated room command path.
  const stick=w.items["stick-0"];
  for(const [item,x,z] of [[cloth,-2.4,-1.4],[stick,-2.5,-1.45]])Object.assign(item,{x,z,supportId:"ground",surfaceY:surfaceAt(x,z).y});
  itemsChanged(w,[cloth.id,stick.id]);move(winner,stick.x,stick.z);
  assert((await winner.command({type:"pickup",id:stick.id})).ok);
  move(winner,-1.8,-1.4);
  const drop=await winner.command({type:"drop",id:stick.id,slot:0,point:{x:cloth.x,z:cloth.z,supportId:"ground"}});assert(drop.ok,drop.reason);
  await wait(()=>stick.location.type==="ground"&&!w.players[winner.id].transfer);
  assert(!Object.values(w.items).some(i=>i.kind==="torch"));
  move(winner,stick.x,stick.z);
  assert((await winner.command({type:"craft",ids:[stick.id,cloth.id]})).ok);
  const torch=await wait(()=>Object.values(w.items).find(i=>i.kind==="torch"));
  await wait(()=>b.state().items.get(torch.id)?.spec);
  mirrorState(mirror,b.state(),b.id);
  assert.equal(mirror.items[torch.id].kind,"torch");assert.equal(mirror.items[torch.id].fuelTicks,torch.fuelTicks);
  move(winner,torch.x,torch.z);assert((await winner.command({type:"pickup",id:torch.id})).ok);
  move(winner,1,0);w.campfire.lit=true;
  const fuel=w.items["stick-1"];fuel.location={type:"fuel",containerId:w.campfire.id};w.campfire.fuel.push({id:fuel.id,remaining:1,exposure:0});itemsChanged(w,[fuel.id]);
  assert((await winner.command({type:"lightTorch",id:torch.id,pitId:w.campfire.id})).ok);
  await wait(()=>b.state().items.get(torch.id)?.burnUntil>0);
  mirrorState(mirror,b.state(),b.id);assert.equal(mirror.items[torch.id].burnUntil,torch.burnUntil);
  const collected=[];
  for(const kind of ["thread","rope"]){
    const cache=Object.values(first.items).find(i=>i.kind==="basket"&&basketFind(w.seed,i.id).kind===kind);
    move(winner,cache.x,cache.z);
    const opened=await winner.command({type:"pickup",id:cache.id});assert(opened.ok,opened.reason);
    const find=w.items[opened.id];assert.equal(find.kind,kind);
    await wait(()=>b.state().items.get(find.id)?.spec);mirrorState(mirror,b.state(),b.id);
    assert.equal(mirror.items[find.id].kind,kind);
    assert.deepEqual(mirror.items[find.id].scale,find.scale);
    move(winner,find.x,find.z);assert((await winner.command({type:"pickup",id:find.id})).ok);collected.push({id:find.id,kind});
  }
  const branch=Object.values(w.items).find(i=>i.kind==="branch");
  move(winner,branch.x,branch.z);
  assert.equal((await winner.command({type:"pickup",id:branch.id})).slot,5);
  await wait(()=>b.state().players.get(winner.id)?.slots[5]===branch.id);
  mirrorState(mirror,b.state(),b.id);
  assert.equal(mirror.players[winner.id].slots[4],torch.id);
  assert.equal(mirror.players[winner.id].slots[5],branch.id);
  assert.equal(mirror.items[branch.id].location.slot,5);
  const pocket=w.players[winner.id].slots.findIndex((id,i)=>i<4&&id);
  assert(pocket>=0);assert(!(await winner.command({type:"select",slot:pocket})).ok);
  const token=winner.room.reconnectionToken,wasA=winner===a,id=winner.id;
  await winner.room.leave(false);await sleep(100);
  winner=await reconnectRoom("http://127.0.0.1:25679",token);
  if(wasA)a=winner;else b=winner;
  const rejoined=await winner.checkpoint();
  assert.equal(winner.id,id);assert.equal(rejoined.players[id].slots[4],torch.id);assert.equal(rejoined.players[id].slots[5],branch.id);
  c=await connectRoom("http://127.0.0.1:25679",{roomId:a.room.roomId});const late=await c.checkpoint();
  assert.equal(late.players[id].slots[5],branch.id);assert.equal(late.items[branch.id].location.playerId,id);
  for(const find of collected){assert.equal(late.items[find.id].location.playerId,winner.id);assert.equal(late.items[find.id].kind,find.kind);}
  assert.equal(late.items[torch.id].burnUntil,torch.burnUntil);assert.equal(late.items[torch.id].location.playerId,winner.id);assert.equal(late.players[winner.id].slots[4],torch.id);
  w.tick=torch.burnUntil-1;await wait(()=>b.state().items.get(torch.id)?.fuelTicks===0);
  mirrorState(mirror,b.state(),b.id);assert.equal(mirror.items[torch.id].burnUntil,0);assert.equal(mirror.items[torch.id].fuelTicks,0);assert.equal(mirror.items[torch.id].kind,"burntTorch");
  console.log("Crafting room smoke: contested basket, new item replication, craft, ignition, dual hands, reconnect, late join, burnout passed");
}finally{for(const cl of [a,b,c])if(cl)try{await cl.leave()}catch{};if(server)await server.gracefullyShutdown(false);}
