import test from "node:test";
import assert from "node:assert/strict";
import {createSpatialIndex,around,chunkAt,chunkBounds,chunkEntityId,indexHulls,nearbyHulls,sweptBounds,hullById,withoutHull,enableSpatialMetrics,drainSpatialMetrics} from "../src/game/spatial.js";
import {generateLayout} from "../src/game/layout.js";
import {supportBelow,sweepContact,resolveMove,resolveAirMove,walkingObstacles} from "../src/game/collision.js";
import {rayItemSurface,resolveItemSurface} from "../src/game/item-surfaces.js";
import {itemIndex,itemsChanged,inventoryMembers} from "../src/game/item-index.js";
import {createWorld,restoreWorld,snapshot} from "../src/game/world.js";
import {randomStream} from "../src/environment/generation.js";

test("chunk coordinates, overlapping footprints, unique IDs and stable query order",()=>{
  assert.equal(chunkAt(-.0001,12),"-1:1");
  assert.deepEqual(chunkBounds(-1,1),{minX:-12,minZ:12,maxX:0,maxZ:24});
  assert.notEqual(chunkEntityId("rock",-1,1,0),chunkEntityId("rock",0,1,0));
  const index=createSpatialIndex(),a={id:"a"},b={id:"b"};
  index.set(a,a,around(12,-12,2));index.set(b,b,around(12.5,-11.5));
  assert.deepEqual(index.query(around(12,-12,2)),[a,b]);
  index.set(a,a,around(12.5,-11.5));assert.deepEqual(index.query(around(12,-12,2)),[a,b]);
  index.set(a,a,around(-24,-24));assert.deepEqual(index.query(around(12,-12,2)),[b]);
  assert.deepEqual(index.query(around(-24,-24)),[a]);index.remove(a);
  assert.deepEqual(index.query(around(-24,-24)),[]);
});

test("indexed broadphase preserves complete ordered candidates across chunk borders",()=>{
  const original=generateLayout(0).solidHulls,rows=[];
  for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++)for(const h of original)
    rows.push({...h,minX:h.minX+x*48,maxX:h.maxX+x*48,minZ:h.minZ+z*48,maxZ:h.maxZ+z*48});
  const grid=indexHulls(rows.slice()),random=randomStream(1234);
  for(let i=0;i<5000;i++){
    const a={x:(random()-.5)*240,z:(random()-.5)*240},b={x:a.x+(random()-.5)*6,z:a.z+(random()-.5)*6},bounds=sweptBounds(a,b,.375);
    assert.deepEqual(nearbyHulls(grid,bounds),nearbyHulls(rows,bounds));
  }
});

test("indexed sweeps, landings, support and item rays match linear reference",()=>{
  const rows=generateLayout(0).solidHulls,grid=indexHulls(rows.slice()),random=randomStream(1235);
  for(let i=0;i<1000;i++){
    const a={x:(random()-.5)*42,y:0,z:(random()-.5)*42},b={x:a.x+(random()-.5)*3,y:0,z:a.z+(random()-.5)*3};
    assert.deepEqual(sweepContact(grid,a,b),sweepContact(rows,a,b));
    assert.deepEqual(resolveMove(grid,a,b),resolveMove(rows,a,b));
    assert.deepEqual(supportBelow(grid,a.x,a.z),supportBelow(rows,a.x,a.z));
    assert.deepEqual(resolveItemSurface(grid,a,"mushroom",true),resolveItemSurface(rows,a,"mushroom",true));
    assert.deepEqual(rayItemSurface(grid,{...a,y:8},{x:.04,y:-1,z:.03},12),rayItemSurface(rows,{...a,y:8},{x:.04,y:-1,z:.03},12));
  }
});

test("item index follows transfers across chunk boundaries and snapshot restore",()=>{
  const state=createWorld(),item=state.items["stick-0"],old={x:item.x,z:item.z},cache=itemIndex(state);
  assert(cache.near(old.x,old.z,.001).includes(item));
  item.location={type:"inventory",playerId:"player",slot:1};itemsChanged(state,[item.id]);
  assert.equal(itemIndex(state),cache);
  assert(!cache.near(old.x,old.z,.001).includes(item));
  assert.deepEqual(inventoryMembers(state,"player",1),[item]);
  Object.assign(item,{x:-12.01,z:24.01,location:{type:"ground",containerId:"pile:test"}});itemsChanged(state,[item.id]);
  assert(!inventoryMembers(state,"player",1).length);
  assert(cache.near(-12,24,.1).includes(item));assert.deepEqual(cache.members("pile:test"),[item]);
  const restored=restoreWorld(snapshot(state));assert.deepEqual(itemIndex(restored).near(-12,24,.1),[restored.items[item.id]]);
  // A network revision jump always invalidates the local derived cache.
  item.location={type:"consumed"};state.itemRevision+=2;
  assert(!itemIndex(state).near(-12,24,.1).includes(item));
});

test("support exclusion and vertical collision preserve linear reference and nearby work",()=>{
  const rows=generateLayout(0).solidHulls,grid=indexHulls(rows.slice()),source=rows.find(h=>h.kind==="log");
  assert(source);
  const view=walkingObstacles(grid,source.id),linear=rows.filter(h=>h.id!==source.id);
  assert.deepEqual(view,linear);assert.equal(walkingObstacles(grid,source.id),view);
  assert.equal(hullById(view,source.id),undefined);
  assert.equal(hullById(view,linear[0].id),linear[0]);
  const random=randomStream(1289),traces=Array.from({length:300},()=>{
    const start={x:(random()-.5)*42,y:random()*3,z:(random()-.5)*42};
    return [start,{x:start.x+(random()-.5)*2,y:start.y+(random()-.5)*.6,z:start.z+(random()-.5)*2}];
  });
  function reference(start,end,ignoreId,blockedIds){
    const bottom=Math.min(start.y,end.y),blockers=linear.filter(h=>h.id!==ignoreId&&(!h.surface||bottom<h.maxY+.014||blockedIds.includes(h.id)));
    const p=resolveMove(blockers,start,end);
    return {x:p.x,y:end.y,z:p.z};
  }
  const blocked=[linear[0].id],ignore=linear[1].id;
  enableSpatialMetrics(true);
  const expected=traces.map(([a,b])=>reference(a,b,ignore,blocked));
  const old=drainSpatialMetrics();
  const actual=traces.map(([a,b])=>resolveAirMove(view,a,b,ignore,blocked));
  const next=drainSpatialMetrics();enableSpatialMetrics(false);
  assert.deepEqual(actual,expected);
  assert(next.visited<old.visited*.20,JSON.stringify({old,next}));
  const mutable=linear.slice();const first=withoutHull(mutable,source.id);
  mutable.pop();assert.equal(withoutHull(mutable,source.id).length,first.length-1);
  console.log("Air-sweep broadphase visits:",old.visited,"→",next.visited);
});
