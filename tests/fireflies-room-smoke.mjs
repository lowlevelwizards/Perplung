import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {createMotion} from "../src/game/motor.js";
import {layoutForWorld} from "../src/game/world.js";
import {startInsectHunt} from "../src/game/wildlife/foraging.js";
import {distance,rngFor} from "../src/game/wildlife/common.js";
const wait=async fn=>{for(let i=0;i<160;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,50));}throw Error("Insect patch timeout");};
let server,a,b;
try{
  server=await startServer(25694);a=await connectRoom("http://127.0.0.1:25694");b=await connectRoom("http://127.0.0.1:25694",{roomId:a.room.roomId});
  const mirror=await b.checkpoint(),host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,layout=layoutForWorld(w),
    f=Object.values(w.wildlife).find(f=>f.species==="frog"),insects=Object.values(w.wildlife).filter(f=>f.species==="firefly");
  w.tick=540*60;
  for(const g of Object.values(w.wildlife))if(["dragonfly","butterfly"].includes(g.species)){g.action={...g.action,kind:"absent",endTick:w.tick+6000};g.serial++;}
  assert.equal(insects.length,12);assert.equal(Object.values(mirror.wildlife).filter(f=>f.species==="firefly").length,12);
  let chosen=null;
  for(const insect of insects){
    for(const [i,p] of insect.nodes.entries()){
      if(!insect.links[i].length||p.perched)continue;
      const n=f.nodes.findIndex((q,j)=>!q.wet&&f.links[j].length&&distance(q,p)>=.19&&distance(q,p)<.64&&p.y-q.y>.05&&p.y-q.y<.42);
      if(n<0)continue;
      f.node=n;f.hunt=null;f.huntUntil=0;f.roamTarget=null;f.calmUntil=0;
      f.action={kind:"rest",from:n,to:n,startTick:w.tick,endTick:w.tick+180};
      insect.node=i;insect.action={kind:"hover",from:i,to:i,startTick:w.tick,endTick:w.tick+180};insect.serial++;
      if(startInsectHunt(w,f,layout)){chosen=w.wildlife[f.hunt.id];break;}
    }
    if(chosen)break;
  }
  assert(chosen);while(rngFor(w.seed,{id:chosen.id+":hunt:"+f.id,serial:f.serial})()<.8)f.serial++;
  chosen.action={kind:"hover",from:chosen.node,to:chosen.node,startTick:w.tick,endTick:w.tick+180};
  const here=f.nodes[f.node];for(const p of Object.values(w.players))p.motion=createMotion(here.x-5,here.z);
  host.project();
  await wait(()=>a.state().wildlife.get(f.id)?.kind==="snap"&&b.state().wildlife.get(f.id)?.kind==="snap");
  mirrorState(mirror,b.state(),b.id);assert.equal(mirror.wildlife[f.id].hunt.id,chosen.id);
  await wait(()=>a.state().wildlife.get(chosen.id)?.kind==="absent"&&b.state().wildlife.get(chosen.id)?.kind==="absent");
  await wait(()=>w.tick>=mirror.tick+30);
  const cp=await b.checkpoint();assert.equal(cp.wildlife[chosen.id].action.kind,"absent");
  console.log("both clients see the same firefly hunt target, consumed firefly and save state");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
