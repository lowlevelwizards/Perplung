import test from "node:test";
import assert from "node:assert/strict";
import { createWorld,createSession,joinPlayer,execute,setInput,snapshot,restoreWorld,disconnectPlayer,retirePlayer } from "../src/game/world.js";
import { createMotion } from "../src/game/motor.js";
import { generateLayout,firepitId } from "../src/game/layout.js";

const fixture=()=>{const w=createWorld(),a=joinPlayer(w,"a"),b=joinPlayer(w,"b");return {w,a,b,s:createSession(w)};};
const put=(p,x,z,yaw=0)=>Object.assign(p.motion,createMotion(x,z,yaw));
const cmd=(w,p,command)=>execute(w,p.id,p.lastSequence+1,command);
const take=(w,p,item)=>{put(p,item.x,item.z);return cmd(w,p,{type:"pickup",id:item.id});};
const ticks=(s,n)=>{for(let i=0;i<n;i++)s.tick();};
test("stable versioned layouts and distinct seeds",()=>{
  assert.deepEqual(generateLayout(0),generateLayout(0));
  assert.notDeepEqual(generateLayout(0).items,generateLayout(1).items);
  const w=createWorld(),ids=Object.keys(w.items);assert.equal(ids.length,new Set(ids).size);assert.equal(w.items["pot-0"].x,-2.25);
});
test("only one player can take an item; reach, sequence and ownership are validated",()=>{
  const {w,a,b}=fixture(),item=w.items["stick-0"];
  put(a,20,20);assert(!cmd(w,a,{type:"pickup",id:item.id}).ok);
  put(b,item.x,item.z);assert(take(w,a,item).ok);assert(!cmd(w,b,{type:"pickup",id:item.id}).ok);
  assert(!execute(w,a.id,a.lastSequence,{type:"select",slot:1}).ok);
  assert(!cmd(w,b,{type:"drop",slot:0,id:item.id,point:{x:3,z:3}}).ok);
});
test("timed transfers survive snapshots and do not depend on a camera or render loop",()=>{
  const {w,a,s}=fixture(),stick=w.items["stick-0"];assert(take(w,a,stick).ok);
  put(a,1,0,-Math.PI/2);const r=cmd(w,a,{type:"drop",id:stick.id,slot:0,pitId:firepitId});
  assert(r.ok);assert.equal(stick.location.type,"transfer");assert.equal(a.slots[0],null);
  const copy=createSession(restoreWorld(snapshot(w)));ticks(s,100);ticks(copy,100);
  assert.deepEqual(s.snapshot(),copy.snapshot());assert.equal(stick.location.type,"fuel");assert.equal(w.campfire.fuel[0].id,stick.id);
  assert(cmd(w,a,{type:"takeFuel",pitId:firepitId}).ok);assert.equal(a.slots[0],stick.id);
});
test("pot needs two hands, nearby facing and one reservation; leave returns items",()=>{
  const {w,a,b,s}=fixture(),pot=w.items["pot-0"];
  assert(take(w,a,pot).ok);assert.equal(a.slots[4],pot.id);
  put(a,1,0,-Math.PI/2);assert(!cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:firepitId}).ok);
  put(a,1,0,Math.PI/2);assert(!cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:"wrong"}).ok);assert(cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:firepitId}).ok);
  // Demonstrate competing pot reservations using a second authored fixture.
  w.items["pot-1"]={...pot,id:"pot-1",location:{type:"ground"}};assert(take(w,b,w.items["pot-1"]).ok);
  put(b,-1,0,-Math.PI/2);assert(!cmd(w,b,{type:"drop",id:"pot-1",slot:4,pitId:firepitId}).ok);
  disconnectPlayer(w,b.id);assert(!cmd(w,b,{type:"takePot",pitId:firepitId}).ok);
  retirePlayer(w,b.id);assert.equal(w.items["pot-1"].location.type,"ground");assert(!w.players.b);
  ticks(s,100);assert.equal(w.campfire.potId,pot.id);assert.equal(pot.location.containerId,firepitId);
  put(a,.8,0,-Math.PI/2);assert(cmd(w,a,{type:"takePot",pitId:firepitId}).ok);assert.equal(a.slots[4],pot.id);
});
test("same fixed ticks and inputs reproduce movement; disconnected input expires",()=>{
  const {w,a,s}=fixture();
  for(let i=0;i<60;i++){if(i%8===0)setInput(w,a.id,{x:.8,z:-.6});s.tick();}
  const replica=createSession(restoreWorld(snapshot(w)));
  for(let i=0;i<120;i++){
    if(i%8===0){s.input(a.id,{x:-1,z:0});replica.input(a.id,{x:-1,z:0});}
    s.tick();replica.tick();
  }
  assert.deepEqual(s.snapshot(),replica.snapshot());
  disconnectPlayer(w,a.id);ticks(s,120);assert(!a.motion.walking);
  assert(!setInput(w,a.id,{x:1,z:0}));assert.equal(a.motion.lastSpeed,0);
});
