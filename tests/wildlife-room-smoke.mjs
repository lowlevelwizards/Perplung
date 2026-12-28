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
  const frogs=[...a.state().wildlife.values()].filter(f=>f.species==="frog");
  assert(frogs.length>=2&&frogs.length<=4);
  assert([...a.state().wildlife.values()].filter(f=>f.species==="rabbit").length===6);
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
  const rabbit=Object.values(room.sim.state.wildlife).find(f=>f.species==="rabbit"),home=rabbit.nodes[rabbit.node];
  p.motion=createMotion(home.x,home.z,0);p.input={x:0,z:0,faceOnly:false,jumpId:0,tick:room.sim.state.tick};
  let bounded=false,concealed=false;
  for(let i=0;i<130;i++){
    const x=a.state().wildlife.get(rabbit.id),y=b.state().wildlife.get(rabbit.id);
    if(x.serial===y.serial&&x.kind===y.kind&&x.startTick===y.startTick){
      if(x.kind==="bound"){bounded=true;assert.notEqual(x.from,x.to);}
      if(x.kind==="hidden"){concealed=true;break;}
    }
    await sleep(70);
  }
  assert(bounded&&concealed,"both clients observe rabbit bounds and refuge");
  assert.equal((await b.checkpoint()).wildlife[rabbit.id].action.kind,"hidden");
  console.log("shared rabbit bound and concealment");
  const bird=Object.values(room.sim.state.wildlife).find(f=>f.species==="bird"&&f.nodes[f.node].supportId==="ground"),at=bird.nodes[bird.node];
  p.motion=createMotion(at.x,at.z,0);p.input={x:0,z:0,faceOnly:false,jumpId:0,tick:room.sim.state.tick};
  let flight=false,landed=false;
  for(let i=0;i<145;i++){
    const x=a.state().wildlife.get(bird.id),y=b.state().wildlife.get(bird.id);
    if(x.serial===y.serial&&x.kind===y.kind&&x.startTick===y.startTick){
      if(x.kind==="flee"){flight=true;assert.notEqual(x.from,x.to);}
      if(flight&&x.kind==="rest"){landed=true;break;}
    }
    await sleep(70);
  }
  assert(flight&&landed,"both room clients observe escape flight and landing");
  assert((await b.checkpoint()).wildlife[bird.id]);
  console.log("shared bird flee and landing");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
