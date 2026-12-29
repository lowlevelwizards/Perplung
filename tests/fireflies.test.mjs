import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorld,joinPlayer,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {generateLayout} from "../src/game/layout.js";
import {fireflyRules,advanceFireflies,fireflySample} from "../src/game/wildlife/firefly.js";
import {fireflyActivity,activeInsect,insectPathClear,insectHabitat} from "../src/game/wildlife/insect-flight.js";
import {fireflyPulse} from "../src/animals/firefly.js";
import {startInsectHunt,advanceInsectHunt} from "../src/game/wildlife/foraging.js";
import {distance} from "../src/game/wildlife/common.js";
import {habitatOf} from "../src/game/wildlife/habitats.js";
const layout=generateLayout(0),world=createWorld(0,layout),rows=w=>Object.values(w.wildlife).filter(f=>f.species==="firefly"),night=540*60;
test("twelve fireflies inhabit four loose regional gatherings with real shared paths",()=>{
  const fs=rows(world);assert.equal(fs.length,fireflyRules.count);
  const groups=new Set(fs.map(f=>f.id.slice(0,f.id.lastIndexOf(":"))));assert.equal(groups.size,4);
  const h=insectHabitat(layout);
  for(const f of fs){
    const source=world.wildlife[f.id.slice(8,f.id.lastIndexOf(":"))];
    assert(source);assert.equal(f.nodes,source.nodes);assert.equal(f.links,source.links);
    assert(f.habitats.length>=2);assert(f.nodes[f.node].perched);assert(f.size<.14);
    for(const [i,ls] of f.links.entries())for(const l of ls)assert(insectPathClear(h,f.nodes[i],f.nodes[l.to],l));
  }
  assert(fs.some(f=>distance(f.home,{x:-1.55,z:-.2})<7));
});
test("glow gradually fades at dawn, returns at dusk and pulses smoothly and asynchronously",()=>{
  assert.equal(fireflyActivity(12),0);assert.equal(fireflyActivity(0),1);assert.equal(fireflyActivity(20),1);
  assert(fireflyActivity(18.4)>0&&fireflyActivity(18.4)<1);assert(fireflyActivity(5.4)>0&&fireflyActivity(5.4)<1);
  const a=[],b=[];
  for(let t=0;t<12;t+=.025){const x=fireflyPulse(t,.17),y=fireflyPulse(t,.79);assert(x>=0&&x<=1);a.push(x);b.push(y);}
  assert(Math.max(...a)>.95&&Math.min(...a)<.05);assert(a.some((x,i)=>x>.9&&b[i]<.1));assert(a.every((x,i)=>!i||Math.abs(x-a[i-1])<.15));
});
test("daytime rests at reachable perches, night flight and running escape",()=>{
  for(const raw of rows(world)){
    const f=structuredClone(raw),p=f.nodes[f.node],s={seed:0,tick:0,wildlife:{[f.id]:f},players:{p:{connected:true,motion:{position:{x:90,y:0,z:90},step:{average:0}}}}};
    for(let t=0;t<60*50;t+=6){s.tick=t;advanceFireflies(s);}
    assert.equal(f.action.kind,"perch");assert(f.nodes[f.node].perched);assert(!activeInsect(f,s.tick));
    s.tick=night;advanceFireflies(s);for(let i=0;i<12&&f.action.kind==="perch";i++){s.tick=f.action.endTick;advanceFireflies(s);}
    assert.notEqual(f.action.kind,"perch");assert(activeInsect(f,s.tick));
    const end=f.nodes[f.action.to];s.tick=f.action.endTick;s.players.p.motion.position={x:end.x+.3,y:end.y,z:end.z};s.players.p.motion.step.average=2.6;
    advanceFireflies(s);assert.equal(f.action.kind,"escape");assert(distance(f.nodes[f.action.to],s.players.p.motion.position)>distance(end,s.players.p.motion.position));
  }
});
test("frogs catch real fireflies at night, never sleeping ones by day, and prey renew elsewhere",()=>{
  const w=createWorld(0,layout),f=Object.values(w.wildlife).find(x=>x.species==="frog");
  for(const g of Object.values(w.wildlife))if(["dragonfly","butterfly"].includes(g.species))g.action={...g.action,kind:"absent"};
  let prey;
  find:for(const b of rows(w))for(const [i,p] of b.nodes.entries()){
    if(!b.links[i].length)continue;
    const n=f.nodes.findIndex((q,j)=>!q.wet&&f.links[j].length&&distance(q,p)>=.19&&distance(q,p)<.68&&p.y-q.y>.05&&p.y-q.y<.45);
    if(n<0)continue;
    f.node=n;f.huntUntil=0;f.action={kind:"rest",from:n,to:n,startTick:night,endTick:night+180};
    b.node=i;b.action={kind:p.perched?"perch":"hover",from:i,to:i,startTick:night,endTick:night+180};
    w.tick=0;assert(!startInsectHunt(w,f,layout));w.tick=night;
    if(startInsectHunt(w,f,layout)){prey=w.wildlife[f.hunt.id];break find;}
  }
  assert(prey&&prey.species==="firefly");w.tick=f.hunt.strikeTick;assert(advanceInsectHunt(w,f,layout));assert(!advanceInsectHunt(w,f,layout));
  assert.equal(fireflySample(prey,w.tick).opacity,0);
  const cp=restoreWorld(persistentCheckpoint(w));assert.equal(cp.wildlife[prey.id].action.kind,"absent");
  const previous=habitatOf(prey.nodes[prey.node]);joinPlayer(w,"p").motion.position={x:90,y:0,z:90};
  w.tick=prey.action.endTick;advanceFireflies(w);assert.equal(prey.action.kind,"emerge");assert.notEqual(habitatOf(prey.nodes[prey.node]),previous);
});
test("v78 checkpoint migration preserves existing butterfly actions while adding the new creatures",()=>{
  const cp=persistentCheckpoint(world);cp.version=78;for(const f of rows(world))delete cp.wildlife[f.id];
  const restored=restoreWorld(cp);assert.equal(rows(restored).length,12);
  const f=Object.values(world.wildlife).find(x=>x.species==="butterfly");assert.deepEqual(restored.wildlife[f.id].nodes,f.nodes);assert.deepEqual(restored.wildlife[f.id].action,f.action);
});
