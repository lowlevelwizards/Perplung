import { sampleAnnulus,footprintIndex } from "./generation.js";
import { rockColliders } from "../game/collision.js";

// A bush's rotated, layered crown (including offset leaves) fits this
// conservative envelope. Rocks use their exact authored projected hull.
export const bushRadius=b=>Math.max(b.width,b.depth)*.72;
export function ecologyAnchors(rocks,bushes,rock=rockColliders(rocks),wood=[],tree=[]){
  const bush=bushes.map(b=>({x:b.x,z:b.z,radius:bushRadius(b)}));
  const groups={rock,bush,wood,tree},solid=[...rock,...wood,...tree];
  const clear=(x,z,radius=0)=>solid.every(r=>r.edges.some(e=>x*e.nx+z*e.nz>e.offset+radius))&&
    bush.every(b=>(x-b.x)**2+(z-b.z)**2>(b.radius+radius)**2);
  function near(random,kind,radius,gap){
    const group=groups[kind],a=group[Math.floor(random()*group.length)];if(!a)return null;
    const angle=random()*Math.PI*2,dx=Math.cos(angle),dz=Math.sin(angle);
    let edge=a.radius;
    if(a.edges){
      // Distance to the rock envelope in this radial direction, including
      // requested prop clearance. This follows irregular silhouettes.
      edge=Infinity;
      for(const e of a.edges){
        const d=e.nx*dx+e.nz*dz;
        if(d>1e-8)edge=Math.min(edge,(e.offset+radius-e.nx*a.x-e.nz*a.z)/d);
      }
    }else edge+=radius;
    const distance=edge+gap[0]+random()*(gap[1]-gap[0]);
    return [a.x+dx*distance,a.z+dz*distance];
  }
  return {rock,bush,wood,tree,clear,near};
}

// Habitat preferences are weights, not hard quotas. Choose once, try a
// bounded number of safe locations, then fall back to another valid habitat.
export function habitatSampler(random,anchors,terrain,occupied=[]){
  const {kindAt,edgeAt,edgeRadius,domain}=terrain,footprints=footprintIndex(occupied);
  function choose(options){
    let roll=random()*options.reduce((sum,[,weight])=>sum+weight,0);
    for(const [kind,weight] of options){roll-=weight;if(roll<=0)return kind;}
    return options.at(-1)[0];
  }
  function attempt(kind,radius,max,gap){
    if(kind==="rock"||kind==="bush"||kind==="wood"||kind==="tree")return anchors.near(random,kind,radius,gap);
    if(domain){
      if(kind==="edge")return domain.trail(random,true);
      if(kind==="dirt"&&random()<.85)return domain.trail(random,false)??domain.point(random);
      return domain.point(random);
    }
    if(kind==="edge"){
      const a=random()*Math.PI*2,r=edgeAt(a)+radius*.35+.09+random()*.36;
      return [Math.cos(a)*r,Math.sin(a)*r];
    }
    if(kind==="dirt"){
      if(max>edgeRadius&&terrain.sampleTrail&&random()<.55){
        const trail=terrain.sampleTrail(random,max);if(trail)return trail;
      }
      return sampleAnnulus(random,1.45,edgeRadius);
    }
    return sampleAnnulus(random,edgeRadius+.2,max);
  }
  function free(x,z,radius){
    return anchors.clear(x,z,radius)&&footprints.near(x,z,radius).every(([px,pz,r])=>(x-px)**2+(z-pz)**2>(r+radius)**2);
  }
  function sample(options,radius,max=12,gap=[.07,.72],reserve=true){
    const first=choose(options),order=[first,...options.map(([kind])=>kind).filter(k=>k!==first)];
    for(const kind of order)for(let attemptIndex=0;attemptIndex<32;attemptIndex++){
      const p=attempt(kind,radius,max,gap);if(!p)break;
      const [x,z]=p,surface=kindAt(x,z);
      if((domain?!domain.contains(x,z,radius):Math.hypot(x,z)>max)||!free(x,z,radius))continue;
      if(kind==="dirt"?surface!=="dirt":surface!=="grass")continue;
      if(kind==="meadow"&&!anchors.clear(x,z,radius+.55))continue;
      if(reserve)footprints.reserve([x,z,radius]);
      return {x,z,habitat:kind};
    }
    return null;
  }
  return {sample,free};
}

export { createCrownSampler } from "./surface-query.js";

// A top anchor is useful only if the character has a free, reachable
// stance outside the prop's projected collision hull.
export function reachableCrown(point,hull,anchors,bodyRadius,maxDepth=.31){
  let face=null,depth=Infinity;
  for(const e of hull.edges){
    const d=e.offset-point.x*e.nx-point.z*e.nz;
    if(d<depth){depth=d;face=e;}
  }
  if(!face||depth<.08||depth>maxDepth)return null;
  const reach=depth+bodyRadius+.035;
  const x=point.x+face.nx*reach,z=point.z+face.nz*reach;
  return anchors.clear(x,z,bodyRadius+.01)?{x,z,reach}:null;
}
