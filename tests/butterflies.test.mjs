import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorld,joinPlayer,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {generateLayout} from "../src/game/layout.js";
import {butterflyRules,butterflyVariants,advanceButterflies,butterflySample} from "../src/game/wildlife/butterfly.js";
import {insectHabitat,insectPathClear,consumeInsect} from "../src/game/wildlife/insect-flight.js";
import {startInsectHunt,advanceInsectHunt} from "../src/game/wildlife/foraging.js";
import {butterflyPose} from "../src/animals/butterfly.js";
import {distance} from "../src/game/wildlife/common.js";
import {habitatOf} from "../src/game/wildlife/habitats.js";
const layout=generateLayout(0,41),world=createWorld(0,layout),h=insectHabitat(layout),rows=w=>Object.values(w.wildlife).filter(f=>f.species==="butterfly");
test("eight sparse woodland butterflies have seven palettes, connected contacts and physical curving paths",()=>{
  const f=rows(world);assert.equal(f.length,butterflyRules.count);assert.deepEqual(new Set(f.map(v=>v.variant)),new Set(butterflyVariants));
  assert(f.some(v=>Math.max(Math.abs(v.home.x),Math.abs(v.home.z))>24));assert(f.some(v=>v.home.x<0));assert(f.some(v=>v.home.z>12));
  for(const [i,v] of f.entries()){
    assert(v.habitats.length>=2&&v.nodes.length<60);assert(v.nodes.some(p=>p.perched&&p.sheltered));
    for(const o of f.slice(0,i))assert(distance(v.home,o.home)>4);
    for(const [j,ls] of v.links.entries())for(const l of ls)assert(insectPathClear(h,v.nodes[j],v.nodes[l.to],l));
  }
});
test("flutter and glide are continuous, reach real endpoints, and use slower wing beats",()=>{
  const f=structuredClone(rows(world)[0]),l=f.links[f.node][0],a=f.node;
  f.action={kind:"flight",from:a,to:l.to,startTick:0,endTick:120};
  assert(distance(butterflySample(f,0),f.nodes[a])<1e-8);assert(distance(butterflySample(f,120),f.nodes[l.to])<1e-8);
  for(let i=1;i<=120;i++){const p=butterflySample(f,i-1),q=butterflySample(f,i);assert(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.15);}
  assert.equal(butterflyPose("perch",.5,1).flight,0);assert.equal(butterflyPose("flight",.5,1).flight,1);
});
test("running startles butterflies; dusk sends them to nearby actual foliage",()=>{
  for(const raw of rows(world)){
    const f=structuredClone(raw),p=f.nodes[f.node],s={seed:0,tick:0,wildlife:{[f.id]:f},players:{p:{connected:true,motion:{position:{x:p.x+.55,y:p.y,z:p.z},step:{average:2.6}}}}};
    advanceButterflies(s);assert.equal(f.action.kind,"escape");
    s.players.p.motion.position={x:90,y:0,z:90};s.tick=500*60;f.action.endTick=s.tick;
    for(let i=0;i<45&&f.action.kind!=="perch";i++){advanceButterflies(s);s.tick=f.action.endTick;}
    assert.equal(f.action.kind,"perch");assert.equal(f.restSteps[f.node],0);
  }
});
test("real butterfly prey uses the shared snap, absence, regrowth, and checkpoint lifecycle",()=>{
  const w=createWorld(0,layout),f=Object.values(w.wildlife).find(x=>x.species==="frog");
  for(const g of Object.values(w.wildlife))if(g.species==="dragonfly")g.action={...g.action,kind:"absent"};
  let prey;
  find:for(const b of rows(w))for(const [i,p] of b.nodes.entries()){
    if(!b.links[i].length)continue;
    const n=f.nodes.findIndex((q,j)=>!q.wet&&f.links[j].length&&distance(q,p)>=.19&&distance(q,p)<.68&&p.y-q.y>.05&&p.y-q.y<.45);
    if(n<0)continue;
    f.node=n;f.huntUntil=0;f.action={kind:"rest",from:n,to:n,startTick:w.tick,endTick:w.tick+180};
    b.node=i;b.action={kind:p.perched?"perch":"hover",from:i,to:i,startTick:w.tick,endTick:w.tick+180};
    if(startInsectHunt(w,f,layout)){prey=w.wildlife[f.hunt.id];break find;}
  }
  assert(prey&&prey.species==="butterfly");w.tick=f.hunt.strikeTick;
  assert(advanceInsectHunt(w,f,layout));assert(!advanceInsectHunt(w,f,layout));assert(!consumeInsect(w,prey));
  const cp=restoreWorld(persistentCheckpoint(w));assert.equal(cp.wildlife[prey.id].action.kind,"absent");
  const previous=habitatOf(prey.nodes[prey.node]);joinPlayer(w,"p").motion.position={x:90,y:0,z:90};
  w.tick=prey.action.endTick;advanceButterflies(w);assert.equal(prey.action.kind,"emerge");assert.notEqual(habitatOf(prey.nodes[prey.node]),previous);
});
test("v76 saves gain butterflies without resetting existing insect decisions",()=>{
  const cp=persistentCheckpoint(world),dragon=Object.values(world.wildlife).find(f=>f.species==="dragonfly");
  cp.version=76;for(const b of rows(world))delete cp.wildlife[b.id];
  const restored=restoreWorld(cp);assert.equal(rows(restored).length,8);assert.deepEqual(restored.wildlife[dragon.id].action,dragon.action);
});

test("v77 saves retain butterfly identity and routes while gaining the full palette",()=>{
  const cp=persistentCheckpoint(world);cp.version=77;
  const old=rows(world).map(f=>({id:f.id,action:f.action,nodes:f.nodes}));
  const restored=restoreWorld(cp);assert.equal(rows(restored).length,8);
  assert.deepEqual(new Set(rows(restored).map(f=>f.variant)),new Set(butterflyVariants));
  for(const f of old){assert.deepEqual(restored.wildlife[f.id].action,f.action);assert.deepEqual(restored.wildlife[f.id].nodes,f.nodes);}
});
