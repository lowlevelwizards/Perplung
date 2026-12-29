import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {layoutForWorld} from "../src/game/world.js";
import {birdHabitat,birdSample} from "../src/game/wildlife/bird.js";
import {shedFeather} from "../src/game/wildlife/feathers.js";
const wait=async(fn)=>{for(let i=0;i<140;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,50));}throw Error("Feather patch timed out");};
let server,a,b;
try{
  server=await startServer(25689);
  a=await connectRoom("http://127.0.0.1:25689");b=await connectRoom("http://127.0.0.1:25689",{roomId:a.room.roomId});
  const mirror=await b.checkpoint(),host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,
    f=Object.values(w.wildlife).find(f=>f.species==="bird"),habitat=birdHabitat(layoutForWorld(w));
  w.tick=14400;f.calmUntil=0;f.shedUntil=0;f.serial++;
  let item=null;
  for(const i of [f.node,...f.groundNodes,...f.airNodes]){
    f.node=i;f.action={kind:"preen",from:i,to:i,startTick:w.tick-72,endTick:w.tick+28};
    const p=birdSample(f,w.tick);item=shedFeather(w,f,{x:p.x,y:p.y+f.size*.56,z:p.z},habitat,()=>.04);if(item)break;
  }
  assert(item);host.project();
  await wait(()=>a.state().items.get(item.id)?.location==="ground"&&b.state().items.get(item.id)?.location==="ground");
  mirrorState(mirror,b.state(),b.id);assert.equal(mirror.items[item.id].kind,item.kind);assert.deepEqual(mirror.items[item.id].popFrom,item.popFrom);
  w.players[a.id].motion=createMotion(item.x,item.z);w.players[b.id].motion=createMotion(item.x,item.z);host.project();
  await wait(()=>w.tick>=item.settlesAt);
  const results=await Promise.all([a.command({type:"pickup",id:item.id}),b.command({type:"pickup",id:item.id})]);
  assert.equal(results.filter(r=>r.ok).length,1);
  await wait(()=>a.state().items.get(item.id)?.location==="inventory"&&b.state().items.get(item.id)?.location==="inventory");
  const checkpoint=await b.checkpoint();assert.equal(checkpoint.items[item.id].location.type,"inventory");
  assert.equal(checkpoint.wildlife[f.id].shedUntil,f.shedUntil);
  console.log("one dynamically shed feather, two real clients, one winner and persistent cooldown");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
