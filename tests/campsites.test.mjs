import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout } from "../src/game/layout.js";
import { campsiteSpacing } from "../src/environment/campsites.js";
import { createSession,createWorld,restoreWorld,advanceWorld,joinPlayer,execute } from "../src/game/world.js";
import { createMotion } from "../src/game/motor.js";
import { allCampfires,completeRing,planPitItems,pendingDrops } from "../src/game/campfire-state.js";
import { clearOfTrails,clearOfWater,surfaceAt,dirtMask,dirtMaskForLayout,dirtCoverage,campsiteCoverage } from "../src/environment/terrain.js";
import { hullContains,sweepContact,clearUnder } from "../src/game/collision.js";
import { itemsChanged } from "../src/game/item-index.js";
const layout=generateLayout(0);
test("three widely separated camps include optional ruin courtyards and remote woodland clearings connected to trails",()=>{
 const base=dirtMask.slice();
 for(const seed of [0,1,9,17]){
  const l=seed===0?layout:generateLayout(seed),sites=l.campsites,mask=dirtMaskForLayout(l);
  assert.equal(sites.length,2);assert.equal(new Set(sites.map(c=>c.id)).size,2);
  assert(sites.filter(c=>c.ruinId).length>=1);
  if(seed===0)assert.deepEqual(new Set(sites.map(c=>c.ruinId)),new Set(["ruin-fieldstone","ruin-megalithic"]));
  assert.equal(dirtMaskForLayout(l),mask);assert.deepEqual(dirtMask,base);
  for(const [i,c] of sites.entries()){
   assert(c.stones.length===8);assert(clearOfWater(c.x,c.z,1.65));
   assert(clearOfTrails(c.x,c.z,1.05));assert(!l.solidHulls.some(h=>hullContains(h,c.x,c.z,.88)&&!(clearUnder(h,c.y)&&!hullContains(h,c.x,c.z))));
   assert(sites.slice(0,i).every(q=>Math.hypot(c.x-q.x,c.z-q.z)>=campsiteSpacing));
   assert(Math.hypot(c.x,c.z)>=campsiteSpacing);
   assert(dirtCoverage(c.x,c.z,mask)>.99);assert.equal(surfaceAt(c.x,c.z,mask).kind,"dirt");
   assert.equal(surfaceAt(c.x,c.z,mask).y,surfaceAt(c.x,c.z).y);
   assert(l.grass.tufts.every(g=>g.rootY!=null||campsiteCoverage(g.x,g.z,c)<=.24));
   assert(c.access.points.length>=2);
   const trailEnd=c.access.points.at(-1);assert(dirtCoverage(trailEnd.x,trailEnd.z)>.5);
   for(let j=1;j<c.access.points.length;j++){
     const a=c.access.points[j-1],b=c.access.points[j],dx=b.x-a.x,dz=b.z-a.z,n=Math.ceil(Math.hypot(dx,dz)/.25);
     for(let k=0;k<=n;k++){
       const x=a.x+dx*k/n,z=a.z+dz*k/n;assert(dirtCoverage(x,z,mask)>.90);assert.equal(surfaceAt(x,z,mask).kind,"dirt");
       if(k){const px=a.x+dx*(k-1)/n,pz=a.z+dz*(k-1)/n;assert(!sweepContact(l.solidHulls,{x:px,z:pz,y:surfaceAt(px,pz).y},{x,z,y:surfaceAt(x,z).y}));}
     }
   }
   if(c.ruinId){
     const ruin=l.landmarks.find(r=>r.id===c.ruinId);assert(ruin);
     const dx=ruin.entry.x-c.x,dz=ruin.entry.z-c.z,d=Math.hypot(dx,dz),q={x:c.x+dx/d*1.12,z:c.z+dz/d*1.12};q.y=surfaceAt(q.x,q.z).y;
     const entry={...ruin.entry,y:surfaceAt(ruin.entry.x,ruin.entry.z).y};
     assert(!sweepContact(l.solidHulls,entry,q));
   }else assert(!l.solidHulls.some(h=>hullContains(h,c.x,c.z,2.22)));
  }
  assert(sites[0].stones.filter(s=>!s).length>=3&&sites[0].stones.filter(s=>!s).length<=5);
  assert(sites[1].stones.filter(s=>!s).length>=5);
  assert.equal(dirtCoverage(0,0,mask),dirtCoverage(0,0));
 }
 assert.deepEqual(generateLayout(0).campsites,layout.campsites);
});
function pocket(w,p,kind,amount,slot=0){
 const chosen=Object.values(w.items).filter(i=>i.kind===kind&&i.location.type==="ground"&&!i.cooked).slice(0,amount);
 assert.equal(chosen.length,amount);
 for(const i of chosen)i.location={type:"inventory",playerId:p.id,slot};
 p.slots[slot]=chosen[0].id;p.selected=slot;p.equipped=true;itemsChanged(w,chosen.map(i=>i.id));return chosen;
}
function place(p,c){
 const r=layout.landmarks.find(r=>r.id===c.ruinId),dx=r?r.entry.x-c.x:1,dz=r?r.entry.z-c.z:0,d=Math.hypot(dx,dz);
 Object.assign(p.motion,createMotion(c.x+dx/d*1.05,c.z+dz/d*1.05,Math.atan2(dx,dz)));
}
function command(w,p,cmd){return execute(w,p.id,p.lastSequence+1,cmd);}
function drop(w,p,c,all=true,slot=0){return command(w,p,{type:"drop",slot,id:p.slots[slot],pitId:c.id,all,allowReject:true});}
function settle(w){for(let i=0;i<150;i++)advanceWorld(w);}
test("a remote site takes only missing stones, reserves concurrent stacks, bounces overflow, and stays restored across checkpoints",()=>{
 const w=createWorld(0,layout),c=w.campfires["campfire-2"],a=joinPlayer(w,"a"),b=joinPlayer(w,"b");
 c.stones=[true,true,true,true,true,true,null,null];place(a,c);place(b,c);
 const aa=pocket(w,a,"stone",4),bb=pocket(w,b,"stone",4);
 const first=drop(w,a,c),second=drop(w,b,c);
 assert(first.ok&&second.ok);assert.equal(first.transfer.pitItems.filter(e=>e.destination==="stone").length,2);
 assert.equal(second.transfer.pitItems.filter(e=>e.destination==="stone").length,0);
 assert.equal(pendingDrops(w,c.id).length,2);assert.equal(pendingDrops(w,w.campfire.id).length,0);
 settle(w);
 assert(completeRing(c));assert.equal(c.stones.filter(s=>typeof s==="string").length,2);
 assert.equal(aa.filter(i=>i.location.type==="consumed").length,2);
 assert.equal(bb.filter(i=>i.location.type==="ground").length,4);
 assert([...aa,...bb].filter(i=>i.location.type==="ground").every(i=>Math.hypot(i.x-c.x,i.z-c.z)>.76));
 assert.equal(w.campfire.stones.filter(s=>typeof s==="string").length,0);
 const copy=restoreWorld(createSession(w).checkpoint());assert.deepEqual(copy.campfires,w.campfires);
});
test("incomplete sites reject sticks, and repaired sites cook and light independently at their actual coordinates",()=>{
 const w=createWorld(0,layout),c=w.campfires["campfire-2"],p=joinPlayer(w,"a");
 c.stones=[true,true,true,true,true,true,null,null];place(p,c);pocket(w,p,"stick",3);const rejected=drop(w,p,c);
 assert(rejected.ok&&rejected.transfer.pitItems.every(e=>e.destination==="bounce"));settle(w);assert(!c.fuel.length);
 pocket(w,p,"stone",2);assert(drop(w,p,c).ok);settle(w);assert(completeRing(c));
 pocket(w,p,"stick",3);assert(drop(w,p,c).ok);settle(w);assert.equal(c.fuel.length,3);
 assert(command(w,p,{type:"light",pitId:c.id}).ok);assert(c.lit&&!w.campfire.lit);
 pocket(w,p,"mushroom",1);const m=w.items[p.slots[0]];assert(drop(w,p,c,false).ok);settle(w);
 for(let i=0;i<300;i++)advanceWorld(w);
 assert(m.cooked&&m.location.type==="ground");assert(Math.hypot(m.x-c.x,m.z-c.z)<1.5);
 place(p,c);const [pot]=pocket(w,p,"pot",1,4);assert(drop(w,p,c,false,4).ok);settle(w);assert.equal(c.potId,pot.id);
 pocket(w,p,"mushroom",3);assert(drop(w,p,c).ok);settle(w);assert.equal(c.ingredients,3);
 assert(command(w,p,{type:"stirSoup",pitId:c.id}).ok);settle(w);assert.equal(c.servings,4);
 assert(command(w,p,{type:"serveSoup",pitId:c.id}).ok);assert.equal(c.servings,3);
 Object.assign(p.motion,createMotion(0,0,0));assert(!command(w,p,{type:"toggleFire",pitId:c.id}).ok);
 assert(allCampfires(w).length===3);
});

test("ruin courtyard repairs accept stacks and valid overflow from the actual doorway side",()=>{
 const w=createWorld(0,layout),p=joinPlayer(w,"a");
 for(const c of Object.values(w.campfires).filter(c=>c.ruinId)){
  const ruin=layout.landmarks.find(r=>r.id===c.ruinId),dx=ruin.entry.x-c.x,dz=ruin.entry.z-c.z,d=Math.hypot(dx,dz);
  Object.assign(p.motion,createMotion(c.x+dx/d*1.12,c.z+dz/d*1.12,Math.atan2(dx,dz)));
  while(!completeRing(c)){
   const stones=pocket(w,p,"stone",4),missing=c.stones.filter(s=>!s).length,r=drop(w,p,c);
   assert(r.ok,r.reason);settle(w);
   assert.equal(stones.filter(i=>i.location.type==="consumed").length,Math.min(4,missing));
   assert(stones.filter(i=>i.location.type==="ground").every(i=>Math.hypot(i.x-c.x,i.z-c.z)>.76));
  }
  pocket(w,p,"stick",3);assert(drop(w,p,c).ok);settle(w);
  assert(command(w,p,{type:"light",pitId:c.id}).ok);
 }
});
