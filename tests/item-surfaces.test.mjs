import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,createSession,joinPlayer,execute,snapshot,restoreWorld} from "../src/game/world.js";
import {resolveItemSurface,rayItemSurface,pickupReachable,itemSurfaceY} from "../src/game/item-surfaces.js";
import {planItemDrop,pileTarget,pileMembers} from "../src/game/items.js";
import {createMotion} from "../src/game/motor.js";
import {surfaceAt} from "../src/environment/terrain.js";
import {hullContains,climbContact,bodyRadius} from "../src/game/collision.js";
const l=generateLayout(0),hulls=l.solidHulls;
const exec=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
function put(p,x,z,y=surfaceAt(x,z).y,id="ground"){Object.assign(p.motion,createMotion(x,z));p.motion.position.y=y;p.motion.supportId=id;}
function stablePoint(h,kind="stick"){for(let x=h.minX+.10;x<h.maxX-.10;x+=.06)for(let z=h.minZ+.10;z<h.maxZ-.10;z+=.06){const q=resolveItemSurface(hulls,{x,z,supportId:h.id},kind);if(q&&q.surfaceY-surfaceAt(x,z).y>.18)return q;}throw Error("No surface "+h.id);}
test("seeded perched mushrooms keep exactly the authored support in world checkpoints",()=>{
  const w=createWorld(0,l),perched=l.items.filter(i=>i.kind==="mushroom"&&i.supportId!=="ground");assert(perched.length>=5);
  for(const i of perched){const h=hulls.find(h=>h.id===i.supportId);assert(h);assert.equal(w.items[i.id].surfaceY,i.surfaceY);assert(Math.abs(climbContact(h,i.x,i.z,.10).y-i.surfaceY)<.001);}
  assert.deepEqual(restoreWorld(snapshot(w)),snapshot(w));
});
test("ray chooses the exposed solid, not terrain beneath it; invalid ground and narrow pot placements are rejected",()=>{
  const h=hulls.find(h=>h.id==="rock-1"),p=stablePoint(h),hit=rayItemSurface(hulls,{x:p.x,y:5,z:p.z},{x:0,y:-1,z:0},10);
  assert.equal(hit.supportId,h.id);assert(Math.abs(hit.surfaceY-p.surfaceY)<1e-7);
  // Visual cutaway only filters camera rays, not actual support.
  assert.equal(rayItemSurface([h],{x:p.x,y:5,z:p.z},{x:0,y:-1,z:0},10,()=>false),null);
  assert.equal(resolveItemSurface(hulls,{x:p.x,z:p.z,supportId:"ground"},"stick"),null);
  assert(resolveItemSurface(hulls,p,"stick"));assert.equal(resolveItemSurface(hulls,{x:h.minX,z:h.minZ,supportId:h.id},"pot"),null);
});
test("raised pickups are reachable from above or nearby, never from far below; a high drop stays on its support",()=>{
  const w=createWorld(0,l),a=joinPlayer(w,"a"),s=createSession(w),h=hulls.find(h=>h.id==="rock-3"),q=stablePoint(h),item=w.items["stick-0"];
  Object.assign(item,{...q,location:{type:"ground"}});
  put(a,q.x,q.z,surfaceAt(q.x,q.z).y);assert(!pickupReachable(a.motion.position,item,hulls));assert(!exec(w,a,{type:"pickup",id:item.id}).ok);
  put(a,q.x,q.z,q.surfaceY,h.id);assert(exec(w,a,{type:"pickup",id:item.id}).ok);
  // Put the item back on the same visible crown.
  const r=exec(w,a,{type:"drop",id:item.id,slot:a.selected,point:q});assert(r.ok,r.reason);assert.equal(r.transfer.point.supportId,h.id);
  const copy=createSession(restoreWorld(snapshot(w)));for(let i=0;i<100;i++){s.tick();copy.tick();}
  assert.deepEqual(copy.snapshot(),s.snapshot());assert.equal(item.supportId,h.id);assert.equal(item.surfaceY,q.surfaceY);
});
test("piles never merge between ground and an elevated surface, and all pile members have valid footholds",()=>{
  const w=createWorld(0,l),h=hulls.find(h=>h.id==="rock-1"),q=stablePoint(h),a=joinPlayer(w,"a"),s=createSession(w);
  const sticks=Object.values(w.items).filter(i=>i.kind==="stick").slice(0,4);
  for(const i of sticks){put(a,i.x,i.z);assert(exec(w,a,{type:"pickup",id:i.id}).ok);}
  const other=Object.values(w.items).find(i=>i.kind==="stick"&&!sticks.includes(i));assert(other);Object.assign(other,{x:q.x+.03,z:q.z,supportId:"ground",surfaceY:surfaceAt(q.x,q.z).y,location:{type:"ground"}});
  assert(!pileTarget(w,sticks[0],q).existing.some(i=>i.id===other.id));
  // Pick a broad crown where a compact bunch fits.
  let plan=null;for(let x=h.minX+.15;x<h.maxX-.15&&!plan;x+=.05)for(let z=h.minZ+.15;z<h.maxZ-.15&&!plan;z+=.05){
    const p=resolveItemSurface(hulls,{x,z,supportId:h.id},"stick");if(!p)continue;
    put(a,p.x,p.z,p.surfaceY,h.id);plan=planItemDrop(w,sticks.map(i=>i.id),a.motion.position,a.motion.yaw,p,hulls);
  }
  assert(plan);const result=exec(w,a,{type:"drop",slot:0,id:sticks[0].id,all:true,point:plan.requested});assert(result.ok,result.reason);
  for(let i=0;i<100;i++)s.tick();
  assert.equal(pileMembers(w,sticks[0]).length,4);assert(sticks.every(i=>i.supportId===h.id&&resolveItemSurface(hulls,i,i.kind)));
  assert.equal(other.supportId,"ground");
});
test("a ground-level toss onto a real low rock keeps the exact accepted elevated endpoint",()=>{
  const w=createWorld(0,l),a=joinPlayer(w,"toss"),s=createSession(w),item=w.items["stick-0"],h=hulls.find(h=>h.id==="rock-1");
  put(a,item.x,item.z);assert(exec(w,a,{type:"pickup",id:item.id}).ok);
  let distance=Infinity;for(const e of h.edges)if(e.nx>1e-8)distance=Math.min(distance,(e.offset+bodyRadius-e.nx*h.x-e.nz*h.z)/e.nx);
  put(a,h.x+distance+.3,h.z);a.motion.yaw=Math.PI/2;
  const q=resolveItemSurface(hulls,{x:h.x,z:h.z,supportId:h.id},item.kind,true);
  assert(q);const result=exec(w,a,{type:"drop",id:item.id,slot:a.selected,point:q});assert(result.ok,result.reason);
  const endpoint=result.transfer.landings.find(l=>l.id===item.id);assert(endpoint.surfaceY>surfaceAt(endpoint.x,endpoint.z).y+.15);
  for(let i=0;i<100;i++)s.tick();
  assert.equal(item.supportId,h.id);assert.equal(item.surfaceY,endpoint.surfaceY);assert.equal(item.x,endpoint.x);assert.equal(item.z,endpoint.z);
});

test("bush fruit cannot be used as a landing support and a picked berry drops as an ordinary item",()=>{
  const w=createWorld(0,l),a=joinPlayer(w,"picker"),s=createSession(w),berry=l.items.find(i=>i.kind==="berry");
  assert(berry.supportId.startsWith("bush:"));
  assert.equal(resolveItemSurface(hulls,berry,"berry"),null);
  put(a,berry.x,berry.z);assert(exec(w,a,{type:"pickup",id:berry.id}).ok);
  // Picked fruit uses the existing physical item drop action, not a new
  // object or a new bush attachment.
  put(a,-1.55,-.2);
  const r=exec(w,a,{type:"drop",id:berry.id,slot:a.selected,point:{x:-1.75,z:-.4,supportId:"ground"}});
  assert(r.ok,r.reason);for(let i=0;i<120;i++)s.tick();
  assert.equal(w.items[berry.id].location.type,"ground");
  assert.equal(w.items[berry.id].supportId,"ground");
  assert.deepEqual(restoreWorld(snapshot(w)),snapshot(w));
});
