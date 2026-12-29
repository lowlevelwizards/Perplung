import test from "node:test";
import assert from "node:assert/strict";
import {renderRegionAt,partitionRegions,sceneResources,renderRegionSize,regionWanted,residentActors,showRegion} from "../src/environment/streaming/regions.js";
import {distanceToBounds} from "../src/environment/streaming/lod.js";
import {createPlantMotionSystem} from "../src/environment/plant-render.js";
import {generateLayout} from "../src/game/layout.js";

test("render regions are stable 2x2 logical chunks with one owner per prop",()=>{
  assert.equal(renderRegionSize,24);
  assert.equal(renderRegionAt(-12,-12),"0:0");
  assert.equal(renderRegionAt(-12.001,11.99),"-1:0");
  assert.equal(renderRegionAt(12,12),"1:1");
  for(let seed=0;seed<5;seed++){
    const layout=generateLayout(seed),scenery=[...layout.trees,...layout.deadwood,...layout.bushes,...layout.treeCrowns,...layout.grass.tufts,...layout.items];
    const groups=partitionRegions(scenery),flat=[...groups.values()].flat();
    assert.equal(flat.length,scenery.length);assert.equal(new Set(flat).size,scenery.length);
    for(const [key,rows] of groups)assert(rows.every(row=>renderRegionAt(row.x,row.z)===key));
    assert.deepEqual([...partitionRegions(scenery).keys()],[...groups.keys()]);
  }
});
test("regional resource registry reuses one asset across all batches",()=>{
  const assets=sceneResources();let builds=0;
  const a=assets.get("wood",()=>({build:++builds})),b=assets.get("wood",()=>({build:++builds}));
  assert.equal(a,b);assert.equal(builds,1);assert.equal(assets.size,1);
});
test("one plant solver changes only contacted region buffers then recovers",()=>{
  const system=createPlantMotionSystem(),a={motion:new Float32Array(4),revision:0},b={motion:new Float32Array(4),revision:0};
  const plant=(x,batch)=>({x,z:0,displayY:0,height:.5,contactRadius:1,renderIndex:0,renderBatch:batch});
  system.register([plant(.3,a)]);system.register([plant(25,b)]);
  for(let i=0;i<20;i++)system.react(1/60,[{x:0,y:0,z:0}]);
  assert(a.motion[0]>.25);assert.equal(b.revision,0);
  for(let i=0;i<20;i++)system.react(1/60,[{x:24.7,y:0,z:0}]);
  assert(b.motion[0]>.25);
  for(let i=0;i<120;i++)system.react(1/60,[]);
  assert(Math.abs(a.motion[0])<.002&&Math.abs(b.motion[0])<.002);
});

test("items and their shadows share the existing visibility and hysteresis policy",()=>{
  const eye={x:0,y:3,z:0},actors=[{x:0,z:5},{x:12,z:-2},{x:48,z:40}];
  const relevant=residentActors(eye,actors);assert.equal(relevant.length,2);
  for(let z=-32;z<=32;z+=2)for(let x=-32;x<=32;x+=2){
    const bounds={minimum:{x,y:-1,z},maximum:{x:x+3,y:2,z:z+3}};
    for(const shown of [false,true])for(const distance of [14,28]){
      const before=actors.some((p,i)=>(i===0||Math.hypot(p.x-eye.x,p.z-eye.z)<24)&&distanceToBounds(p,bounds,true)<=8)
        ||distanceToBounds(eye,bounds)<distance*(shown?1.14:.90);
      assert.equal(regionWanted(bounds,eye,relevant,shown,distance),before);
    }
  }
  let enabled=false,writes=0;
  const mesh={isEnabled:()=>enabled,setEnabled(v){enabled=v;writes++;}};
  showRegion(mesh,false);showRegion(mesh,true);showRegion(mesh,true);showRegion(mesh,false);
  assert.equal(writes,2);
});
test("a hidden or cancelled bush LOD cannot replace a visible fruit support contact",()=>{
  const system=createPlantMotionSystem();
  const a={x:0,z:0,contactRadius:1,supportId:"bush:one"},b={...a};
  let enabled=false;
  system.register([a],{isEnabled:()=>true});
  system.register([b],{isEnabled:()=>enabled});
  assert.equal(system.contactFor(a.supportId),a);
  enabled=true;assert.equal(system.contactFor(a.supportId),b);
  system.unregister([b]);assert.equal(system.contactFor(a.supportId),a);
  system.unregister([a]);assert.equal(system.contactFor(a.supportId),undefined);
});
