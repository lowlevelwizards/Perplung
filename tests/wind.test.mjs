import test from "node:test";
import assert from "node:assert/strict";
import { createWind,windFrame,sampleWind,treeWindWeight,bushWindWeights,fruitWind } from "../src/environment/wind.js";
import { generateLayout } from "../src/game/layout.js";
import { placedWood } from "../src/environment/wood-geometry.js";
import { surfaceAt } from "../src/environment/terrain.js";

test("ambient wind has coherent, bounded moving gusts in world space",()=>{
  let min=Infinity,max=0,diverse=0,previous;
  for(let t=0;t<90;t+=.05){
    const f=windFrame(17,t),a=sampleWind(f,2,3),b=sampleWind(f,2.1,3),c=sampleWind(f,7,6);
    assert(Math.abs(Math.hypot(f.x,f.z)-1)<1e-9);
    assert(a.pressure>0&&a.pressure<1.1);
    min=Math.min(min,a.pressure);max=Math.max(max,a.pressure);
    assert(Math.hypot(a.x-b.x,a.z-b.z)<.075);
    if(Math.abs(a.pressure-c.pressure)>.12)diverse++;
    if(previous)assert(Math.hypot(a.x-previous.x,a.z-previous.z)<.12);
    previous=a;
    assert.deepEqual(a,sampleWind(windFrame(17,t),2,3));
  }
  assert(max-min>.35&&diverse>200);
});
test("a late join shares the world wind phase and packet jitter does not snap motion",()=>{
  const a=createWind(23),b=createWind(23);
  a.update(1/60,600);b.update(1/60,600);
  assert.deepEqual(a.frame,b.frame);
  const start=a.frame.time;
  a.update(1/60,598);assert(a.frame.time>start&&a.frame.time-start<.02);
  a.update(1/60,610);assert(a.frame.time-start<.04);
});
test("tree roots remain planted and crowns share their own stem's flex envelope",()=>{
  const layout=generateLayout(0);
  for(const spec of layout.trees){
    const geo=placedWood(spec,surfaceAt(spec.x,spec.z).y),tree=geo.windTree;
    assert.equal(treeWindWeight(tree,tree.base),0);
    assert(treeWindWeight(tree,tree.base+spec.height)>0);
    assert(treeWindWeight(tree,tree.base+spec.height)<.65);
    for(const crown of geo.crowns){
      assert.deepEqual(crown.windTree,tree);
      assert.equal(treeWindWeight(crown.windTree,crown.y),treeWindWeight(tree,crown.y));
    }
  }
});

test("crisp wind strokes occasionally make a continuous, bounded loop",async()=>{
  const {windStrokeAt}=await import("../src/effects/wind-trails.js");
  for(let age of [0,.15,.5,.85,1]){
    const plain=Array.from({length:101},(_,i)=>windStrokeAt(i/100,age,2,.7,0));
    assert(plain.every((p,i)=>i===0||p.along>plain[i-1].along));
    const curl=Array.from({length:101},(_,i)=>windStrokeAt(i/100,age,2,.7,1));
    assert(curl.every(p=>Number.isFinite(p.along+p.across)&&Math.abs(p.along)<1.5&&Math.abs(p.across)<1.1));
    assert(Math.abs(curl[0].along+1)<1e-7&&Math.abs(curl.at(-1).along-1)<1e-7);
    assert(curl.every((p,i)=>i===0||Math.hypot(p.along-curl[i-1].along,p.across-curl[i-1].across)<.15));
    if(age===.5){assert(curl.some((p,i)=>i>0&&p.along<curl[i-1].along));assert(Math.max(...curl.map(p=>p.across))>.6);}
  }
});

test("attached fruit has bounded primary and secondary motion, including contact rustle",()=>{
  const bush={x:2,z:5,width:1.6,depth:1.4,height:.9},a={x:2.5,y:.6,z:5.2},weights=bushWindWeights(bush.width,bush.height,.74,.85);
  let min=Infinity,max=-Infinity,previous;
  for(let t=0;t<60;t+=.03){
    const f=windFrame(0,t),m=fruitWind(f,a,bush,weights,null);
    assert(Object.values(m).every(Number.isFinite));
    assert(Math.hypot(m.x,m.z)<.35&&Math.abs(m.pitch)<.25&&Math.abs(m.roll)<.25);
    assert.deepEqual(m,fruitWind(f,a,bush,weights,null));
    if(previous)assert(Math.hypot(m.x-previous.x,m.z-previous.z,m.pitch-previous.pitch,m.roll-previous.roll)<.05);
    min=Math.min(min,m.roll);max=Math.max(max,m.roll);previous=m;
  }
  assert(max-min>.09);
  const f=windFrame(0,4),base=fruitWind(f,a,bush,weights,null),contact=fruitWind(f,a,bush,weights,{pushX:.7,pushZ:.2});
  assert(contact.x>base.x&&contact.y<base.y);
});
