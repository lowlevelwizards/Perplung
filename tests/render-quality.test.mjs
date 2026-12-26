import {shadowFocus} from "../src/environment/lighting.js";
import test from "node:test";
import assert from "node:assert/strict";
import {qualityProfiles,qualityProfile,createQuality,renderScale} from "../src/environment/streaming/render-quality.js";
import {chooseDetail} from "../src/environment/streaming/lod.js";

test("quality policy preserves all nearby visual detail and only removes distant geometry",()=>{
  for(const profile of Object.values(qualityProfiles)){
    for(let distance=0;distance<=100;distance+=2)for(const pixels of [.3,1,3,7,30]){
      assert.equal(chooseDetail(distance,pixels,true,3,profile),0);
      assert(chooseDetail(distance,pixels,false,0,qualityProfiles.economy)>=chooseDetail(distance,pixels,false,0,qualityProfiles.balanced));
      assert(chooseDetail(distance,pixels,false,0,qualityProfiles.balanced)>=chooseDetail(distance,pixels,false,0,qualityProfiles.high));
    }
  }
  assert.equal(qualityProfile("invalid"),qualityProfiles.balanced);
  assert.equal(renderScale(qualityProfiles.high,1),1);
  assert.equal(renderScale(qualityProfiles.high,3),1.25);
});
test("graphics selection changes only internal resolution and saves locally",()=>{
  let saved="bad",scales=[];
  const engine={setHardwareScalingLevel:v=>scales.push(v)},storage={getItem:()=>saved,setItem:(k,v)=>{saved=v;}};
  const quality=createQuality(engine,storage,()=>3);
  assert.equal(quality.name(),"balanced");
  assert.equal(quality.set("economy"),true);assert.equal(saved,"economy");assert.equal(scales.at(-1),1.25);
  assert.equal(quality.set("invalid"),false);assert.equal(quality.set("economy"),false);
  assert.equal(createQuality(engine,storage,()=>3).name(),"economy");
  const restricted={getItem(){throw Error("restricted");},setItem(){throw Error("restricted");}};
  assert.equal(createQuality(engine,restricted,()=>1).set("high"),true);
});

test("desktop can default to High while saved preferences and mobile defaults win",()=>{
  const engine={setHardwareScalingLevel(){}},storage={getItem:()=>null};
  assert.equal(createQuality(engine,storage,()=>1,"high").name(),"high");
  assert.equal(createQuality(engine,storage,()=>3).name(),"balanced");
  assert.equal(createQuality(engine,{getItem:()=>"economy"},()=>1,"high").name(),"economy");
});

test("shadow focus stays stable within its guard band and recenters after meaningful travel",()=>{
  const start=shadowFocus({x:.13,y:.1,z:-.1},null);
  assert.deepEqual(start,{x:0,y:0,z:0});
  for(let i=0;i<34;i++)assert.equal(shadowFocus({x:i*.1,y:.4,z:0},start),start);
  const next=shadowFocus({x:3.61,y:.1,z:0},start);
  assert.notEqual(next,start);assert.deepEqual(next,{x:3.5,y:0,z:0});
  assert.equal(shadowFocus({x:3.3,y:.2,z:0},next),next);
  assert.notEqual(shadowFocus({x:3.3,y:1.8,z:0},next),next);
});
