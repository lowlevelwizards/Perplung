import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {sampleWildlife} from "../src/game/wildlife/index.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let server,a,b;
try{
  server=await startServer(25731);
  a=await connectRoom("http://127.0.0.1:25731",{create:true});
  b=await connectRoom("http://127.0.0.1:25731",{roomId:a.room.roomId});
  const mirror=await b.checkpoint(),host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state;
  const f=Object.values(w.wildlife).find(f=>f.species==="rabbit"&&f.nodes.length>255);
  const from=f.nodes.findIndex((p,i)=>i>255&&f.links[i].some(l=>l.to>255)),to=f.links[from].find(l=>l.to>255).to;
  const target=f.habitats.find(h=>f.habitatSteps[h.id][from]>0);
  Object.assign(f,{node:from,roamTarget:target.id,lastHabitat:1,settledUntil:w.tick+60,serial:f.serial+10,action:{kind:"relocate",from,to,yawFrom:f.yaw,startTick:w.tick,endTick:w.tick+180}});
  host.project();
  let matched=false;
  for(let i=0;i<60;i++){
    const x=a.state().wildlife.get(f.id),y=b.state().wildlife.get(f.id);
    if(x.serial===f.serial&&y.serial===f.serial){assert.equal(x.from,from);assert.equal(y.to,to);assert.equal(y.roamTarget,target.id);assert.equal(y.lastHabitat,1);matched=true;break;}
    await sleep(50);
  }
  assert(matched,"shared regional node indices must not wrap at 255");
  mirrorState(mirror,b.state(),b.id);const copy=mirror.wildlife[f.id];
  assert.equal(copy.action.from,from);assert.equal(copy.action.to,to);assert.equal(copy.lastHabitat,1);assert(Number.isFinite(sampleWildlife(copy,b.state().tick).y));
  await sleep(550);const mid=await b.checkpoint();assert.equal(mid.wildlife[f.id].action.from,from);assert.equal(mid.wildlife[f.id].action.to,to);assert.equal(mid.wildlife[f.id].lastHabitat,1);
  console.log("Two-room-client migration and reconnect checkpoint preserved",from,to,"of",f.nodes.length,"contacts");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
