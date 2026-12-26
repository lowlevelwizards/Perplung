import test from "node:test";
import assert from "node:assert/strict";
import { ignitionEnvelope,steadyFirePulse,fireVisualProfiles } from "../src/effects/fire.js";
import { generateLayout } from "../src/game/layout.js";
import { woodGeometry,woodAtlasPanels } from "../src/environment/wood-geometry.js";

test("the whole fire has one smooth ignition swell and a restrained steady pulse",()=>{
  const samples=Array.from({length:361},(_,i)=>ignitionEnvelope(i/60));
  const max=Math.max(...samples),peak=samples.indexOf(max);
  assert.equal(samples[0],0);assert(max>1.3&&max<1.5);
  assert(peak/60>.24&&peak/60<.5);
  assert(samples.slice(peak+1).every((n,i)=>n<=samples[peak+i]+1e-10));
  assert(Math.abs(samples.at(-1)-1)<1e-6);
  assert(samples.every((n,i)=>i===0||Math.abs(n-samples[i-1])<.18));
  for(let t=0;t<60;t+=.01)assert(Math.abs(steadyFirePulse(t)-1)<=.071);
  assert(fireVisualProfiles.open.flameRate<40&&fireVisualProfiles.open.smokeRate<5);
  assert(fireVisualProfiles.covered.flameRate<15&&fireVisualProfiles.covered.smokeRate<4);
});
test("deadwood maps to its original dedicated grain swatch while living trees retain age bark",()=>{
  const l=generateLayout(0),legacy=woodAtlasPanels[4],cut=woodAtlasPanels[3];
  for(const spec of [...l.deadwood,...l.trees]){
    const geo=woodGeometry(spec),tree=!!spec.age;
    for(let i=0;i<geo.surfaces.length;i++){
      const u=geo.uvs[i*2]*1024;
      if(geo.surfaces[i]==="cut"||geo.surfaces[i]==="rim")assert(u>=cut.x&&u<=cut.x+cut.width);
      if(geo.surfaces[i]==="bark"){
        if(tree)assert(u<cut.x);else assert(u>=legacy.x&&u<=legacy.x+legacy.width);
      }
    }
  }
});

test("authored burn phases keep one- and two-stick flames visible until the final fade",async()=>{
  const {flameSizeForFuel}=await import("../src/effects/fire.js");
  assert.equal(flameSizeForFuel(0),0);
  assert(flameSizeForFuel(1/3)>.65&&flameSizeForFuel(1/3)<.8);
  assert(flameSizeForFuel(2/3)>.85&&flameSizeForFuel(2/3)<1);
  assert(flameSizeForFuel(.6/3)>.55);
  assert(flameSizeForFuel(.12/3)<.40);
  let prev=0;
  for(let i=0;i<=1000;i++){
    const next=flameSizeForFuel(i/600);assert(next>=prev-1e-9&&next-prev<.09);prev=next;
  }
});

test("local fire shadows project away from the source and vanish outside the light",async()=>{
  const {projectedFireFootprint}=await import("../src/environment/fire-shadows.js");
  const source={x:0,y:.32,z:0},caster={x:1,y:0,z:.35},row=new Float64Array(6);
  assert(projectedFireFootprint(source,caster,.22,1.2,3.3,.6,0,row));
  assert(row[0]>caster.x&&row[1]>caster.z&&row[2]>0&&row[3]>0);
  const distance=Math.hypot(row[0],row[1]);
  assert(distance<3.3&&row[4]>0&&row[4]<.6);
  const body=[...row];
  assert(projectedFireFootprint(source,caster,.27,1.45,3.3,.5,1,row));
  assert(Math.hypot(row[0],row[1])>distance);
  assert(Math.cos(body[5]-row[5])>.9999);
  assert(!projectedFireFootprint(source,{x:3.4,y:0,z:0},.22,1.2,3.3,.6,0,row));
  assert(!projectedFireFootprint(source,caster,.22,1.2,3.3,0,0,row));
});
