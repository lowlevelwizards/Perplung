import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {advanceWildlife} from "../src/game/wildlife/index.js";
import {dragonflyVariants,dragonflyRules,dragonflySample,dragonflyPathClear,insectHabitat,advanceDragonflies} from "../src/game/wildlife/dragonfly.js";
import {startInsectHunt,advanceInsectHunt} from "../src/game/wildlife/foraging.js";
import {dragonflyPose} from "../src/animals/dragonfly.js";
import {habitatOf} from "../src/game/wildlife/habitats.js";
import {distance,rngFor} from "../src/game/wildlife/common.js";
const layout=generateLayout(0,41),world=createWorld(0,layout),h=insectHabitat(layout);
const rows=w=>Object.values(w.wildlife).filter(f=>f.species==="dragonfly");
function fixture(){
  const w=createWorld(0,layout),f=Object.values(w.wildlife).find(f=>f.species==="frog");
  // An actual low hover in reach of the frog's genuine dry contact.
  for(const insect of rows(w))for(const [i,p] of insect.nodes.entries()){
    if(!insect.links[i].length||p.perched)continue;
    const n=f.nodes.findIndex((q,j)=>!q.wet&&f.links[j].length&&distance(q,p)>=.19&&distance(q,p)<.64&&p.y-q.y>.05&&p.y-q.y<.42);
    if(n<0)continue;
    f.node=n;f.action={kind:"rest",from:n,to:n,startTick:w.tick,endTick:w.tick+180};
    insect.node=i;insect.action={kind:"hover",from:i,to:i,startTick:w.tick,endTick:w.tick+180};
    if(startInsectHunt(w,f,layout))return {w,f,insect:w.wildlife[f.hunt.id]};
  }
  throw Error("No actual opportunity");
}
test("eight sparse residents, three colorways, real validated routes and alternate habitats",()=>{
  const insects=rows(world);assert.equal(insects.length,dragonflyRules.count);
  assert.deepEqual(new Set(insects.map(f=>f.variant)),new Set(dragonflyVariants));
  for(const [i,f] of insects.entries()){
    for(const o of insects.slice(0,i))assert(distance(f.nodes[f.node],o.nodes[o.node])>=2.4);
    assert(f.size>=.21&&f.size<.26);
    assert(f.habitats.length>=2&&f.nodes.length<100);assert(f.nodes.some(p=>p.perched));assert(f.nodes.some(p=>!p.perched));
    for(const [i,ls] of f.links.entries())for(const l of ls)assert(dragonflyPathClear(h,f.nodes[i],f.nodes[l.to],l));
    assert(f.habitatSteps.some(steps=>steps[f.node]>=0));
  }
});
test("flight is continuous and flight endpoints coincide with checked contacts",()=>{
  const f=structuredClone(rows(world)[0]),a=f.nodes[f.node],l=f.links[f.node][0],b=f.nodes[l.to];
  f.action={kind:"dart",from:f.node,to:l.to,startTick:0,endTick:90};
  assert(distance(dragonflySample(f,0),a)<1e-8);assert(distance(dragonflySample(f,90),b)<1e-8);
  for(let i=1;i<90;i++){const p=dragonflySample(f,i-1),q=dragonflySample(f,i);assert(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.25);}
  assert.equal(dragonflyPose("perch",.5,1).flight,0);assert.equal(dragonflyPose("dart",.5,1).flight,1);
});
test("a real frog snap consumes only a reachable insect; it remains absent then emerges elsewhere",()=>{
  const {w,f,insect}=fixture();assert.equal(f.action.kind,"snap");assert.equal(f.hunt.strikeTick-w.tick,18);
  w.tick=f.hunt.strikeTick;assert(advanceInsectHunt(w,f,layout));assert.equal(insect.action.kind,"absent");
  assert.equal(dragonflySample(insect,w.tick).opacity,0);assert(!advanceInsectHunt(w,f,layout));
  const cp=restoreWorld(persistentCheckpoint(w));assert.deepEqual(cp.wildlife[f.id].hunt,f.hunt);assert.equal(cp.wildlife[insect.id].action.kind,"absent");
  const prev=habitatOf(insect.nodes[insect.node]);joinPlayer(w,"p").motion.position={x:90,y:0,z:90};
  w.tick=insect.action.endTick;advanceDragonflies(w);assert.equal(insect.action.kind,"emerge");assert.notEqual(habitatOf(insect.nodes[insect.node]),prev);
});
test("a moving-away insect evades the snap, no fake catch or duplicate",()=>{
  const {w,f,insect}=fixture(),target=f.hunt.target,node=insect.nodes.findIndex((p,i)=>insect.links[i].length&&distance(p,target)>2);
  assert(node>=0);insect.node=node;insect.action={kind:"hover",from:node,to:node,startTick:w.tick,endTick:w.tick+180};
  w.tick=f.hunt.strikeTick;assert(!advanceInsectHunt(w,f,layout));assert.notEqual(insect.action.kind,"absent");
});
test("running causes flight and nighttime settles to real perches",()=>{
  const f=structuredClone(rows(world)[0]),start=f.nodes[f.node],s={seed:0,tick:0,wildlife:{[f.id]:f},players:{p:{connected:true,motion:{position:{x:start.x+.5,y:start.y,z:start.z},step:{average:2.6}}}}};
  advanceDragonflies(s);assert.equal(f.action.kind,"escape");assert(distance(f.nodes[f.action.to],s.players.p.motion.position)>distance(start,s.players.p.motion.position));
  s.players.p.motion.position={x:90,y:0,z:90};s.tick=12/24*18*60*60;f.action.endTick=s.tick;
  for(let i=0;i<30&&f.action.kind!=="perch";i++){advanceDragonflies(s);s.tick=f.action.endTick;}
  assert.equal(f.action.kind,"perch");assert(f.nodes[f.node].perched);
});

test("an observant dragonfly can evade a committed frog tongue before impact",()=>{
  const {w,f,insect}=fixture(),p=joinPlayer(w,"quiet"),here=f.nodes[f.node];
  p.motion.position={x:here.x-5,y:here.y,z:here.z};
  while(rngFor(w.seed,{id:insect.id+":hunt:"+f.id,serial:f.serial})()>.20)f.serial++;
  w.tick=f.action.startTick+6;advanceDragonflies(w);
  assert.equal(insect.action.kind,"escape");
  w.tick=f.hunt.strikeTick;assert(!advanceInsectHunt(w,f,layout));assert.notEqual(insect.action.kind,"absent");
});
