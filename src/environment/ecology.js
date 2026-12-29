import { sampleAnnulus,footprintIndex,randomStream } from "./generation.js";
import { coordinateSeed,landscapeNoise } from "./landscape.js";
import { rockColliders } from "../game/collision.js";
import { pickupReachable } from "../game/item-surfaces.js";
import { indexHulls,someNearbyHull,around,createSpatialIndex } from "../game/spatial.js";
import { surfaceAt,clearOfSteepTerrain } from "./terrain.js";

// A bush's rotated, layered crown (including offset leaves) fits this
// conservative envelope. Rocks use their exact authored projected hull.
export const bushRadius=b=>Math.max(b.width,b.depth)*.72;
// Gaps are measured from the actual projected silhouette, after reserving
// the small object's footprint. These are shared by camp and outer chunks.
export const habitatRules=Object.freeze({
  grass:{
    // [occupancy, base tufts, additional tufts per metre of hull radius].
    skirts:{tree:[.89,5,4.4],rock:[.91,5,6],wood:[.93,5,5],bush:[.68,2,2.5],ruin:[1,3,3.3]},
    gap:[.015,.12],skirtShadowChance:.41,edgeShadowChance:.32,
    edgePatchSpacing:3.0,patchCell:6,meadowShadowChance:.21,
    // Small, medium and large patches: [weight, minimum count, maximum count, radius range].
    quietCell:4.3,quietSpacing:2.5,patches:[[.34,4,8,.52,.90],[.44,10,18,.95,1.65],[.22,24,40,1.7,2.9]]
  },
  mushroom:{weights:[["rock",27],["wood",43],["tree",30]],gap:[.015,.13]},
  stick:{weights:[["bush",28],["wood",38],["tree",30],["dirt",3],["meadow",1]],gap:[.02,.18]},
  stone:{weights:[["rock",68],["dirt",20],["edge",10],["meadow",2]],gap:[.015,.14]},
  pebble:{weights:[["rock",65],["dirt",22],["edge",11],["meadow",2]],gap:[.005,.12]},
  rock:{gap:[.40,.55],separation:.38},
  bush:{weights:[["tree",76],["rock",19],["meadow",5]],gap:[.08,.55]},
  log:{gap:[.12,.38]}
});
// Patch cells only choose irregular colony centres, never one tuft per cell.
// Their world-coordinate stream is independent of which chunk owns a member.
export function* meadowPatchCandidates(bounds,worldSeed){
  const rule=habitatRules.grass,cell=rule.patchCell,pad=5;
  for(let gx=Math.floor((bounds.minX-pad)/cell);gx<Math.ceil((bounds.maxX+pad)/cell);gx++)
    for(let gz=Math.floor((bounds.minZ-pad)/cell);gz<Math.ceil((bounds.maxZ+pad)/cell);gz++){
      const r=randomStream(coordinateSeed(worldSeed,gx,gz,0x6a19)),x=(gx+.15+r()*.7)*cell,z=(gz+.15+r()*.7)*cell;
      // A broad continuous field leaves quieter meadows and lush swathes.
      if(r()>.43+.48*landscapeNoise(worldSeed^0x871,x,z,17))continue;
      let roll=r(),profile=rule.patches.at(-1);
      for(const p of rule.patches){roll-=p[0];if(roll<=0){profile=p;break;}}
      const n=Math.floor(profile[1]+r()*(profile[2]-profile[1]+1)),radius=profile[3]+r()*(profile[4]-profile[3]),
        aspect=.60+r()*.65,turn=r()*Math.PI*2,c=Math.cos(turn),s=Math.sin(turn),phase=r()*Math.PI*2,points=[];
      for(let attempt=0;attempt<n*8&&points.length<n;attempt++){
        const a=r()*Math.PI*2,t=Math.sqrt(r()),edge=1+.16*Math.cos(a*3+phase)+.11*Math.sin(a*5-phase),
          dx=Math.cos(a)*radius*t*edge,dz=Math.sin(a)*radius*t*edge*aspect,px=x+dx*c-dz*s,pz=z+dx*s+dz*c;
        if(points.some(p=>(p.x-px)**2+(p.z-pz)**2<.21**2))continue;
        const height=.19+.16*(1-t)+r()*.11,shadow=r()<rule.meadowShadowChance;
        points.push({x:px,z:pz});
        if(px>=bounds.minX&&px<bounds.maxX&&pz>=bounds.minZ&&pz<bounds.maxZ)
          yield {x:px,z:pz,height,shadow};
      }
    }
}
// Very quiet open stretches receive little colonies, not single evenly
// spaced tufts. The caller checks actual already-planted grass first.
export function* quietMeadowCenters(bounds,worldSeed){
  const cell=habitatRules.grass.quietCell;
  for(let gx=Math.floor(bounds.minX/cell);gx<Math.ceil(bounds.maxX/cell);gx++)
    for(let gz=Math.floor(bounds.minZ/cell);gz<Math.ceil(bounds.maxZ/cell);gz++){
      const r=randomStream(coordinateSeed(worldSeed,gx,gz,0x368a)),x=(gx+.25+r()*.5)*cell,z=(gz+.25+r()*.5)*cell;
      if(x>=bounds.minX&&x<bounds.maxX&&z>=bounds.minZ&&z<bounds.maxZ)
        yield {x,z,count:2+Math.floor(r()*3),phase:r()*Math.PI*2};
    }
}
export function weightedHabitat(random,options){
  let roll=random()*options.reduce((sum,[,weight])=>sum+weight,0);
  for(const [kind,weight] of options){roll-=weight;if(roll<=0)return kind;}
  return options.at(-1)[0];
}
export function anchorPoint(a,angle,radius,gap){
  const dx=Math.cos(angle),dz=Math.sin(angle);
  let edge=a.radius+radius;
  if(a.edges){
    edge=Infinity;
    for(const e of a.edges){
      const d=e.nx*dx+e.nz*dz;
      if(d>1e-8)edge=Math.min(edge,(e.offset+radius-e.nx*a.x-e.nz*a.z)/d);
    }
  }
  return [a.x+dx*(edge+gap),a.z+dz*(edge+gap)];
}
export const resourceAnchorId=a=>a?.id??(a?"bush:"+a.x+":"+a.z:null);
export function ecologyAnchors(rocks,bushes,rock=rockColliders(rocks),wood=[],tree=[],ruin=[]){
  const bush=bushes.map(b=>({id:b.id,x:b.x,z:b.z,radius:bushRadius(b)}));
  const groups={rock,bush,wood,tree,ruin},solid=indexHulls([...rock,...wood,...tree,...ruin]),rockColor=new Map(rock.map((h,i)=>[h,rocks[i]?.color]));
  // Offset convex halfplanes intersect at mitered vertices. Their exact
  // unit-expansion bound is conservative even for sharp corners; a raw
  // radius-inflated AABB would sometimes incorrectly accept placements.
  let expansion=1;
  for(const h of solid)for(let i=0;i<h.edges.length;i++){
    const a=h.edges[i],b=h.edges[(i+1)%h.edges.length],det=a.nx*b.nz-a.nz*b.nx;
    if(Math.abs(det)<1e-10){expansion=Infinity;continue;}
    expansion=Math.max(expansion,Math.abs((b.nz-a.nz)/det),Math.abs((a.nx-b.nx)/det));
  }
  const shrubGrid=createSpatialIndex(3);
  for(const b of bush)shrubGrid.set(b,b,around(b.x,b.z,b.radius));
  const clear=(x,z,radius=0)=>{
    const inside=r=>!r.edges.some(e=>x*e.nx+z*e.nz>e.offset+radius);
    return !(Number.isFinite(expansion)?someNearbyHull(solid,around(x,z,radius*expansion+1e-7),inside):solid.some(inside))
      &&!shrubGrid.some(around(x,z,radius+1e-7),b=>(x-b.x)**2+(z-b.z)**2<=(b.radius+radius)**2);
  };
  function near(random,kind,radius,gap,usage,allowed){
    const group=allowed?groups[kind].filter(allowed):groups[kind];let a=group[Math.floor(random()*group.length)];if(!a)return null;
    if(usage)for(let i=0;i<2;i++){const candidate=group[Math.floor(random()*group.length)];if((usage.get(candidate)??0)<(usage.get(a)??0))a=candidate;}
    const angle=random()*Math.PI*2,p=anchorPoint(a,angle,radius,gap[0]+random()*(gap[1]-gap[0]));
    return {point:p,anchor:a,angle,color:rockColor.get(a)};
  }
  return {rock,bush,wood,tree,ruin,solid,clear,near};
}

// Habitat preferences are weights, not hard quotas. Choose once, try a
// bounded number of safe locations, then fall back to another valid habitat.
export function habitatSampler(random,anchors,terrain,occupied=[]){
  const {kindAt,edgeAt,edgeRadius,domain}=terrain,footprints=footprintIndex(occupied);
  function attempt(kind,radius,max,gap,usage,allowed){
    if(kind==="rock"||kind==="bush"||kind==="wood"||kind==="tree")return anchors.near(random,kind,radius,gap,usage,allowed);
    if(domain){
      if(kind==="edge")return domain.trail(random,true);
      if(kind==="dirt"&&random()<.85)return domain.trail(random,false)??domain.point(random);
      return domain.point(random);
    }
    if(kind==="edge"){
      if(terrain.sampleEdge&&random()<.60){const trail=terrain.sampleEdge(random,max);if(trail)return trail;}
      const a=random()*Math.PI*2,r=edgeAt(a)+radius*.35+.04+random()*.19;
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
    return clearOfSteepTerrain(x,z,radius)&&anchors.clear(x,z,radius)&&footprints.near(x,z,radius).every(([px,pz,r])=>(x-px)**2+(z-pz)**2>(r+radius)**2);
  }
  function sample(options,radius,max=12,gap=[.07,.72],reserve=true,usage=null,allowed=null){
    const first=weightedHabitat(random,options),order=[first,...options.map(([kind])=>kind).filter(k=>k!==first)];
    for(const kind of order)for(let attemptIndex=0;attemptIndex<32;attemptIndex++){
      const p=attempt(kind,radius,max,gap,usage,allowed);if(!p)break;
      const [x,z]=p.point??p,surface=kindAt(x,z);
      if((domain?!domain.contains(x,z,radius):Math.hypot(x,z)>max)||!free(x,z,radius))continue;
      if(kind==="dirt"?surface!=="dirt":surface!=="grass")continue;
      if(kind==="meadow"&&!anchors.clear(x,z,radius+.55))continue;
      if(reserve)footprints.reserve([x,z,radius]);
      return {x,z,habitat:kind,anchor:p.anchor,angle:p.angle,color:p.color};
    }
    return null;
  }
  return {sample,free,reserve:(x,z,r)=>footprints.reserve([x,z,r])};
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
  // Match action-time reach, including slopes and intervening solid
  // trunks. Dense canopy must not make previously reachable fungi fail.
  const item={...point,kind:"mushroom",supportId:hull.id,surfaceY:point.surfaceY??point.y};
  return anchors.clear(x,z,bodyRadius+.01)&&pickupReachable({x,z,y:surfaceAt(x,z).y},item,anchors.solid)?{x,z,reach}:null;
}
