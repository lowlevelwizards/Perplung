import { randomStream } from "./generation.js";
import { terrainHeight,groundY as terrainBase } from "./terrain.js";

export const berryFoliage={leaf:"#5AAE8A",leafColors:["#378E75","#4DA582","#67BA96","#91D4A8","#57A890"]};

export const shrubFoliage={leaf:"#91B85B",leafColors:["#719D47","#8EBD55","#A0C765","#BDD77C","#84AC4E"]};
// Large, cool brambles remain recognizable even when the crop is empty.
export const isBlackberryBush=bush=>bush.width>=1.60;

// The same deterministic layered geometry serves tree crowns, bushes and
// attached fruit. Fruit anchors are sampled from the cards, not estimated
// from an unrelated invisible sphere.
export function foliageLayers(bush,groundY=terrainBase){
  const crown=bush.y!=null,random=randomStream(bush.seed),{x,z,width,depth,height,layers,yaw}=bush,rows=[];
  for(let layer=0;layer<layers;layer++){
    const t=layer/(layers-1),envelope=crown?(bush.foliage==="oak"?[.66,1.04,1.12,1.03,.83]:bush.foliage==="elder"?[.69,.98,1.12,1.04,.88]:[.54,.91,1.08,.98,.70]):[.70,1.01,1.13,1.03,.84];
    const k=t*4,i=Math.min(3,Math.floor(k)),scale=envelope[i]+(envelope[i+1]-envelope[i])*(k-i);
    const a=yaw+layer*1.27+(random()-.5)*.60,c=Math.cos(a),s=Math.sin(a);
    const cx=x+(random()-.5)*width*.14,cz=z+(random()-.5)*depth*.14;
    const rise=crown?bush.y+height*(t-.39)*.78:groundY+height*(.18+t*.72);
    const tiltX=(random()-.5)*height*(crown?.30:.10),tiltZ=(random()-.5)*height*(crown?.30:.10);
    rows.push({layer,t,c,s,cx,cz,rise,tiltX,tiltZ,rx:width*scale*.5,rz:depth*scale*.5,crown,elder:bush.foliage==="elder",height});
  }
  return rows;
}
export function foliagePoint(row,u,v){
  const {layer,t,c,s,cx,cz,rise,tiltX,tiltZ,rx,rz,crown,elder,height}=row;
  const dx=(u*2-1)*rx,dz=(v*2-1)*rz,edge=Math.min(1,Math.hypot(u*2-1,v*2-1));
  const droop=height*(crown?(elder?.24+.07*t:.36+.10*t):layer===0?.36:.35+.15*t)*edge**(2.2+1.65*t);
  const y=rise-droop+(u*2-1)*tiltX+(v*2-1)*tiltZ,wx=cx+dx*c+dz*s,wz=cz-dx*s+dz*c;
  return {x:wx,z:wz,y:crown?y:y+terrainHeight(wx,wz)-terrainBase,localY:y,edge};
}
// Exact interpolation of the near-LOD card's two triangles.
export function foliageSurface(row,u,v,segments=4){
  const col=Math.min(segments-1,Math.floor(u*segments)),r=Math.min(segments-1,Math.floor(v*segments));
  const a=foliagePoint(row,col/segments,r/segments),b=foliagePoint(row,(col+1)/segments,r/segments),
    c=foliagePoint(row,col/segments,(r+1)/segments),d=foliagePoint(row,(col+1)/segments,(r+1)/segments);
  const x=u*segments-col,z=v*segments-r;
  return Object.fromEntries(["x","y","z"].map(k=>[k,x>=z?a[k]+(b[k]-a[k])*x+(d[k]-b[k])*z:a[k]+(c[k]-a[k])*z+(d[k]-c[k])*x]));
}
