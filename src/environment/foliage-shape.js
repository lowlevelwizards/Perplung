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
  const envelope=crown?(bush.foliage==="oak"?[.82,1.03,1.10,1.04,.88]:bush.foliage==="elder"?[.83,.98,1.07,1.01,.90]:[.76,.95,1.07,1.02,.88]):[.70,1.01,1.13,1.03,.84];
  for(let layer=0;layer<layers;layer++){
    const t=layer/(layers-1);
    const k=t*4,i=Math.min(3,Math.floor(k)),scale=envelope[i]+(envelope[i+1]-envelope[i])*(k-i);
    const a=yaw+layer*(crown?.78:1.27)+(random()-.5)*(crown?.26:.60),c=Math.cos(a),s=Math.sin(a);
    const cx=x+(random()-.5)*width*(crown?.07:.14),cz=z+(random()-.5)*depth*(crown?.07:.14);
    const rise=crown?bush.y+height*(t-.39)*.60:groundY+height*(.18+t*.72);
    const tiltX=(random()-.5)*height*(crown?.075:.10),tiltZ=(random()-.5)*height*(crown?.075:.10);
    rows.push({layer,t,c,s,cx,cz,rise,tiltX,tiltZ,rx:width*scale*.5,rz:depth*scale*.5,crown,elder:bush.foliage==="elder",height});
  }
  return rows;
}
export function foliagePoint(row,u,v,withNormal=false){
  const {layer,t,c,s,cx,cz,rise,tiltX,tiltZ,rx,rz,crown,elder,height}=row;
  const a=u*2-1,b=v*2-1,dx=a*rx,dz=b*rz,r=Math.hypot(a,b),edge=Math.min(1,r);
  // Crown cards are shallow overlapping domes with broad flat-ish tops,
  // not coarse pyramids. The bush/fruit geometry stays unchanged.
  const depth=height*(crown?(elder?.21+.07*t:.27+.09*t):layer===0?.36:.35+.15*t),power=crown?3.1:2.2+1.65*t,droop=depth*edge**power;
  const y=rise-droop+(u*2-1)*tiltX+(v*2-1)*tiltZ,wx=cx+dx*c+dz*s,wz=cz-dx*s+dz*c;
  const point={x:wx,z:wz,y:crown?y:y+terrainHeight(wx,wz)-terrainBase,localY:y,edge};
  if(withNormal){
    // Continue the curved normal at the visible rim instead of resetting
    // to vertical there. Low-detail cards sample mostly these vertices,
    // so the same smooth profile must work at every detail level.
    const f=depth*power*Math.min(1,r)**(power-2)/Math.max(1,r),nx=-(tiltX-f*a)/rx*.6,nz=-(tiltZ-f*b)/rz*.6;
    const len=Math.hypot(nx,1,nz);
    point.normal=[(nx*c+nz*s)/len,1/len,(-nx*s+nz*c)/len];
  }
  return point;
}
// Exact interpolation of the near-LOD card's two triangles.
export function foliageSurface(row,u,v,segments=4){
  const col=Math.min(segments-1,Math.floor(u*segments)),r=Math.min(segments-1,Math.floor(v*segments));
  const a=foliagePoint(row,col/segments,r/segments),b=foliagePoint(row,(col+1)/segments,r/segments),
    c=foliagePoint(row,col/segments,(r+1)/segments),d=foliagePoint(row,(col+1)/segments,(r+1)/segments);
  const x=u*segments-col,z=v*segments-r;
  return Object.fromEntries(["x","y","z"].map(k=>[k,x>=z?a[k]+(b[k]-a[k])*x+(d[k]-b[k])*z:a[k]+(c[k]-a[k])*z+(d[k]-c[k])*x]));
}
