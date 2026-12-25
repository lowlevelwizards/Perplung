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
test("raw restores current; cooked repairs cap; soup grants a bounded dawn-expiring reserve spent first",()=>{
  const v=createVitality();v.cap=76;v.current=40;
  assert(nourish(v,"berry",0));assert.equal(v.current,52);assert.equal(v.cap,76);
  assert(nourish(v,"raw",0));assert.equal(v.current,72);
  assert(nourish(v,"roasted",0));assert.equal(v.cap,88);assert.equal(v.current,84);
  assert(nourish(v,"soup",0));assert.equal(v.cap,94);assert.equal(v.reserve,R.prepared);
  spend(v,5,1);assert.equal(v.current,94);assert.equal(v.reserve,10);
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
  const item=Object.values(w.items).find(i=>i.kind==="berry");
  Object.assign(p.motion,createMotion(item.x,item.z,0));
  assert(command({type:"pickup",id:item.id}).ok);
  p.vitality.current=60;assert(command({type:"eatFood",id:item.id}).ok);assert.equal(p.vitality.current,72);
  assert(!command({type:"eatFood",id:item.id}).ok);assert.equal(item.location.type,"consumed");
});
test("seeded forage uses stable identities and live bramble contact charges once",()=>{
  const w=createWorld(),s=createSession(w),p=s.join("walker");
  const items=Object.values(w.items),berries=items.filter(i=>i.kind==="berry");
  assert(berries.length>10&&berries.length<45);
  assert.equal(new Set(items.map(i=>i.id)).size,items.length);
  assert(berries.every(i=>i.supportId==="ground"));
  // Use the same deterministic layout via the public checkpoint, not a
  // separate visual-only hazard list.
  assert.deepEqual(restoreWorld(s.checkpoint()).items,w.items);
  const b=layoutForWorld(w).brambles[0];Object.assign(p.motion,createMotion(b.x,b.z));s.tick();
  assert.equal(p.vitality.current,88);for(let i=0;i<20;i++)s.tick();assert.equal(p.vitality.current,88);
  Object.assign(p.motion,createMotion(-1.55,-.2));s.tick();assert.equal(p.vitality.brambleId,null);
  Object.assign(p.motion,createMotion(b.x,b.z));s.tick();assert.equal(p.vitality.current,76);
});
