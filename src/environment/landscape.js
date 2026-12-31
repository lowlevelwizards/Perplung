import { smooth,lerp } from "../math.js";
import { randomStream } from "./generation.js";
import {referenceGeography} from "./world-geography.js";

// Integer-coordinate streams remain independent of generation order.
// The reference terrain uses authored hill seeds; world seeds vary ecology.
// Terrain recipes can supply other hill seeds without changing these streams.
export function coordinateSeed(seed,x,z,salt=0){
  let h=(seed^Math.imul(x,0x45d9f3b)^Math.imul(z,0x27d4eb2d)^salt)>>>0;
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
  return (h^(h>>>16))>>>0;
}
export const chunkRandom=(seed,x,z,salt)=>randomStream(coordinateSeed(seed,x,z,salt));
export function landscapeNoise(seed,x,z,scale){
  const gx=x/scale,gz=z/scale,i=Math.floor(gx),j=Math.floor(gz),u=smooth(gx-i),v=smooth(gz-j);
  const at=(a,b)=>coordinateSeed(seed,a,b)/4294967295;
  return lerp(lerp(at(i,j),at(i+1,j),u),lerp(at(i,j+1),at(i+1,j+1),u),v);
}
export function woodlandDensity(seed,x,z){
  return .72*landscapeNoise(seed^0x71af,x,z,23)+.28*landscapeNoise(seed^0x5f13,x,z,9);
}
export function outerHill(x,z,extent,hills=referenceGeography.hills){
  const broad=(landscapeNoise(hills.broadSeed,x,z,19)-.5)*2.7;
  const smaller=(landscapeNoise(hills.detailSeed,x,z,8.5)-.5)*.85;
  return (broad+smaller)*smooth((Math.hypot(x,z)-24)/6)*smooth((extent-Math.max(Math.abs(x),Math.abs(z)))/5);
}
