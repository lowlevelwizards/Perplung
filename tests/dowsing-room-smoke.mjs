import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {dowsingItem,dowsingSignal} from "../src/game/dowsing.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn)=>{for(let i=0;i<100;i++){const v=fn();if(v)return v;await sleep(50);}throw Error("Dowsing patch timeout");};
let server,a,b,c;
try{
  server=await startServer(25684);a=await connectRoom("http://127.0.0.1:25684");b=await connectRoom("http://127.0.0.1:25684",{roomId:a.room.roomId});
  const w=matchMaker.getLocalRoomById(a.room.roomId).sim.state,p=w.players[a.id],mirror=await b.checkpoint(),fork=Object.values(w.items).find(i=>i.kind==="forkedStick"),site=Object.values(w.items).find(i=>i.kind==="relicCache");
  const move=item=>Object.assign(p.motion,createMotion(item.x,item.z));
  move(fork);assert((await a.command({type:"pickup",id:fork.id})).ok);
  await wait(()=>b.state().players.get(a.id).slots.includes(fork.id));mirrorState(mirror,b.state(),b.id);assert.equal(dowsingItem(mirror,mirror.players[a.id]).id,fork.id);
  move(site);const opened=await a.command({type:"pickup",id:site.id});assert(opened.ok,opened.reason);
  await wait(()=>b.state().items.get(opened.id)?.location==="ground");mirrorState(mirror,b.state(),b.id);assert.equal(mirror.items[opened.id].kind,"relic");assert.equal(mirror.items[site.id].location.type,"consumed");
  c=await connectRoom("http://127.0.0.1:25684",{roomId:a.room.roomId});const late=await c.checkpoint();assert.equal(late.items[site.id].location.type,"consumed");assert.equal(late.items[opened.id].kind,"relic");
  assert(!dowsingSignal(late,{x:site.x,z:site.z,y:site.surfaceY},0).strength);
  console.log("Dowsing room smoke: held fork, shared discovery, relic replication and late join passed");
}finally{for(const cl of [a,b,c])if(cl)try{await cl.leave()}catch{};if(server)await server.gracefullyShutdown(false);}
