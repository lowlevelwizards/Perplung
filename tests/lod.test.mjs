import test from "node:test";
import assert from "node:assert/strict";
import {chooseDetail,distanceToBounds,densityKeep} from "../src/environment/streaming/lod.js";
import {generateLayout} from "../src/game/layout.js";
import {woodGeometry,placedWood} from "../src/environment/wood-geometry.js";
import {rockGeometry,rockDetailGeometry} from "../src/environment/rock-geometry.js";
import {surfaceAt} from "../src/environment/terrain.js";

test("LOD policy protects nearby activity and small screen details with hysteresis",()=>{
  assert.equal(chooseDetail(100,0,true,3),0);
  assert.equal(chooseDetail(20,8,false,0),0);
  assert.equal(chooseDetail(20,4,false,0),1);
  assert.equal(chooseDetail(40,1.7,false,1),2);
  assert.equal(chooseDetail(90,.6,false,2),3);
  assert.equal(chooseDetail(12,4,false,0),0);
  assert.equal(chooseDetail(12,4,false,1),1);
  assert.equal(chooseDetail(10,4,false,1),0);
  assert.equal(distanceToBounds({x:13,y:4,z:0},{minimum:{x:-12,y:0,z:-12},maximum:{x:12,y:5,z:12}}),1);
  for(let i=0;i<200;i++){const x=i*.43,z=i*.713;assert(!densityKeep(x,z,2)||densityKeep(x,z,1));assert(!densityKeep(x,z,3));}
});

test("authored wood LODs preserve ground lift, randomized crowns and collision rows",()=>{
  const layout=generateLayout(0);
  for(const spec of [...layout.trees,...layout.deadwood]){
    const surface=surfaceAt(spec.x,spec.z).y,full=placedWood(spec,surface);
    let previous=full.indices.length;
    for(let level=1;level<=3;level++){
      const local=woodGeometry(spec,level),geo=placedWood(spec,surface,local,full.groundLift);
      assert(geo.indices.length<=previous);previous=geo.indices.length;
      assert.equal(geo.groundLift,full.groundLift);assert.deepEqual(geo.crowns,full.crowns);
      assert.deepEqual(geo.collisionPoints,full.collisionPoints);
      assert(geo.indices.every(i=>i>=0&&i<geo.points.length));
      assert(geo.points.every(p=>Number.isFinite(p.y)));
    }
  }
});
test("all rock families retain original ring heights and fewer triangles",()=>{
  for(const full of Object.values(rockGeometry)){
    let previous=full.indices.length;
    for(let level=1;level<=3;level++){
      const g=rockDetailGeometry(full,level);
      assert(g.indices.length<=previous);previous=g.indices.length;
      assert.equal(g.rings[0],full.rings[0]);assert.equal(g.rings.at(-1),full.rings.at(-1));
      assert(g.indices.every(i=>i>=0&&i<g.positions.length/3));
    }
  }
});
