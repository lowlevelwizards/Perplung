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
export const halfWidth=.86;
export function mouthRise(v){
  const t=Math.abs(v)/halfWidth;
  return t>=1?0:1.80*Math.sqrt(1-t**4)*(1+.025*Math.sin(v*4.1));
}
const profiles=new WeakMap();
export function hollowBankProfile(m,dir){
  const cached=profiles.get(m);if(cached?.dir===dir)return cached.profile;
  const cliff=!Number.isFinite(m.treeX),front=snap(m.x-dir*.55),approach=snap(m.x-dir*3.30),
    rear=dir>0?ceilSnap(Math.max(m.x+2.9,m.treeX+.35)):floorSnap(m.x-3.0),
    z0=floorSnap(Math.min(m.z-2.7,cliff?m.z-2.7:m.treeZ-.5)),
    z1=ceilSnap(Math.max(m.z+2.7,cliff?m.z+2.7:m.treeZ+.5)),
    bounds={minX:Math.min(approach,rear),maxX:Math.max(approach,rear),minZ:z0,maxZ:z1};
  const zs=unique([...range(z0,z1,terrainStep/2),m.z-halfWidth,m.z+halfWidth,...[-.97,-.82,-.64,-.36,0,.36,.64,.82,.97].map(t=>m.z+halfWidth*t),m.z-halfWidth-.25,m.z+halfWidth+.25]),
    xs=range(front,rear,terrainStep/2),approachXs=range(approach,front,terrainStep/2);
  // The approach is a real sunken, gently sloping path. Its height is
  // sampled by the same ground/foot/item contact contract as the mesh.
  function floor(x,z){
    const u=(x-m.x)*dir,v=z-m.z,base=terrainHeight(x,z),
      forward=smooth((x-approach)*dir/Math.max(.1,(m.x-approach)*dir)),
      side=1-smooth((Math.abs(v)-.67)/.94),
      tail=1-smooth((u-.62)/Math.max(.2,Math.abs(rear-m.x)-.62)),
      edge=smooth(Math.min(z-z0,z1-z)/.52);
    return base-1.10*forward*side*tail*edge;
  }
  function crown(x,z){
    const dist=(x-front)*dir,v=z-m.z,base=terrainHeight(x,z),g=floor(x,z),
      // A broad earthen shoulder encloses the bore. Its height follows
      // the original hillside behind the lip rather than shrinking to a
      // detached tube and then growing again at the cliff.
      center=floor(front,m.z)+2.13,
      join=cliff?smooth((dist-1.30)/1.55):smooth((dist-.48)/2.12),
      shoulder=1-smooth((Math.abs(v)-.66)/(cliff?1.62:1.37)),
      bankHeight=lerp(center,terrainHeight(x,m.z),join),
      fade=smooth(Math.min(z-z0,z1-z)/.60)*smooth(Math.abs(rear-x)/.65),
      mass=Math.max(0,bankHeight-base)*shoulder*fade,
      cover=1-smooth((dist-1.20)/.85),
      arch=(mouthRise(v)+.32*(1-smooth((Math.abs(v)-halfWidth)/.55)))*cover,
      earth=Math.max(0,base-g)*smooth(dist/1.15);
    // The face and roof use the very same ridge; a broad transition
    // into untouched terrain leaves no narrow freestanding border.
    return Math.max(g+Math.max(arch,earth),base+mass);

  }
  const rows=xs.map(x=>zs.map(z=>[[x,crown(x,z),z],white])),
    apronRows=approachXs.map(x=>zs.map(z=>[[x,floor(x,z),z],white])),
    groundRows=xs.map(x=>zs.map(z=>[[x,floor(x,z),z],white]));
  function sample(grid,aX,bX,x,z){
    const f=clamp((x-aX)/(bX-aX),0,1)*(grid.length-1),i=Math.min(grid.length-2,Math.floor(f)),u=f-i;
    let j=0;while(j<zs.length-2&&zs[j+1]<z)j++;
    const v=clamp((z-zs[j])/(zs[j+1]-zs[j]),0,1),a=grid[i][j][0][1],b=grid[i+1][j][0][1],c=grid[i][j+1][0][1],d=grid[i+1][j+1][0][1];
    return u>=v?a+(b-a)*u+(d-b)*v:a+(d-c)*u+(c-a)*v;
  }
  function at(x,z,roof){
    if(x<bounds.minX||x>bounds.maxX||z<z0||z>z1)return terrainHeight(x,z);
    return (x-front)*dir<0?sample(apronRows,approach,front,x,z):sample(roof?rows:groundRows,front,rear,x,z);
  }
  const profile={bounds,front,approach,rear,cliff,zs,xs,rows,apronRows,groundRows,approachXs,
    contact:(x,z)=>at(x,z,true),ground:(x,z)=>at(x,z,false)};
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
