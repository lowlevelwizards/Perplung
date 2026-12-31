// The canonical landscape already has a shared height field. Define one
// spring-fed branch and two natural basin reaches before ecology is placed.
// These are broad drainage constraints, not independently scattered ponds.
import { clamp,lerp,smooth } from "../math.js";
import {referenceGeography} from "./world-geography.js";

// x/z guide, water level, half-width, centre depth. All levels fall
// downstream; the widened reaches flatten into quiet, connected pools.
const step=.375;
// Choose a low-cost corridor in each cross-section, then damp the offsets.
// This uses the actual underlying hills and keeps a coherent winding axis,
// while the nominal drainage profile guarantees no uphill water flow.
export function createWatershed(baseHeight,watercourse=referenceGeography.watercourse){
  const {reaches,bounds}=watercourse,minZ=reaches[0][1],maxZ=reaches.at(-1)[1],rows=[];
  function guide(z){
    let i=0;while(i<reaches.length-2&&z>reaches[i+1][1])i++;
    const a=reaches[i],b=reaches[i+1],t=clamp((z-a[1])/(b[1]-a[1]),0,1),u=smooth(t);
    return {x:lerp(a[0],b[0],u),level:lerp(a[2],b[2],t),width:lerp(a[3],b[3],u),depth:lerp(a[4],b[4],u)};
  }
  for(let z=minZ;z<=maxZ+.001;z+=step){
    const g=guide(z);let best=0,cost=Infinity;
    for(let dx=-1.5;dx<=1.5;dx+=.375){
      const h=baseHeight(g.x+dx,z),c=Math.abs(h-g.level-.04)+Math.abs(dx)*.15;
      if(c<cost){cost=c;best=dx;}
    }
    rows.push({...g,z,offset:best});
  }
  // Five-row kernel gives a smooth valley center, not a stair-stepped path.
  for(let i=0;i<rows.length;i++){
    let total=0,sum=0;for(let j=-3;j<=3;j++){const w=4-Math.abs(j);sum+=rows[clamp(i+j,0,rows.length-1)].offset*w;total+=w;}
    rows[i].x+=sum/total;
  }
  // Interpolate profile in O(1), with no search or allocation for dry land.
  function profile(z){
    const n=(z-minZ)/step;if(n<0||n>=rows.length-1)return null;
    const i=Math.floor(n),a=rows[i],b=rows[i+1],t=n-i;
    const x=lerp(a.x,b.x,t),slope=(b.x-a.x)/step,level=lerp(a.level,b.level,t);
    const width=lerp(a.width,b.width,t)*(1+.07*Math.sin(z*1.48)+.035*Math.sin(z*3.32));
    return {x,z,level,width,depth:lerp(a.depth,b.depth,t),
      side:1/Math.hypot(1,slope),dx:slope/Math.hypot(1,slope),dz:1/Math.hypot(1,slope),
      speed:clamp((a.level-b.level)/step*9,.12,1)};
  }
  function form(x,z,base,ford=0){
    const p=profile(z);
    if(!p||p.width<.09||Math.abs(x-p.x)>p.width/p.side+4.7)return {height:base,level:base-.25,dx:0,dz:1,speed:0,bank:0};
    const d=Math.abs(x-p.x)*p.side,w=p.width,near=d-w;
    // Broad, rounded bed. Existing trails become shallow fords, not bridges
    // that hang above the terrain or artificially obstruct ordinary walking.
    const depth=p.depth*(1-.69*ford),inside=near<=0;
    const bed=p.level-depth*(1-(d/Math.max(w,.09))**2);
    const outer=p.level+Math.min(1.15,near*.30);
    const taper=smooth((z-minZ)/1.75)*smooth((maxZ-z)/2.0);
    const influence=(inside?1:1-smooth(near/3.8))*taper;
    const height=lerp(base,inside?bed:outer,influence);
    // Prevent water leaking outside the authored drainage corridor where
    // surrounding terrain is independently lower than the channel.
    const level=inside?p.level:Math.min(p.level,height-Math.min(.25,near*.36));
    return {height,level,dx:p.dx,dz:p.dz,speed:p.speed,bank:inside?1:1-smooth(near/.95)};
  }
  function clear(x,z,radius=0){
    if(z+radius<minZ||z-radius>maxZ||x+radius<bounds.minX||x-radius>bounds.maxX)return true;
    // A conservative swept footprint, allowing plants against (not in) banks.
    const n=Math.max(1,Math.ceil(radius*2/.6));
    for(let i=0;i<=n;i++){const q=z-radius+2*radius*i/n,p=profile(q);
      if(p&&p.width>.09&&Math.abs(x-p.x)*p.side<p.width+radius+.10)return false;}
    return true;
  }
  return {profile,form,clear,rows};
}
