import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {mirrorState} from "../src/network/online-client.js";
import {layoutForWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {itemsChanged} from "../src/game/item-index.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn){for(let i=0;i<100;i++){if(fn())return;await sleep(50);}throw Error("Campsite patch timeout");}
let server,a,b,c;
try{
 server=await startServer(25680);a=await connectRoom("http://127.0.0.1:25680");
 b=await connectRoom("http://127.0.0.1:25680",{roomId:a.room.roomId});
 const mirror=await b.checkpoint(),host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,camp=w.campfires["campfire-2"];
 camp.stones=[true,true,true,true,true,true,null,null];
 const p=w.players[a.id],items=Object.values(w.items).filter(i=>i.kind==="stone").slice(0,4);
 const ruin=layoutForWorld(w).landmarks.find(r=>r.id===camp.ruinId),dx=ruin?ruin.entry.x-camp.x:1,dz=ruin?ruin.entry.z-camp.z:0,d=Math.hypot(dx,dz);
 Object.assign(p.motion,createMotion(camp.x+dx/d*1.05,camp.z+dz/d*1.05,Math.atan2(dx,dz)));
 for(const i of items)i.location={type:"inventory",playerId:p.id,slot:0};
 p.slots[0]=items[0].id;p.selected=0;p.equipped=true;itemsChanged(w,items.map(i=>i.id));host.project();
 const reply=await a.command({type:"drop",pitId:camp.id,id:items[0].id,slot:0,all:true});assert(reply.ok,reply.reason);
 await wait(()=>b.state().campfires.get(camp.id)?.stones.every(Boolean)&&!w.players[a.id].transfer);
 mirrorState(mirror,b.state(),b.id);assert(mirror.campfires[camp.id].stones.every(Boolean));assert.deepEqual(mirror.campfires[camp.id].stones,camp.stones);
 assert.equal(items.filter(i=>i.location.type==="consumed").length,2);
 c=await connectRoom("http://127.0.0.1:25680",{roomId:a.room.roomId});const late=await c.checkpoint();assert.deepEqual(late.campfires[camp.id].stones,camp.stones);
 console.log("Restored campsite, overflow, second-client patch and late-join state passed");
}finally{for(const cl of [a,b,c])if(cl)try{await cl.leave()}catch{};if(server)await server.gracefullyShutdown(false);}
