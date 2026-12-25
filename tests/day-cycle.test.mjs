import test from "node:test";
import assert from "node:assert/strict";
import { daySettings,worldHour,formatHour } from "../src/game/day-clock.js";
import { sampleDay } from "../src/environment/day-palette.js";
import { skyPixels } from "../src/environment/sky.js";
import { createWorld,restoreWorld,persistentCheckpoint,tickRate } from "../src/game/world.js";

test("24 hour cycle derives from authoritative tick and wraps with no second timer",()=>{
  const full=daySettings.durationSeconds*tickRate;
  assert.equal(worldHour(0),9);assert.equal(worldHour(full),9);
  assert.equal(worldHour(full/4),15);assert.equal(worldHour(full*5/8),0);
  assert.equal(formatHour(23.999),"23:59");assert.equal(formatHour(24),"00:00");
  const world=createWorld(0);world.tick=full*3+1294;
  assert.equal(worldHour(restoreWorld(persistentCheckpoint(world)).tick),worldHour(world.tick));
  assert.equal(daySettings.tickRate,tickRate);
});
test("palette is continuous at midnight and key handoff never flashes",()=>{
  const before=sampleDay(23.99999),after=sampleDay(.00001);
  for(const key of ["fillStrength","keyStrength","stars","fogStart","fogEnd","contactStrength"])assert(Math.abs(before[key]-after[key])<.001,key);
  for(const name of ["horizon","zenith","fill","bounce","key"])for(let i=0;i<3;i++)assert(Math.abs(before[name][i]-after[name][i])<.001,name);
  for(const hour of [6,18]){assert(sampleDay(hour-.001).keyStrength<.00001);assert(sampleDay(hour+.001).keyStrength<.00001);}
  const midday=sampleDay(12),night=sampleDay(0);
  assert(midday.fillStrength>night.fillStrength);assert.equal(midday.stars,0);assert.equal(night.stars,1);
  assert(midday.sun[1]>0&&night.moon[1]>0);assert(Math.abs(Math.hypot(...midday.sun)-1)<1e-8);
  assert.equal(sampleDay(9).fillStrength,.76);assert.equal(sampleDay(9).keyStrength,.60);
  const frame=sampleDay(9),h=frame.horizon;sampleDay(13,frame);assert.equal(frame.horizon,h);
});
test("one deterministic sky atlas contains independent sparse stars and clouds",()=>{
  const a=skyPixels(17),b=skyPixels(17),c=skyPixels(18);assert.deepEqual(a,b);assert.notDeepEqual(a,c);
  let stars=0,clouds=0;for(let i=0;i<a.length;i+=4){if(a[i])stars++;if(a[i+1])clouds++;}
  assert(stars>100&&stars<3000);assert(clouds>1000&&clouds<30000);
});
