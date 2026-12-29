import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,profiles} from "../src/game/layout.js";
import {woodFamilies} from "../src/environment/wood-geometry.js";
import {createWorld,joinPlayer,execute,movementMode,persistentCheckpoint,restoreWorld,layoutForWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {dowsingSignal,dowsingItem,isDiscovery} from "../src/game/dowsing.js";
import {dropAvailability} from "../src/game/campfire-state.js";
import {pickupReachable} from "../src/game/item-surfaces.js";
import {surfaceAt} from "../src/environment/terrain.js";
const layout=generateLayout(0);
test("rare forks replace existing sticks, inherit real tree pigment, seeded sites are sparse and deterministic",()=>{
  for(const seed of [0,1,2,5]){
    const l=generateLayout(seed,40),old=generateLayout(seed,39),trees=new Map(l.treeHulls.map((h,i)=>[h.id,l.trees[i]]));
    assert(l.placements.forkedStick.length>=1&&l.placements.forkedStick.length<=5);
    assert.equal(l.placements.stick.length+l.placements.forkedStick.length,old.placements.stick.length);
    assert.deepEqual(l.placements.branch,old.placements.branch);
    for(const fork of l.placements.forkedStick){assert.equal(fork.color,woodFamilies[trees.get(fork.anchorId).family].bark);assert(old.items.some(i=>i.id===fork.id&&i.kind==="stick"));}
    const sites=l.items.filter(i=>isDiscovery(i.kind));assert(sites.length>=6&&sites.length<=10);assert(sites.some(i=>i.kind==="relicCache"));assert(sites.every(i=>i.find));
    assert(sites.every((a,i)=>sites.slice(i+1).every(b=>Math.hypot(a.x-b.x,a.z-b.z)>=9)));
  }
  assert.deepEqual(generateLayout(0).items,layout.items);
  // The new ecology version changes allocation, but every fork still
  // occupies one original tree-anchored wood slot and retains its pigment.
  for(const seed of [0,1,2,5]){
    const l=seed===0?layout:generateLayout(seed),trees=new Map(l.treeHulls.map((h,i)=>[h.id,l.trees[i]]));
    assert(l.placements.forkedStick.length>=1&&l.placements.forkedStick.length<=5);
    for(const fork of l.placements.forkedStick){
      assert.equal(fork.color,woodFamilies[trees.get(fork.anchorId).family].bark);
      assert(l.items.some(i=>i.id===fork.id&&i.kind==="forkedStick"));
      assert(!l.placements.stick.some(p=>p.id===fork.id||p.anchorId===fork.anchorId));
    }
  }
});
test("equipped fork uses both free hands and walking cap; signal intensifies toward a real unclaimed find",()=>{
  const w=createWorld(0,layout),p=joinPlayer(w,"a"),fork=Object.values(w.items).find(i=>i.kind==="forkedStick"),site=Object.values(w.items).find(i=>i.kind==="leafCache");
  Object.assign(p.motion,createMotion(fork.x,fork.z));
  assert(execute(w,p.id,1,{type:"pickup",id:fork.id}).ok);
  assert.equal(dowsingItem(w,p)?.id,fork.id);assert(movementMode(w,p).dowsing);
  const at=d=>({x:site.x,z:site.z+d,y:site.surfaceY});
  const weak=dowsingSignal(w,at(6),0),strong=dowsingSignal(w,at(1),0);
  assert(strong.strength>weak.strength&&strong.close>weak.close);
  assert(Math.abs(strong.bearing)<.001);
  assert(Math.abs(dowsingSignal(w,at(1),Math.PI/2).bearing+Math.PI/2)<.001);
  assert(execute(w,p.id,2,{type:"select",slot:p.selected}).ok);assert(!dowsingItem(w,p));assert(!movementMode(w,p).dowsing);
  assert(dropAvailability(w.campfire,fork).ok);
});
test("one cache gives one real find even with full pockets or competing players; opened sites persist",()=>{
  const w=createWorld(0,layout),a=joinPlayer(w,"a"),b=joinPlayer(w,"b"),site=Object.values(w.items).find(i=>i.kind==="relicCache");
  assert(!execute(w,a.id,1,{type:"pickup",id:site.id}).ok);
  const q={x:site.x,z:site.z,y:site.surfaceY};
  Object.assign(a.motion,createMotion(q.x,q.z));Object.assign(b.motion,createMotion(q.x,q.z));
  const found=execute(w,a.id,2,{type:"pickup",id:site.id});assert(found.ok,found.reason);assert(found.discovery);assert.equal(w.items[found.id].kind,"relic");
  assert(!execute(w,b.id,1,{type:"pickup",id:site.id}).ok);
  assert.equal(site.location.type,"consumed");
  assert(!dowsingSignal(w,q,0).strength);
  const restored=restoreWorld(persistentCheckpoint(w));assert.deepEqual(restored.items[site.id],site);assert.deepEqual(restored.items[found.id],w.items[found.id]);
  assert(execute(w,a.id,3,{type:"pickup",id:found.id}).ok);
});
test("previous layout checkpoint retains original stick inventory without reinterpretation",()=>{
  const previous=generateLayout(0,39),w=createWorld(0,previous),p=joinPlayer(w,"a"),id=layout.placements.forkedStick[0].id;
  Object.assign(p.motion,createMotion(w.items[id].x,w.items[id].z));assert(execute(w,p.id,1,{type:"pickup",id}).ok);
  const c=persistentCheckpoint(w);c.version=59;const restored=restoreWorld(c);
  assert.equal(restored.items[id].kind,"stick");assert.equal(restored.players.a.slots[0],id);assert.equal(layoutForWorld(restored).version,39);
});
