import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorld,persistentCheckpoint,restoreWorld,snapshot} from "../src/game/world.js";
import {generateLayout} from "../src/game/layout.js";
import {grassCatalogMetrics} from "../src/environment/grass-catalog.js";
import {fireflySettings,fireflyPockets,fireflyActivity,fireflyPulse,fireflyDrift,reactFirefly} from "../src/effects/fireflies.js";
const layout=generateLayout(0),world=createWorld(0,layout);
test("ambient fireflies use seeded, separated damp woodland pockets without authoritative records",()=>{
  const before=grassCatalogMetrics(layout.grass),a=fireflyPockets(layout),b=fireflyPockets(layout);assert.deepEqual(a,b);assert.deepEqual(grassCatalogMetrics(layout.grass),before);
  assert.equal(a.length,fireflySettings.groups);assert(a.some(p=>p.wet));assert(a.some(p=>Math.hypot(p.x+1.55,p.z+.2)<7));
  for(const [i,p] of a.entries()){assert.equal(p.motes.length,fireflySettings.perGroup);for(const q of a.slice(0,i))assert(Math.hypot(p.x-q.x,p.z-q.z)>=8);}
  assert.equal(Object.keys(world.wildlife).length,32);assert(!Object.values(world.wildlife).some(f=>f.species==="firefly"));
  assert(!Object.keys(persistentCheckpoint(world).wildlife).some(id=>id.startsWith("firefly:")));
});
test("night glow varies independently, fades at dawn and is entirely absent by day",()=>{
  assert.equal(fireflyActivity(12),0);assert.equal(fireflyActivity(0),1);assert.equal(fireflyActivity(20),1);
  assert(fireflyActivity(18.4)>0&&fireflyActivity(18.4)<1);assert(fireflyActivity(5.4)>0&&fireflyActivity(5.4)<1);
  const a=[],b=[];for(let t=0;t<12;t+=.025){const x=fireflyPulse(t,.17),y=fireflyPulse(t,.79);assert(x>=0&&x<=1);a.push(x);b.push(y);}
  assert(Math.max(...a)>.95&&Math.min(...a)<.05);assert(a.some((x,i)=>x>.9&&b[i]<.1));assert(a.every((x,i)=>!i||Math.abs(x-a[i-1])<.15));
});
test("running scatters nearby lights progressively and they ease back to their pocket",()=>{
  const p=fireflyPockets(layout)[0],m=p.motes[0],base=fireflyDrift(p,m,3),x=base.x-.8,z=base.z;
  const walking={...m},running={...m};
  for(let i=0;i<30;i++){reactFirefly(walking,base,[{x,z,speed:1}],1/60);reactFirefly(running,base,[{x,z,speed:3.5}],1/60);}
  assert(running.pushX>.8);assert(running.pushX>walking.pushX*2);
  const prev=running.pushX;reactFirefly(running,base,[],1/60);assert(running.pushX<prev&&running.pushX>prev*.9);
  for(let i=0;i<180;i++)reactFirefly(running,base,[],1/60);
  assert(Math.hypot(running.pushX,running.pushZ)<.02);
});
test("v79 compact and full saves discard retired firefly agents and clear only invalid frog hunts",()=>{
  const f=Object.values(world.wildlife).find(x=>x.species==="frog"),b=Object.values(world.wildlife).find(x=>x.species==="butterfly"),removed="firefly:retired";
  for(const state of [persistentCheckpoint(world),snapshot(world)]){
    state.version=79;state.wildlife[removed]={...state.wildlife[b.id],id:removed,species:"firefly"};
    state.wildlife[f.id].hunt={id:removed,target:{x:0,y:0,z:0},strikeTick:100,tried:false};
    state.wildlife[f.id].action={...state.wildlife[f.id].action,kind:"snap"};
    const restored=restoreWorld(state);assert.equal(Object.keys(restored.wildlife).length,32);
    assert.equal(restored.wildlife[f.id].hunt,null);assert.equal(restored.wildlife[f.id].action.kind,"rest");
    assert.deepEqual(restored.wildlife[b.id].action,b.action);
  }
});
