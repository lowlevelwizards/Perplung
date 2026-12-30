import {pointSpace,forestSpace} from "../src/game/spaces.js";
import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,generateCampLayout} from "../src/game/layout.js";
import {landscapeChunks,resolveLandscapeProposals} from "../src/environment/landscape-ecology.js";
import {terrainExtent,terrainHeight,dirtCoverage,surfaceAt,trailSegments,clearOfTrails} from "../src/environment/terrain.js";
import {chunkAt} from "../src/game/spatial.js";
import {createWorld,joinPlayer,execute,createSession,snapshot,restoreWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {resolveItemSurface} from "../src/game/item-surfaces.js";
import {woodlandDensity} from "../src/environment/landscape.js";
test("expanded seeded world keeps the original camp and unique stable chunk identities",()=>{
  assert.equal(terrainExtent,48);
  assert.equal(landscapeChunks().length,48);
  for(const seed of [0,1,9]){
    const camp=generateCampLayout(seed),world=generateLayout(seed),again=generateLayout(seed);
    assert.deepEqual(world,again);
    assert.deepEqual(world.items.slice(0,camp.items.length),camp.items);
    assert.deepEqual(world.trees.slice(0,camp.trees.length),camp.trees);
    assert.equal(world.items.filter(i=>i.kind==="pot").length,1);
    assert(world.trees.length>camp.trees.length*3&&world.items.length>camp.items.length*3);
    assert.equal(new Set(world.items.map(i=>i.id)).size,world.items.length);
    assert.equal(new Set(world.solidHulls.map(h=>h.id)).size,world.solidHulls.length);
    assert.equal(world.rockHulls.length,world.placements.boulder.length);
    for(const [i,p] of world.placements.boulder.entries())assert.equal(world.rockHulls[i].id,p.id??"rock-"+i);
    for(const i of world.items.filter(i=>i.id.includes(":")&&pointSpace(i)===forestSpace&&i.supportId==="ground")){
      const [kind,cx,cz]=i.id.split(":");assert.equal(i.kind,kind);
      assert.equal(chunkAt(i.x,i.z),cx+":"+cz);
    }
    assert(new Set(world.regions.map(r=>r.habitat)).size>=2);
    assert(world.solidHulls.every(h=>clearOfTrails(h.x,h.z,Math.max(0,h.radius-.04))));
  }
});
test("border resolution is independent of chunk iteration order",()=>{
  const a={id:"tree:1:0:0",x:23.9,z:4,radius:1,priority:11},b={id:"tree:2:0:0",x:24.1,z:4,radius:1,priority:10},c={id:"rock:2:0:1",x:30,z:4,radius:1,priority:5};
  assert.deepEqual(resolveLandscapeProposals([a,b,c]),[c,a].sort((a,b)=>a.id.localeCompare(b.id)));
  assert.deepEqual(resolveLandscapeProposals([c,b,a]),resolveLandscapeProposals([a,b,c]));
  assert.notEqual(woodlandDensity(7,32,18),woodlandDensity(8,32,18));
});
test("extended paths join the camp routes and shared terrain has no chunk-boundary gaps",()=>{
  assert(trailSegments.some(s=>Math.hypot(...s.a)>35));
  for(const p of [[-7,-23],[-12,23],[23,10]])assert(dirtCoverage(...p)>.5);
  for(const x of [-36,-24,-12,0,12,24,36])for(let z=-46;z<=46;z+=2)
    assert(Math.abs(terrainHeight(x-.0001,z)-terrainHeight(x+.0001,z))<.001);
});
test("outer collectible transfers survive snapshots and cross chunk boundaries",()=>{
  const layout=generateLayout(0),state=createWorld(0,layout),p=joinPlayer(state,"explorer"),session=createSession(state);
  const item=layout.items.find(i=>i.kind==="stick"&&i.id.includes(":")&&i.supportId==="ground");
  Object.assign(p.motion,createMotion(item.x,item.z,0));assert(execute(state,p.id,1,{type:"pickup",id:item.id}).ok);
  let next;
  for(let z=-40;z<40;z+=.75){
    const q=resolveItemSurface(layout.solidHulls,{x:24.4,z,supportId:"ground"},"stick");
    if(!q)continue;
    Object.assign(p.motion,createMotion(23.6,z,0));
    if(execute(state,p.id,p.lastSequence+1,{type:"drop",id:item.id,slot:0,point:q}).ok){next=q;break;}
  }
  assert(next);assert.notEqual(chunkAt(item.x,item.z),chunkAt(next.x,next.z));
  const copy=createSession(restoreWorld(snapshot(state)));for(let i=0;i<100;i++){session.tick();copy.tick();}
  assert.equal(state.items[item.id].location.type,"ground");assert.deepEqual(state.items[item.id],copy.state.items[item.id]);
});
