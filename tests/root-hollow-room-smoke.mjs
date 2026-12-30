import assert from "node:assert/strict";
import {CloseCode} from "@colyseus/sdk";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
import {layoutForWorld} from "../src/game/world.js";
import {dungeonLayout} from "../src/game/dungeon-layout.js";
import {createMotion} from "../src/game/motor.js";
import {pointSpace,hollowSpace,forestSpace} from "../src/game/spaces.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){if(fn())return;await sleep(50);}throw Error("Timed out");}
let a,b,server;
try{
  server=await startServer(25743);a=await connectRoom("http://127.0.0.1:25743",{create:true});b=await connectRoom("http://127.0.0.1:25743",{roomId:a.room.roomId});
  const host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,h=dungeonLayout(layoutForWorld(w)).hollow,p=w.players[a.id],item=w.items["hollow:mushroom:0"];
  p.motion=createMotion(h.upper.x-1.6,h.upper.z,-Math.PI/2);host.project();
  const row=()=>a.state().players.get(a.id);
  for(let i=0;i<100&&row().spaceId!==hollowSpace;i++){a.input({x:.65,z:0});await sleep(65);}
  a.input({x:0,z:0});await until(()=>b.state().players.get(a.id).spaceId===hollowSpace);
  assert.equal(row().spaceSerial,1);assert.equal(b.state().players.get(b.id).spaceId,forestSpace);
  p.motion=createMotion(item.x,item.z-.35,0);p.motion.spaceSerial=1;host.project();
  assert((await a.command({type:"pickup",id:item.id})).ok);await until(()=>b.state().items.get(item.id)?.location==="inventory");
  assert(!(await b.command({type:"pickup",id:item.id})).ok);
  let recovered=false,id=a.id;a.room.reconnection.minUptime=0;a.room.onReconnect(()=>{recovered=true;});a.room.connection.close(CloseCode.MAY_TRY_RECONNECT);
  await until(()=>recovered&&w.players[id].connected);
  const cp=await a.checkpoint();assert.equal(pointSpace(cp.players[id].motion.position),hollowSpace);assert.equal(cp.items[item.id].location.playerId,id);
  p.motion=createMotion(h.portals[1].inside.x-1,0,-Math.PI/2);p.motion.spaceSerial=1;host.project();
  for(let i=0;i<125&&row().spaceId!==forestSpace;i++){a.input({x:.65,z:0});await sleep(65);}
  a.input({x:0,z:0});await until(()=>b.state().players.get(id).spaceId===forestSpace);assert.equal(row().spaceSerial,2);assert(Math.hypot(row().x-h.lower.x,row().z-h.lower.z)<1.6);
  console.log("Two clients crossed the root hollow and reconnected with one persistent mushroom.");
}finally{await a?.leave();await b?.leave();await server?.gracefullyShutdown(false);}
