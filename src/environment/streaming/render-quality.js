// Presentation-only quality policy. World generation, physics, item
// visibility within interaction range and network state never read this.
export const qualityProfiles=Object.freeze({
  high:Object.freeze({scale:1.25,distance:1.15,pixels:.8,scanSeconds:.10,buildCount:2,buildMs:3,warmCount:12}),
  balanced:Object.freeze({scale:1,distance:1,pixels:1,scanSeconds:.10,buildCount:2,buildMs:3,warmCount:12}),
  economy:Object.freeze({scale:.8,distance:.78,pixels:1.25,scanSeconds:.14,buildCount:2,buildMs:2,warmCount:6})
});
export const defaultQuality="balanced";
const valid=name=>Object.hasOwn(qualityProfiles,name);
export function qualityProfile(name){return qualityProfiles[valid(name)?name:defaultQuality];}
export function renderScale(profile,pixelRatio=1){return Math.min(profile.scale,Math.max(1,pixelRatio));}
export function createQuality(engine,storage,ratio=()=>globalThis.devicePixelRatio??1,preferred=defaultQuality){
  let name=valid(preferred)?preferred:defaultQuality;
  try{storage??=globalThis.localStorage;const saved=storage?.getItem("perplung.graphics");if(valid(saved))name=saved;}catch{}
  function apply(){engine.setHardwareScalingLevel(1/renderScale(qualityProfile(name),ratio()));}
  apply();
  return {name:()=>name,profile:()=>qualityProfile(name),set(next){
    if(!valid(next)||next===name)return false;
    name=next;apply();try{storage?.setItem("perplung.graphics",name);}catch{}return true;
  }};
}
