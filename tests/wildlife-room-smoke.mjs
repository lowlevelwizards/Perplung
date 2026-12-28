import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {createMotion} from "../src/game/motor.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let a,b,server;
try{
  server=await startServer(25679);
  a=await connectRoom("http://127.0.0.1:25679");const cp=await a.checkpoint();
  b=await connectRoom("http://127.0.0.1:25679",{roomId:a.room.roomId});await b.checkpoint();
  assert.equal(a.state().wildlife.size,Object.keys(cp.wildlife).length);
  assert.equal(a.state().wildlife.size,b.state().wildlife.size);
  assert(a.state().wildlife.size>=4&&a.state().wildlife.size<=7);
  // A test-only fixture places a room member on a bank. Both clients
  // must observe the exact same committed frog action, not run local AI.
  const room=matchMaker.getLocalRoomById(a.room.roomId),f=Object.values(room.sim.state.wildlife)[0],p=room.sim.state.players[a.id],node=f.nodes[f.node],serial=f.serial;
  p.motion=createMotion(node.x,node.z,0);p.input={x:0,z:0,faceOnly:false,jumpId:0,tick:room.sim.state.tick};
  let seen=false;
  for(let i=0;i<50;i++){
    const x=a.state().wildlife.get(f.id),y=b.state().wildlife.get(f.id);
    if(x.serial>serial&&x.serial===y.serial&&x.kind===y.kind&&x.startTick===y.startTick){console.log("shared frog action",x.kind,x.serial,x.startTick);seen=true;break;}
    await sleep(75);
  }
  assert(seen,"both room members receive the same action");
  let hidden=false,sawSwim=false;
  for(let i=0;i<55;i++){
    const x=a.state().wildlife.get(f.id),y=b.state().wildlife.get(f.id);
    if(x.kind==="diveSwim"&&y.kind==="diveSwim"&&x.serial===y.serial){sawSwim=true;assert.notEqual(x.from,x.to);}
    if(x.kind==="submerged"&&y.kind==="submerged"&&x.serial===y.serial){hidden=true;break;}
    await sleep(75);
  }
  assert(sawSwim&&hidden,"both clients receive the same swim and submerged refuge");
  assert.equal((await b.checkpoint()).wildlife[f.id].action.kind,"submerged");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
