import test from "node:test";
import assert from "node:assert/strict";
import {createVitality,spend,nourish,updateVitality,dawnAfter,canNourish,vitalityRules as R} from "../src/game/vitality.js";
import {createSession,createWorld,restoreWorld,protocolVersion,layoutForWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
const tick=(v,opts)=>updateVitality(v,{tick:120,dt:1/60,...opts});
test("exhaustion shrinks cap once, does not repeatedly penalize empty stamina, and re-arms after recovery",()=>{
  const v=createVitality();spend(v,100,0);assert.equal(v.cap,88);assert.equal(v.current,0);assert(v.exhausted);
  spend(v,10,1);assert.equal(v.cap,88);
  for(let i=0;i<70;i++)tick(v,{});assert(v.current>17.6);assert(!v.exhausted);
  spend(v,100,121);assert.equal(v.cap,76);
});
test("raw restores current; cooked repairs cap; soup grants a timed well-fed exertion discount",()=>{
  const v=createVitality();v.cap=76;v.current=40;
  assert(nourish(v,"berry",0));assert.equal(v.current,52);assert.equal(v.cap,76);
  assert(nourish(v,"raw",0));assert.equal(v.current,72);
  assert(nourish(v,"roasted",0));assert.equal(v.cap,88);assert.equal(v.current,84);
  assert(nourish(v,"soup",0));assert.equal(v.cap,94);assert.equal(v.reserve,R.prepared);
  spend(v,5,1);assert.equal(v.current,94-5*R.wellFedCost);assert.equal(v.reserve,R.prepared);
  tick(v,{tick:dawnAfter(0)});assert.equal(v.reserve,0);
  assert(!canNourish(createVitality(),"raw"));assert(canNourish(createVitality(),"soup"));
});
test("ordinary rest fills current only, fire warmth repairs cap after current fills; direct flame does not heal",()=>{
  const v=createVitality();v.current=40;v.cap=80;
  for(let i=0;i<180;i++)tick(v,{resting:true});assert.equal(v.current,80);assert.equal(v.cap,80);
  for(let i=0;i<60;i++)tick(v,{resting:true,warmth:true});assert(Math.abs(v.cap-84)<.001);assert.equal(v.current,v.cap);
  tick(v,{resting:true,warmth:true,flame:true});assert(v.current<v.cap);
});
test("bramble contact charges only on entry; ordinary walking is free; traversal charges once",()=>{
  const v=createVitality();tick(v,{brambleId:"a"});assert.equal(v.current,88);
  tick(v,{brambleId:"a"});assert.equal(v.current,88);
  tick(v,{brambleId:"b"});assert.equal(v.current,88);tick(v,{});tick(v,{brambleId:"b"});assert.equal(v.current,76);
  tick(v,{started:true,traversal:{kind:"air",jump:true}});assert.equal(v.current,69);
  tick(v,{traversal:{kind:"air",jump:true}});assert.equal(v.current,69);
});
test("live authority spends only committed motion, preserves vitality through checkpoints, and gates eating",()=>{
  const w=createWorld(),s=createSession(w),p=s.join("forager");
  let seq=0;const command=c=>s.command(p.id,++seq,c);
  for(let i=0;i<35;i++){s.input(p.id,{x:0,z:0,jumpId:1});s.tick();}
  assert(p.vitality.current<100&&p.vitality.current>90);for(let i=0;i<55;i++)s.tick();
  const copy=restoreWorld(s.checkpoint());assert.equal(copy.version,protocolVersion);assert.deepEqual(copy.players[p.id].vitality,p.vitality);
  const item=Object.values(w.items).find(i=>i.kind==="mushroom");
  Object.assign(p.motion,createMotion(item.x,item.z,0));
  assert(command({type:"pickup",id:item.id}).ok);
  p.vitality.current=60;assert(command({type:"eatFood",id:item.id}).ok);assert.equal(p.vitality.current,80);
  assert(!command({type:"eatFood",id:item.id}).ok);assert.equal(item.location.type,"consumed");
});
test("ripe blackberries spawn on bush attachments, pluck once into inventory, and persist through checkpoints",()=>{
  const w=createWorld(),s=createSession(w),p=s.join("walker"),other=s.join("other");
  const layout=layoutForWorld(w),berries=Object.values(w.items).filter(i=>i.kind==="berry");
  assert(berries.length>10&&berries.length<65);
  assert(berries.every(i=>i.supportId.startsWith("bush:")&&i.location.type==="ground"));
  assert(layout.placements.unripeBerry.every(i=>!w.items[i.id]));
  assert.equal(layout.brambles?.length??0,0);
  const berry=berries[0];
  assert(!s.command(p.id,1,{type:"pickup",id:berry.id}).ok);
  Object.assign(p.motion,createMotion(berry.x,berry.z));Object.assign(other.motion,createMotion(berry.x,berry.z));
  assert(s.command(p.id,2,{type:"pickup",id:berry.id}).ok);
  assert(!s.command(other.id,1,{type:"pickup",id:berry.id}).ok);
  const saved=restoreWorld(s.checkpoint());
  assert.equal(saved.items[berry.id].location.playerId,p.id);
  p.vitality.current=60;assert(s.command(p.id,3,{type:"eatFood",id:berry.id}).ok);
  assert.equal(p.vitality.current,72);assert.equal(berry.location.type,"consumed");
});

test("steady running does not drain vitality or prepared reserves while traversal still costs",()=>{
  const v=createVitality();nourish(v,"soup",0);
  for(let i=0;i<600;i++)updateVitality(v,{tick:i,dt:1/60,speed:2.6,runEffort:1,runRequested:true});
  assert.equal(v.current,v.cap);assert.equal(v.reserve,R.prepared);assert(!v.exhausted);
  tick(v,{started:true,traversal:{kind:"air",jump:true}});
  assert.equal(v.reserve,R.prepared);assert.equal(v.current,v.cap-R.jumpCost*R.wellFedCost);
});

test("well-fed stamina lasts across exertion, not injury; warm rest regenerates faster",()=>{
 const v=createVitality();nourish(v,"soup",0);spend(v,10,1);spend(v,10,2);assert.equal(v.current,100-20*R.wellFedCost);assert.equal(v.reserve,R.prepared);
 spend(v,10,3,false);assert.equal(v.current,100-20*R.wellFedCost-10);
 updateVitality(v,{tick:v.reserveUntil,dt:1/60});assert.equal(v.reserve,0);
 const a=createVitality(),b=createVitality();a.current=b.current=20;
 tick(a,{resting:true});tick(b,{resting:true,warmth:true});assert(b.current>a.current);
});
