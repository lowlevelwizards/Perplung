import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {createWildlife,advanceWildlife,sampleWildlife} from "../src/game/wildlife/index.js";
import {habitatOf} from "../src/game/wildlife/habitats.js";
import {distance} from "../src/game/wildlife/common.js";

const layout=generateLayout(0),animals=Object.values(createWildlife(layout));
test("each resident has connected natural alternative areas without increasing population",()=>{
  assert.equal(animals.filter(f=>!["dragonfly","butterfly","firefly"].includes(f.species)).length,16);
  assert.equal(animals.filter(f=>f.species==="dragonfly").length,8);
  assert.equal(animals.filter(f=>f.species==="butterfly").length,8);
  assert.equal(animals.filter(f=>f.species==="firefly").length,12);
  for(const f of animals){
    assert(f.habitats.length>=2&&f.nodes.length<250);
    for(const h of f.habitats){assert.equal(habitatOf(f.nodes[h.homeNode]),h.id);assert(f.habitatSteps[h.id][f.node]>=0);}
    assert(f.habitats.slice(1).some(h=>distance(f.home,f.nodes[h.homeNode])>=4));
  }
});
test("ordinary offscreen time and fright can carry animals to different real areas",()=>{
  const totals={};
  for(const raw of animals){
    const stat=totals[raw.species]??={count:0,quiet:0,scared:0};
    stat.count++;
    for(const scare of [false,true]){
      const f=structuredClone(raw),start=f.nodes[f.node],home=habitatOf(start),motion={position:scare?{x:start.x+1.25,y:start.y,z:start.z}:{x:start.x+40,y:start.y,z:start.z+40},step:{average:scare?2.6:0},idleTime:10};
      const state={seed:0,tick:0,wildlife:{[f.id]:f},players:{p:{connected:true,motion}}};
      let seen=f.serial,relocated=false;
      const offset=f.species==="firefly"?540*60:0;
      for(let t=0;t<60*(scare?110:240);t+=6){
        state.tick=t+offset;if(scare&&t===18*60){motion.position={x:start.x+35,y:start.y,z:start.z+35};motion.step.average=0;}
        advanceWildlife(state);
        if(seen!==f.serial){seen=f.serial;const a=f.action;if(a.from!==a.to)assert(f.links[a.from].some(l=>l.to===a.to));assert(Number.isFinite(sampleWildlife(f,state.tick).y));}
        if(f.habitats.some(h=>f.node===h.homeNode&&h.id!==home)){relocated=true;break;}
      }
      if(relocated)stat[scare?"scared":"quiet"]++;
    }
  }
  console.log("actual habitat changes",totals);
  for(const s of Object.values(totals)){assert(s.quiet>=s.count*.75);assert(s.scared>=s.count*.5);}
});
test("a relocating animal keeps its destination and physical current edge across save restoration",()=>{
  const world=createWorld(0,layout);
  const f=Object.values(world.wildlife).find(f=>f.species==="rabbit");
  f.roamTarget=1;
  const l=f.links[f.node].find(l=>f.habitatSteps[1][l.to]>=0&&f.habitatSteps[1][l.to]<f.habitatSteps[1][f.node]);
  assert(l);f.serial=20;f.action={kind:"relocate",from:f.node,to:l.to,startTick:8,endTick:45};
  const copy=restoreWorld(persistentCheckpoint(world)),restored=copy.wildlife[f.id];
  assert.equal(restored.roamTarget,1);assert.deepEqual(restored.action,f.action);assert.deepEqual(restored.nodes,f.nodes);
});
