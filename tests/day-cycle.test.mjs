import test from "node:test";
import assert from "node:assert/strict";
import { daySettings,worldHour,formatHour } from "../src/game/day-clock.js";
import { sampleDay,dayLooks } from "../src/environment/day-palette.js";
import { dapplePixels } from "../src/environment/woodland-shadow.js";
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

test("ten distinct authored looks color sky, ambient, direct light and effects continuously",()=>{
  assert.deepEqual(dayLooks.map(l=>l.name),["Midnight","Dawn","Sunrise","Morning","Noon","Afternoon","Sunset","Twilight","Dusk","Night"]);
  const names=["horizon","middle","zenith","fill","bounce","key","contact","cloudTop","cloudBottom","sunGlow"];
  const frames=dayLooks.map(l=>sampleDay(l.hour));
  for(let i=0;i<frames.length;i++){
    const a=frames[i],b=frames[(i+1)%frames.length];
    assert.equal(a.look,dayLooks[i].name);
    for(const name of ["horizon","middle","zenith","fill","bounce","key"])assert(a[name].some((v,j)=>Math.abs(v-b[name][j])>.012),name+" "+a.look);
    const left=sampleDay(a.hour-.0001),right=sampleDay(a.hour+.0001);
    for(const name of names)assert(left[name].every((v,j)=>Math.abs(v-right[name][j])<.001),name+" "+a.look);
  }
  const dawn=frames[1],sunrise=frames[2],noon=frames[4],sunset=frames[6],twilight=frames[7];
  assert(dawn.zenith[2]>dawn.zenith[0]&&sunrise.key[0]>sunrise.key[2]);
  assert(noon.zenith[2]>noon.zenith[0]&&sunset.key[0]>sunset.key[2]);
  assert(twilight.horizon[0]>twilight.horizon[1]&&twilight.zenith[2]>twilight.zenith[0]);
  assert(noon.effectBrightness>twilight.effectBrightness&&twilight.effectBrightness>frames[0].effectBrightness);
});

test("night and midnight darken the whole atmospheric palette and pull in the distance fog",()=>{
  const noon=sampleDay(12),dusk=sampleDay(19.85),night=sampleDay(21.5),midnight=sampleDay(0);
  for(const frame of [night,midnight]){
    assert(frame.fillStrength+frame.keyStrength<.42);
    assert(frame.fogStart<15&&frame.fogEnd<45);
    assert(frame.zenith.every(v=>v<.20));
    assert(frame.bounce[2]>frame.bounce[0]&&frame.fill[2]>frame.fill[0]);
    assert(frame.effectBrightness<dusk.effectBrightness);
  }
  assert(midnight.fogEnd<night.fogEnd&&night.fogEnd<noon.fogEnd);
});

test("dapple tile has sparse bounded openings, a soft edge and repeatable seed",()=>{
  for(const seed of [0,1,42]){
    const bytes=dapplePixels(seed),again=dapplePixels(seed);
    assert.deepEqual(bytes,again);assert.equal(bytes.length,128*128*4);
    let openings=0,edges=0;
    for(let i=0;i<bytes.length;i+=4){
      const v=bytes[i];assert.equal(bytes[i+1],v);assert.equal(bytes[i+2],v);assert.equal(bytes[i+3],255);
      if(v>71)openings++;if(v>0&&v<255)edges++;
    }
    assert(openings/16384>.10&&openings/16384<.27);
    assert(edges>500,"smooth mask edges");
  }
  assert.notDeepEqual(dapplePixels(0),dapplePixels(1));
});
test("daylight is warmer than the blue-green ambient, but the moon palette stays cool",()=>{
  for(const hour of [9,12,15]){
    const f=sampleDay(hour);assert(f.key[0]>f.key[1]&&f.key[1]>f.key[2]);
    assert(f.fill[2]>f.fill[0]&&f.fill[1]>f.fill[0]);
    assert(f.key[0]-f.key[2]>.16);
  }
  const night=sampleDay(0);assert(night.key[2]>night.key[0]&&night.daylight===0);
});

test("canopy shadow shader always binds its active sampler, even at midnight",async()=>{
  const {createWoodlandShadow}=await import("../src/environment/woodland-shadow.js");
  const original=globalThis.BABYLON;
  const observable=()=>({callback:null,add(fn){this.callback=fn;}});
  class V{
    constructor(x=0,y=0,z=0){this.set(x,y,z);}
    set(x,y,z){Object.assign(this,{x,y,z});return this;}
    normalize(){const n=Math.hypot(this.x,this.y,this.z);return this.scaleInPlace(1/n);}
    scaleInPlace(n){return this.set(this.x*n,this.y*n,this.z*n);}
    static CrossToRef(a,b,c){c.set(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
  }
  class Shadow{
    constructor(){this.onBeforeShadowMapRenderMeshObservable=observable();this.onBeforeShadowMapRenderObservable=observable();this.depthScale=1;}
  }
  globalThis.BABYLON={Vector3:V,ShadowGenerator:Shadow,Effect:{ShadersStore:{shadowMapVertexShader:"#define CUSTOM_VERTEX_DEFINITIONS",shadowMapPixelShader:"#define CUSTOM_FRAGMENT_DEFINITIONS"}},
    Texture:{},RawTexture:{CreateRGBATexture:()=>({dispose(){}})}};
  try{
    const frame=sampleDay(0),{shadow}=createWoodlandShadow(512,{}, {getEngine:()=>({})},0,frame,null),values=new Map();
    const effect={setFloat:(k,v)=>values.set(k,v),setFloat2:(k,...v)=>values.set(k,v),setFloat3:(k,...v)=>values.set(k,v),setVector3:(k,v)=>values.set(k,[v.x,v.y,v.z]),setTexture:(k,v)=>values.set(k,v)};
    shadow.onBeforeShadowMapRenderMeshObservable.callback({material:{name:"leaf cards"}});
    shadow.onBeforeShadowMapRenderObservable.callback(effect);
    assert.equal(values.get("woodlandDapple"),0);assert(values.has("woodlandDappleSampler"));
    assert(values.get("dappleRight").every(Number.isFinite));assert(values.get("dappleUp").every(Number.isFinite));
    sampleDay(12,frame);values.clear();shadow.onBeforeShadowMapRenderObservable.callback(effect);
    assert(values.get("woodlandDapple")>.6);assert(values.has("woodlandDappleSampler"));
  }finally{globalThis.BABYLON=original;}
});
