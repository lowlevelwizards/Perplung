import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {daySettings,tickRate} from "../src/game/day-clock.js";
import {birdSample,birdTravel} from "../src/game/wildlife/bird.js";
const wait=async(fn)=>{for(let i=0;i<250;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,50));}throw Error("Roost patch timed out");};
let server,a,b;
try{
  server=await startServer(25690);a=await connectRoom("http://127.0.0.1:25690");b=await connectRoom("http://127.0.0.1:25690",{roomId:a.room.roomId});
  const mirror=await b.checkpoint(),host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,
    f=Object.values(w.wildlife).find(f=>f.species==="bird"&&f.nest);
  assert(f);assert.deepEqual(mirror.wildlife[f.id].nest,f.nest);
  const site=f.nodes[f.roostNode],neighbor=f.links[f.roostNode].find(l=>l.kind==="flight").to;
  for(const p of Object.values(w.players))p.motion=createMotion(36,32);
  w.tick=Math.ceil(12/24*daySettings.durationSeconds*tickRate/6)*6;f.node=neighbor;f.serial++;
  f.action={kind:"rest",from:neighbor,to:neighbor,startTick:w.tick-6,endTick:w.tick};host.project();
  await wait(()=>a.state().wildlife.get(f.id)?.kind==="roost"&&b.state().wildlife.get(f.id)?.kind==="roost");
  mirrorState(mirror,b.state(),b.id);const row=mirror.wildlife[f.id];assert.equal(row.node,f.roostNode);
  const p=birdSample(row,mirror.tick);assert(p.perched&&Math.hypot(p.x-site.x,p.y-site.y,p.z-site.z)<1e-6);
  const mid=await b.checkpoint();assert.deepEqual(mid.wildlife[f.id].nest,f.nest);assert.equal(mid.wildlife[f.id].action.kind,"roost");
  w.tick=Math.ceil(f.action.endTick/6)*6;host.project();
  await wait(()=>a.state().wildlife.get(f.id)?.kind==="wake"&&b.state().wildlife.get(f.id)?.kind==="wake");
  await wait(()=>birdTravel(a.state().wildlife.get(f.id)?.kind)&&birdTravel(b.state().wildlife.get(f.id)?.kind));
  assert.notEqual(a.state().wildlife.get(f.id).to,f.roostNode);
  console.log("two clients and checkpoint share the physical nest, sleeping bird and dawn departure");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
