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
