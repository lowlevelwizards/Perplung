import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,profiles} from "../src/game/layout.js";
import {woodFamilies} from "../src/environment/wood-geometry.js";
import {createWorld,createSession,joinPlayer,execute,restoreWorld,persistentCheckpoint} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {canStoreBasket} from "../src/game/crafting.js";
import {sameItem} from "../src/game/items.js";
test("branches replace a mature tree's stick allocation and inherit all three actual bark colors",()=>{
  const colors=new Set();
  for(const seed of [0,2,5]){
    const l=generateLayout(seed),trees=new Map(l.treeHulls.map((h,i)=>[h.id,l.trees[i]])),used=new Set();
    assert(l.placements.branch.length>0);
    assert.equal([...l.placements.stick,...l.placements.forkedStick,...l.placements.branch].filter(p=>/^(stick|branch)-/.test(p.id)).length,profiles.stick.count);
    for(const b of l.placements.branch){
      const source=trees.get(b.anchorId);
      assert(source&&["adult","elder"].includes(source.age));
      assert(!used.has(b.anchorId));used.add(b.anchorId);
      assert(!l.placements.stick.some(p=>p.anchorId===b.anchorId));
      assert.equal(b.color,woodFamilies[source.family].bark);colors.add(b.color);
      assert.equal(l.items.find(i=>i.id===b.id)?.kind,"branch");
    }
  }
  assert.equal(colors.size,3);
});
test("branch is nonstacking, bulky, stays the same item through pickup, save and drop",()=>{
  const l=generateLayout(0),w=createWorld(0,l),p=joinPlayer(w,"test"),s=createSession(w),item=Object.values(w.items).find(i=>i.kind==="branch");
  Object.assign(p.motion,createMotion(item.x,item.z));
  const cmd=c=>execute(w,p.id,p.lastSequence+1,c);
  assert(cmd({type:"pickup",id:item.id}).ok);
  assert.equal(p.slots[5],item.id);assert.equal(p.selected,5);assert(p.equipped);
  assert(!p.slots.slice(0,5).includes(item.id));assert(!sameItem(item,item));
  assert(!canStoreBasket({kind:"openBasket",location:{type:"ground"}},item));
  assert.equal(restoreWorld(persistentCheckpoint(w)).items[item.id].location.slot,5);
  Object.assign(p.motion,createMotion(-1.55,-2.3));
  assert(cmd({type:"drop",slot:5,id:item.id,point:{x:-1.55,z:-2.8,supportId:"ground"}}).ok);
  for(let i=0;i<100;i++)s.tick();
  assert.equal(item.location.type,"ground");assert.equal(p.slots[5],null);assert.equal(item.color,l.placements.branch[0].color);
});

test("staff stays close to the body in a short continuous walking stroke and clears terrain",async()=>{
  const {staffContact,staffStroke}=await import("../src/character/staff.js"),{advanceMotion}=await import("../src/game/motor.js");
  const {surfaceAt}=await import("../src/environment/terrain.js");
  const l=generateLayout(0),m=createMotion(-1.5,-.7),dt=1/60;
  let planted=0,lifted=0;
  for(let i=0;i<300;i++){
    advanceMotion(m,dt,{x:0,z:i<40?0:-.44},false,null,undefined,null,l.solidHulls);
    const stroke=staffStroke(m),point=staffContact(m,l.solidHulls,stroke);
    assert(Number.isFinite(point.x+point.y+point.z));
    assert(stroke.fore>=.019&&stroke.fore<=.231&&stroke.side===.41);
    assert(stroke.lift>=0&&stroke.lift<=.099);
    if(point.planted){planted++;assert(point.y>=surfaceAt(point.x,point.z).y);}
    else lifted++;
  }
  assert(planted>100&&lifted>25);
  const m2=createMotion(),s={average:1.15,duration:.3,flight:0};
  for(const side of ["L","R"]){
    m2.step={...s,swing:side,elapsed:s.duration};const end=staffStroke(m2);
    m2.step={...s,swing:side==="L"?"R":"L",elapsed:0};const start=staffStroke(m2);
    assert(Math.abs(end.fore-start.fore)<1e-9);
    assert(Math.abs(end.lift-start.lift)<1e-9);
  }
});

test("staff run carry progresses from upright walking to forward running without resetting at footfalls",async()=>{
  const {staffStroke}=await import("../src/character/staff.js");
  const m=createMotion(),base={duration:.3,flight:0,elapsed:0,swing:"R"};
  assert.equal(staffStroke(m).run,0);
  const weights=[.55,1.15,1.65,1.9,2.6].map(average=>staffStroke({...m,step:{...base,average}}).run);
  assert.equal(weights[0],0);assert.equal(weights[1],0);assert(weights[2]>0&&weights[2]<weights[3]);assert.equal(weights[4],1);
  for(const swing of ["L","R"])for(const elapsed of [0,.15,.3])assert.equal(staffStroke({...m,step:{...base,swing,elapsed,average:2.6}}).run,1);
  assert.equal(staffStroke({...m,step:{...base,average:2.6,settling:true}}).run,0);
});

test("walking staff keeps the same world contact throughout support, then lifts to the next plant",async()=>{
  const {staffWalkContact,staffStroke}=await import("../src/character/staff.js"),{advanceMotion}=await import("../src/game/motor.js");
  const {surfaceAt}=await import("../src/environment/terrain.js");
  const l=generateLayout(0),m=createMotion(-1.5,-.7),dt=1/60;
  let prior=null,lastStep=null,locked=0,lifted=0;
  for(let i=0;i<330;i++){
    const speed=i<30?0:.44,dir=i<180?{x:0,z:-speed}:{x:speed*.707,z:-speed*.707};
    advanceMotion(m,dt,dir,false,"branch",undefined,null,l.solidHulls);
    const next=staffWalkContact(m,l.solidHulls,staffStroke(m),prior,dt),p=next.point;
    assert(Number.isFinite(p.x+p.y+p.z));
    const height=p.y-surfaceAt(p.x,p.z).y;
    if(m.step?.swing==="L"&&p.planted&&prior?.point.planted&&lastStep===m.step){
      assert(Math.hypot(p.x-prior.point.x,p.y-prior.point.y,p.z-prior.point.z)<1e-8);
      assert(height>=0&&height<.01);
      locked++;
    }
    if(m.step?.swing==="R"&&height>.035)lifted++;
    prior=next;lastStep=m.step;
  }
  assert(locked>100&&lifted>30);
});

test("running staff turns from the shoulder with a consistent, softly extended elbow",async()=>{
  const {staffRunArc}=await import("../src/character/staff.js");
  const upper=.195,forearm=.18,front=staffRunArc(-1,upper,forearm),back=staffRunArc(1,upper,forearm);
  assert(front.direction[2]<back.direction[2]);
  assert(front.direction[2]<0&&back.direction[2]>0);
  for(let i=0;i<=30;i++){
    const a=staffRunArc(i/15-1,upper,forearm);
    assert(Math.abs(a.reach-front.reach)<1e-9);
    assert(Math.abs(Math.hypot(...a.direction)-1)<1e-9);
    const elbow=Math.acos((upper*upper+forearm*forearm-a.reach*a.reach)/(2*upper*forearm));
    assert(Math.abs(elbow*180/Math.PI-150)<1e-6);
  }
});

test("running staff follow-through settles gently and remains bounded",async()=>{
  const {staffFollowThrough}=await import("../src/character/staff.js");
  let rock=0,peak=0;
  for(let i=0;i<240;i++){
    const phase=Math.sin(i/60*2*Math.PI*2.5),next=staffFollowThrough(rock,phase,1/60);
    assert(Math.abs(next-rock)<.045);
    peak=Math.max(peak,Math.abs(next));rock=next;
  }
  assert(peak>.05&&peak<.20);
  for(let i=0;i<120;i++)rock=staffFollowThrough(rock,0,1/60);
  assert(Math.abs(rock)<.001);
});
