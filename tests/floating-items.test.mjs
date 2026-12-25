import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout } from "../src/game/layout.js";
import { createWorld,createSession,joinPlayer,execute,restoreWorld,snapshot,persistentCheckpoint } from "../src/game/world.js";
import { createMotion } from "../src/game/motor.js";
import { waterAt,waterProfile,surfaceAt } from "../src/environment/terrain.js";
import { itemSurfaceY,resolveItemSurface,pickupReachable,rayWaterSurface,waterSupport } from "../src/game/item-surfaces.js";
import { planItemDrop } from "../src/game/items.js";
import { beginWaterDrift,advanceFloatingItems,floatBurial } from "../src/game/floating-items.js";
import { itemIndex } from "../src/game/item-index.js";
import { indexHulls } from "../src/game/spatial.js";
const l=generateLayout(0),hulls=l.solidHulls;
const exec=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
function put(p,x,z){Object.assign(p.motion,createMotion(x,z));}

test("actual water surface is picked, and a throw uses that surface rather than the bed",()=>{
  const z=12,x=waterProfile(z).x,w=waterAt(x,z),ray=rayWaterSurface({x,y:w.y+2,z},{x:0,y:-1,z:0},2+w.depth);
  assert.equal(ray.supportId,waterSupport);assert(Math.abs(ray.surfaceY-w.y)<1e-8);
  const state=createWorld(0,l),p=joinPlayer(state,"explorer"),item=state.items["stick-0"];
  put(p,item.x,item.z);assert(exec(state,p,{type:"pickup",id:item.id}).ok);
  put(p,x-2.0,z);
  const q={x,z,supportId:"ground",surfaceY:surfaceAt(x,z).y};
  const drop=planItemDrop(state,[item.id],p.motion.position,p.motion.yaw,q,hulls);
  assert(drop);assert.equal(drop.point.supportId,waterSupport);assert.equal(drop.plan.landings[0].burial,floatBurial(item.kind));
  assert.equal(drop.point.surfaceY,w.y);
});

test("a thrown item drifts downstream, remains collectible, and is eventually dry; checkpoint resumes identically",()=>{
  const state=createWorld(0,l),s=createSession(state),p=joinPlayer(state,"explorer"),item=state.items["stick-0"];
  put(p,item.x,item.z);assert(exec(state,p,{type:"pickup",id:item.id}).ok);
  const z=10,x=waterProfile(z).x;
  put(p,x-1.6,z);
  const r=exec(state,p,{type:"drop",id:item.id,slot:p.selected,point:{x,z,supportId:"water",surfaceY:waterAt(x,z).y}});assert(r.ok,r.reason);
  while(p.transfer)s.tick();
  assert.equal(item.location.type,"ground");assert.equal(item.supportId,waterSupport);assert(state.floatingItems[item.id]);
  const original={x:item.x,z:item.z};assert(Math.abs(itemSurfaceY(item)-waterAt(item.x,item.z).y)<1e-8);
  for(let i=0;i<90;i++)s.tick();
  assert(item.z>original.z+.15);assert(itemIndex(state).near(item.x,item.z,.08).includes(item));
  const copy=createSession(restoreWorld(persistentCheckpoint(state)));
  assert.deepEqual(copy.snapshot(),snapshot(state));
  while(state.floatingItems[item.id]&&state.tick<2600){s.tick();copy.tick();}
  assert.deepEqual(copy.snapshot(),snapshot(state));
  assert(!state.floatingItems[item.id]);assert.equal(item.location.type,"ground");assert.equal(item.supportId,"ground");
  assert(!waterAt(item.x,item.z));assert(resolveItemSurface(hulls,item,item.kind));
  put(p,item.x,item.z);assert(exec(state,p,{type:"pickup",id:item.id}).ok);assert.equal(item.location.type,"inventory");
});

test("picking up a drifting item cancels its route without duplicate or late shore spawn",()=>{
  const state=createWorld(0,l),s=createSession(state),p=joinPlayer(state,"explorer"),item=state.items["mushroom-0"];
  put(p,item.x,item.z);assert(exec(state,p,{type:"pickup",id:item.id}).ok);
  const z=12,x=waterProfile(z).x;
  put(p,x-1.6,z);
  const r=exec(state,p,{type:"drop",id:item.id,slot:p.selected,point:{x,z,supportId:"water",surfaceY:waterAt(x,z).y}});assert(r.ok,r.reason);
  while(p.transfer)s.tick();assert.equal(item.supportId,waterSupport);
  for(let i=0;i<45;i++)s.tick();
  put(p,item.x,item.z);assert(pickupReachable(p.motion.position,item,hulls));
  assert(exec(state,p,{type:"pickup",id:item.id}).ok);assert(!state.floatingItems[item.id]);
  for(let i=0;i<1900;i++)s.tick();
  assert.equal(item.location.type,"inventory");assert(p.slots.includes(item.id));
  assert(!state.floatingItems[item.id]);
});

test("drift routes are bounded and use checked dry endpoints across several reaches and kinds",()=>{
  for(const seed of [0,2]){
    const layout=seed===0?l:generateLayout(seed),colliders=indexHulls(layout.solidHulls);
    for(const z of [-10,-2,5,12,19,29,41]){
      const q=waterProfile(z);
      for(const kind of ["pot","stone","stick","berry","mushroom"]){
        const p=resolveItemSurface(colliders,{x:q.x,z,supportId:waterSupport},kind);
        if(!p)continue;
        const item={id:kind+":"+z,kind,...p,location:{type:"ground"},rotation:[0,0,0],burial:floatBurial(kind)},state={tick:0,items:{[item.id]:item},itemRevision:0};
        beginWaterDrift(state,item,colliders);
        const job=state.floatingItems[item.id];
        assert(job.shore,"No valid beach for "+seed+" "+z+" "+kind);
        assert(job.points.at(-1).t<60*30);
        assert(!waterAt(job.shore.x,job.shore.z));
        for(let tick=6;tick<60*30;tick+=6){
          state.tick=tick;advanceFloatingItems(state,colliders);if(!state.floatingItems[item.id])break;
        }
        assert(!state.floatingItems[item.id]);assert(!waterAt(item.x,item.z),"Failed to wash ashore for "+seed+" "+z+" "+kind);
      }
    }
  }
});
