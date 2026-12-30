import assert from "node:assert/strict";
import {matchMaker} from "@colyseus/core";
import {startServer} from "../server/index.js";
import {connectRoom,reconnectRoom} from "../src/network/room-client.js";
import {layoutForWorld} from "../src/game/world.js";
import {dungeonLayout} from "../src/game/dungeon-layout.js";
import {createMotion} from "../src/game/motor.js";
import {pointSpace,caveSpace,forestSpace} from "../src/game/spaces.js";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){if(fn())return;await sleep(50);}throw Error("Timed out");}
let a,b,server;
try{
  server=await startServer(25742);a=await connectRoom("http://127.0.0.1:25742",{create:true});
  b=await connectRoom("http://127.0.0.1:25742",{roomId:a.room.roomId});
  const host=matchMaker.getLocalRoomById(a.room.roomId),w=host.sim.state,o=dungeonLayout(layoutForWorld(w)).portal.out;
  const p=w.players[a.id],stick=w.items["stick-0"];p.motion=createMotion(stick.x,stick.z,0);host.project();
  assert((await a.command({type:"pickup",id:stick.id})).ok);
  p.motion=createMotion(o.x+1.8,o.z,Math.PI/2);host.project();
  const tick=()=>a.state().players.get(a.id);
  for(let i=0;i<100&&tick().spaceId!==caveSpace;i++){a.input({x:-.44,z:0});await sleep(65);}
  a.input({x:0,z:0});
  await until(()=>b.state().players.get(a.id).spaceId===caveSpace);
  assert.equal(tick().spaceSerial,1);assert.equal(b.state().players.get(b.id).spaceId,forestSpace);
  assert.equal(tick().slots[0],stick.id);
  const token=a.room.reconnectionToken,id=a.id;await a.room.leave(false);await sleep(150);
  a=await reconnectRoom("http://127.0.0.1:25742",token);const cp=await a.checkpoint();
  assert.equal(a.id,id);assert.equal(pointSpace(cp.players[id].motion.position),caveSpace);
  assert.equal(cp.items[stick.id].location.playerId,id);
  for(let i=0;i<125&&tick().spaceId!==forestSpace;i++){a.input({x:.44,z:0});await sleep(65);}
  a.input({x:0,z:0});
  await until(()=>b.state().players.get(id).spaceId===forestSpace);
  assert.equal(tick().spaceSerial,2);assert.equal(tick().slots[0],stick.id);
  console.log("Two clients saw a genuine cave entry/exit with retained inventory and reconnect.");
}finally{await a?.leave();await b?.leave();await server?.gracefullyShutdown(false);}
