import {terrainHeight,terrainStep} from "./terrain.js";
import {clamp,lerp,smooth} from "../math.js";
// Local terrain patches are plain, deterministic surface samples. The
// renderer and collision envelopes agree without depending on Babylon.
const snap=v=>Math.round(v/terrainStep)*terrainStep;
const floorSnap=v=>Math.floor(v/terrainStep)*terrainStep;
const ceilSnap=v=>Math.ceil(v/terrainStep)*terrainStep;
const unique=values=>[...new Set(values.map(v=>Math.round(v*1e6)/1e6))].sort((a,b)=>a-b);
const range=(a,b,step)=>Array.from({length:Math.round(Math.abs(b-a)/step)+1},(_,i)=>lerp(a,b,i/Math.max(1,Math.round(Math.abs(b-a)/step))));
const white=[1,1,1,1];
export const halfWidth=.94;
export function mouthRise(v){
  const t=Math.abs(v)/halfWidth;
  return t>=1?0:1.83*Math.sqrt(1-t**5)*(1+.035*Math.sin(v*4.1));
}
const profiles=new WeakMap();
export function hollowBankProfile(m,dir){
  const cached=profiles.get(m);if(cached?.dir===dir)return cached.profile;
  const cliff=!Number.isFinite(m.treeX),front=snap(m.x-dir*1.03),approach=snap(m.x-dir*2.40),
    rear=dir>0?ceilSnap(Math.max(m.x+4.5,m.treeX+.8)):floorSnap(m.x-3.75),
    z0=floorSnap(Math.min(m.z-3.35,cliff?m.z-3.35:m.treeZ-1.05)),
    z1=ceilSnap(Math.max(m.z+3.35,cliff?m.z+3.35:m.treeZ+1.05)),
    bounds={minX:Math.min(approach,rear),maxX:Math.max(approach,rear),minZ:z0,maxZ:z1};
  const zs=unique([...range(z0,z1,terrainStep/2),m.z-halfWidth,m.z+halfWidth,...[-.96,-.81,-.62,-.35,0,.35,.62,.81,.96].map(t=>m.z+halfWidth*t),m.z-halfWidth-.28,m.z+halfWidth+.28]),
    xs=range(front,rear,terrainStep/2),length=Math.abs(rear-front);
  function crown(x,z){
    const t=clamp((x-front)*dir/length,0,1),side=z-m.z,
      shift=(cliff?.10:-.12)+(cliff?0:clamp(m.treeZ-m.z,-1.9,1.9)*smooth(t)*.78),
      span=cliff?1.77+.96*Math.sin(t*Math.PI):2.22+.96*Math.sin(t*Math.PI),
      lateral=Math.max(0,1-(Math.abs(side-shift)/span)**1.7)**1.22,
      axial=1-smooth((t-.075)/.925),base=terrainHeight(x,z),
      crest=(cliff?2.19:2.24)+.10*Math.cos(side*2.2+t*5),
      // The minimum cover follows the entire recessed bore through
      // its capped end. Dark liner triangles may never poke through the
      // grassy roof if the natural hillside drops away to one side.
      lip=(Math.max(0,terrainHeight(front,m.z+side)-m.y)+mouthRise(side)+.30)*
        (1-smooth(((x-m.x)*dir-.78)/.68)),
      height=m.y+Math.max(crest*lateral*axial,Math.abs(side)<halfWidth?lip:0);
    // Never raise the rear or perimeter. Keep the canopy tucked against
    // the actual cliff, and taper the upper bank back to the oak's base.
    const edge=smooth(Math.min(z-z0,z1-z)/.65),influence=smooth(lateral/.25)*smooth(axial/.25);
    return lerp(base,Math.max(base,height),edge*influence);
  }
  const rows=xs.map(x=>zs.map(z=>[[x,crown(x,z),z],white])),
    approachXs=range(approach,front,terrainStep/2),
    apronRows=approachXs.map((x,i)=>zs.map((z,j)=>{
      const base=terrainHeight(x,z),frontLift=rows[0][j][0][1]-terrainHeight(front,z),
        side=smooth((Math.abs(z-m.z)-halfWidth)/.28),fade=smooth(i/(approachXs.length-1));
      return [[x,base+frontLift*side*fade,z],white];
    }));
  function contact(x,z){
    if(x<bounds.minX||x>bounds.maxX||z<z0||z>z1)return terrainHeight(x,z);
    const apron=(x-front)*dir<0,grid=apron?apronRows:rows,aX=apron?approach:front,bX=apron?front:rear;
    const f=clamp((x-aX)/(bX-aX),0,1)*(grid.length-1),i=Math.min(grid.length-2,Math.floor(f)),u=f-i;
    let j=0;while(j<zs.length-2&&zs[j+1]<z)j++;
    const v=clamp((z-zs[j])/(zs[j+1]-zs[j]),0,1),a=grid[i][j][0][1],b=grid[i+1][j][0][1],c=grid[i][j+1][0][1],d=grid[i+1][j+1][0][1];
    return u>=v?a+(b-a)*u+(d-b)*v:a+(d-c)*u+(c-a)*v;
  }
  const profile={bounds,front,approach,rear,cliff,zs,xs,rows,apronRows,approachXs,contact};
  profiles.set(m,{dir,profile});return profile;
}

// Only areas substantially above the original ground become additional
// solid rooted-bank contacts. Leave the doorway and its approach open.
// The three bounded convex envelopes prevent walking inside the new bank;
// the existing roof/side/back hulls still own the playable bore itself.
export function hollowBankEnvelopes(m,dir,profile=hollowBankProfile(m,dir)){
  const regions=Array.from({length:3},()=>({samples:[],top:[]}));
  for(const grid of [profile.rows,profile.apronRows]){
    const map=grid.map(row=>row.map(([p])=>{
      const [x,y,z]=p,base=terrainHeight(x,z),u=(x-m.x)*dir,v=z-m.z;
      if(y-base<.40)return null;
      const region=u>=.88?0:v<=-1.02?1:v>=1.02?2:-1;
      if(region<0)return null;
      const index=regions[region].samples.length;regions[region].samples.push({x,y,z,base});
      return {region,index};
    }));
    for(let i=1;i<map.length;i++)for(let j=1;j<map[i].length;j++){
      const a=map[i-1][j-1],b=map[i][j-1],c=map[i][j],d=map[i-1][j];
      for(const tri of [[a,b,c],[a,c,d]])if(tri.every(v=>v&&v.region===tri[0]?.region))
        regions[tri[0].region].top.push(tri.map(v=>v.index));
    }
  }
  return regions.flatMap(({samples,top},i)=>{
    if(samples.length<3||Math.max(...samples.map(p=>p.x))-Math.min(...samples.map(p=>p.x))<.16||
      Math.max(...samples.map(p=>p.z))-Math.min(...samples.map(p=>p.z))<.16)return [];
    const x=samples.reduce((n,p)=>n+p.x,0)/samples.length,z=samples.reduce((n,p)=>n+p.z,0)/samples.length,
      points=samples.flatMap(p=>[{x:p.x,y:p.base-.05,z:p.z},{x:p.x,y:p.y,z:p.z}]),indices=[],edges=new Map();
    // Retain actual top triangles for shared rope and object surface
    // queries. Seal the perimeter, with the same nontraversable policy
    // as the existing mouth walls.
    for(const tri of top){
      const [a,b,c]=tri;indices.push(a*2+1,b*2+1,c*2+1,a*2,c*2,b*2);
      for(const [p,q] of [[a,b],[b,c],[c,a]]){
        const key=Math.min(p,q)+":"+Math.max(p,q);
        if(edges.has(key))edges.delete(key);else edges.set(key,[p,q]);
      }
    }
    for(const [p,q] of edges.values())indices.push(p*2,q*2,q*2+1,p*2,q*2+1,p*2+1);
    return [{i,x,z,points,indices}];
  });
}
