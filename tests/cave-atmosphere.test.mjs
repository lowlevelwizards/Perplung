import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {dungeonLayout} from "../src/game/dungeon-layout.js";
import {caveSection,caveOrigin,caveFloor,caveContains} from "../src/game/spaces.js";
import {floorShape,sideWall,sideRim,endWall,endRim,mouthShapes,exitShape,foregroundWall,caveDepthLight,paintCaveApproach,rootShape} from "../src/environment/cave-shape.js";
import {dirtMaskForLayout,rockMask,dirtMaskSize,terrainExtent} from "../src/environment/terrain.js";
const layout=generateLayout(0),d=dungeonLayout(layout);
function valid(g){
  const n=g.positions.length/3;
  assert(n>0);assert.equal(g.colors.length,n*4);assert.equal(g.uvs.length,n*2);
  assert(g.positions.every(Number.isFinite));assert(g.colors.every(Number.isFinite));assert(g.uvs.every(Number.isFinite));
  assert(g.indices.every(i=>Number.isInteger(i)&&i>=0&&i<n));assert.equal(g.indices.length%3,0);
}
test("the dressed cave has a bounded static mesh budget and exact physical floor contacts",()=>{
  const floor=floorShape();valid(floor);
  for(let i=0;i<floor.positions.length;i+=3){const [x,y,z]=floor.positions.slice(i,i+3);assert(Math.abs(y-caveFloor(x))<1e-8);assert(caveContains(x,z, -1e-7));}
  const arch=mouthShapes(d.mouth);let count=0;
  for(const g of [floor,exitShape(),arch.dark,arch.rear,...arch.groups.map(g=>g.mesh)]){valid(g);count+=g.indices.length/3;}
  for(const h of d.interior.filter(h=>h.render&&!h.traversable))for(const up of [false,true]){
    const body=(h.face?sideWall:endWall)(h,up),rim=(h.face?sideRim:endRim)(h,up);valid(body);valid(rim);count+=(body.indices.length+rim.indices.length)/3;
    if(h.face&&!up){for(let i=0;i<body.positions.length;i+=3){const [x,y,z]=body.positions.slice(i,i+3);if(y>caveFloor(x)+.8)continue;const sec=caveSection(x);assert(h.face*(z-sec.center)>=sec.width-.001,"lower rock must not intrude into the walkable floor");}}
  }
  assert(count<7000,`static architecture triangle count ${count}`);
  const roots=rootShape([[[0,3,0,.1],[.2,2,.1,.07],[.3,1,.3,.01]]]);valid(roots);
});
test("entrance dirt and mineral stamp is localized, deterministic and leaves authoritative terrain unchanged",()=>{
  const original=dirtMaskForLayout(layout),base={dirt:original.slice(),rock:rockMask.slice()},other={dirt:original.slice(),rock:rockMask.slice()};
  const stamp=paintCaveApproach(base,d.mouth);paintCaveApproach(other,d.mouth);
  assert.deepEqual(stamp,other);let changed=0;
  for(let i=0;i<stamp.dirt.length;i++)if(stamp.dirt[i]!==original[i]){
    const x=(i%dirtMaskSize+.5)*terrainExtent*2/dirtMaskSize-terrainExtent,z=(Math.floor(i/dirtMaskSize)+.5)*terrainExtent*2/dirtMaskSize-terrainExtent;
    assert(Math.abs(x-d.mouth.x)<3.2&&Math.abs(z-d.mouth.z)<2.2);changed++;
  }
  assert(changed>100&&changed<3000);assert.deepEqual(dirtMaskForLayout(layout),original);
});
test("cutaway selects the foreground wall instead of the whole chamber and daylight fades with depth",()=>{
  const west=d.interior.find(h=>h.face===-1&&h.x>100&&h.x<102),east=d.interior.find(h=>h.face===1&&h.x>100&&h.x<102),actor={x:101,y:caveFloor(101),z:0},eye={x:101,y:3.1,z:-5};
  assert(foregroundWall(west,eye,actor));assert(!foregroundWall(east,eye,actor));
  assert.equal(caveDepthLight(caveOrigin+2),0);assert(caveDepthLight(caveOrigin+11)>0&&caveDepthLight(caveOrigin+11)<1);assert.equal(caveDepthLight(caveOrigin+14),1);
});
