import {caveSpace,forestSpace,caveOrigin,caveSections,caveFloor,caveContains,pointSpace,sameSpace,hollowSpace,hollowOrigin,hollowLength,hollowSections,hollowSection,chartAt,chartContains,chartSection} from "./spaces.js";
import {indexHulls,nearbyHulls,around,setGroundProfiles} from "./spatial.js";
import {definitionForLayout} from "./world-definition.js";
import {solidHull,hullContains,bodyRadius} from "./collision.js";
import {hollowBankEnvelopes,hollowBankProfile} from "../environment/hollow-bank.js";
import {surfaceAt,groundSurface,localGroundProfile,terrainHeight,terrainSlope,steepTerrain,waterAt} from "../environment/terrain.js";
import {resolveItemSurface,pickupReachable,groundSupport} from "./item-surfaces.js";
const layouts=new WeakMap();
// These two seams collect seepage and organic debris, not random loot.
// Position the shelf still on the existing physical slab.
export const caveWetSeams=Object.freeze([98.7,103.3]);
export const caveRestShelf=Object.freeze({x:99.9,z:-2.35,supportId:"cave:shelf"});
export function caveForageContacts(item){
  // Small local alternatives around the same patch, never across a wall
  // or onto the dry shelf. The shared renewal queue checks clearance.
  return [[0,0],[.16,-.14],[-.16,-.16],[.22,.02],[-.20,.04]].map(([dx,dz])=>({x:item.x+dx,z:item.z+dz,supportId:item.supportId}));
}
export function caveGroundReachable(hulls,p){
  return [.32,.47,.63,.78].some(r=>Array.from({length:8},(_,i)=>i*Math.PI/4).some(a=>{
    const x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r;
    const c=chartAt(x,z);return !!c&&chartContains(c,x,z,bodyRadius)&&!hulls.some(h=>!h.overhead&&hullContains(h,x,z,bodyRadius))&&pickupReachable({x,z,y:chartSection(c,x).y},p,hulls);
  }));
}
export function addCaveDiscoveries(layout){
  const d=dungeonLayout(layout);if(!d.mouth)return layout;
  const specs=[
    ["mushroom:0","mushroom",98.35,.95,.32,.4,.055],
    ["mushroom:1","mushroom",98.78,1.30,.24,2.3,.045],
    ["mushroom:2","mushroom",103.3,2.36,.35,1.4,.055],
    ["stone:0","stone",97.8,.45,.29,.8,.16],
    ["stone:1","stone",104.5,2.0,.31,2.1,.16],
    ["relic","relic",caveRestShelf.x,caveRestShelf.z,.34,.15,.008,caveRestShelf.supportId]
  ];
  for(const [name,kind,x,z,scale,yaw,burial,supportId=groundSupport] of specs){
    const q=resolveItemSurface(d.hulls,{x,z,supportId},kind);
    if(!q||q.supportId!==supportId||supportId===groundSupport&&!caveGroundReachable(d.interior,{...q,kind}))throw Error("Invalid authored cave contact: "+name);
    const {normal,...contact}=q;
    layout.items.push({...contact,id:"cave:"+name,kind,scale:[scale,scale,scale],rotation:[0,yaw,0],burial,...(kind==="stone"?{color:"#A8A6A4"}:{})});
  }
  return layout;
}
// Closed authored prism with the same faces for physics and presentation.
// A roof is an explicit overhead hull, and sheer boundaries aren't mantleable.
const prismIndices=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7];
function prism(id,corners,bottom,top,{overhead=false,traversable=false,render=true,face=null,topCorners=corners}={}){
  const points=[...corners.map(([x,z],i)=>({x,z,y:typeof bottom==="number"?bottom:bottom[i]})),...topCorners.map(([x,z],i)=>({x,z,y:typeof top==="number"?top:top[i]}))];
  const x=corners.reduce((a,p)=>a+p[0],0)/4,z=corners.reduce((a,p)=>a+p[1],0)/4;
  const h=solidHull(points,x,z,{id,indices:prismIndices});Object.assign(h,{overhead,traversable,dungeon:true,render,face});return h;
}
const box=(id,x0,x1,z0,z1,y0,y1,options)=>prism(id,[[x0,z0],[x1,z0],[x1,z1],[x0,z1]],y0,y1,options);
// A narrow chamfered three-ring loft avoids building the mouth as masonry.
// Its outer silhouette, collision and light-blocking surfaces share vertices.
function mouthRock(id,corners,bottom,top,{overhead=false}={}){
  const cx=corners.reduce((n,p)=>n+p[0],0)/4,cz=corners.reduce((n,p)=>n+p[1],0)/4,outline=[];
  for(let i=0;i<4;i++){const a=corners[i],b=corners[(i+1)%4];for(const t of [.19,.77])outline.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  const n=outline.length,points=[],faces=[],indices=[],height=Array.isArray(top)?top.reduce((a,b)=>a+b,0)/4:top;
  for(let ring=0;ring<3;ring++)for(let i=0;i<n;i++){
    const [x,z]=outline[i],t=ring/2,scale=[.98,1,.79][ring],y=ring===0?bottom: ring===1?bottom+(height-bottom)*.53:height+.14*Math.sin(i*1.72+.6);
    points.push({x:cx+(x-cx)*scale,z:cz+(z-cz)*scale,y});
  }
  for(let r=0;r<2;r++)for(let i=0;i<n;i++){const j=(i+1)%n,a=r*n+i,b=r*n+j;faces.push([a,b,b+n,a+n]);}
  faces.push(Array.from({length:n},(_,i)=>2*n+i),Array.from({length:n},(_,i)=>i).reverse());
  for(const f of faces)for(let j=1;j<f.length-1;j++)indices.push(f[0],f[j],f[j+1]);
  const h=solidHull(points,cx,cz,{id,indices});Object.assign(h,{overhead,traversable:false,dungeon:true,render:true,faces,stoneMouth:true});return h;
}
function findMouth(layout){
  const candidates=[],site=definitionForLayout(layout).geography.dungeonSites.cave;
  // Anchor against the actual eastern escarpment. Only add an entrance
  // when the mouth, side stones and approach do not consume existing props.
  for(let z=site.minZ;z<=site.maxZ;z+=.5)for(let x=site.minX;x<=site.maxX;x+=.25){
    if(steepTerrain(x,z)||waterAt(x,z)||Math.hypot(...terrainSlope(x,z))>.40)continue;
    const y=terrainHeight(x,z),rise=terrainHeight(x-2,z)-y;
    if(rise<2.6||Math.abs(terrainHeight(x+1.5,z)-y)>.50)continue;
    const points=[[x,z],[x+.7,z],[x+1.3,z],[x+.6,z-1.18],[x+.6,z+1.18],[x+1.75,z]];
    if(points.some(([a,b])=>layout.solidHulls.some(h=>hullContains(h,a,b,.56))))continue;
    if(points.some(([a,b])=>layout.items.some(i=>Math.hypot(i.x-a,i.z-b)<.45)))continue;
    if(points.slice(0,3).some(([a,b])=>steepTerrain(a,b)||Math.abs(terrainHeight(a,b)-y)>.48))continue;
    candidates.push({x,z,y,score:Math.abs(z-site.preferredZ)+Math.abs(rise-3.2)});
  }
  candidates.sort((a,b)=>a.score-b.score);return candidates[0]??null;
}
function passageWalls(prefix,origin,sections){
  const hulls=[];
  for(let i=1;i<sections.length;i++){
    const [u,c,w,y]=sections[i-1],[v,d,r,t]=sections[i],x=origin+u,X=origin+v;
    for(const side of [-1,1]){
      const a=c+side*w,b=d+side*r,k=.75*side;
      const corners=side>0?[[x,a],[X,b],[X,b+k],[x,a+k]]:[[x,a+k],[X,b+k],[X,b],[x,a]];
      const tops=corners.map(([xx,zz])=>[xx,zz+side*.22*(Math.abs(zz-(xx===x?a:b))<.05?1:0)]),
        heights=corners.map(([xx])=>3.27+.40*Math.sin((xx-origin)*.79+side*.45)+(prefix==="cave"?0:xx===x?y:t));
      hulls.push(prism(prefix+":wall:"+i+":"+side,corners,Math.min(y,t)-.3,heights,{face:side,topCorners:tops}));
    }
  }
  return hulls;
}
function buildCave(){
  const hulls=passageWalls("cave",caveOrigin,caveSections);
  hulls.push(box("cave:back",caveOrigin-.6,caveOrigin,-2.0,.95,-.65,3.3));
  hulls.push(box("cave:threshold-back",caveOrigin+14,caveOrigin+14.7,-1.2,1.2,-.25,3.6));
  // Low entrance roof is collidable from below. The chamber roof is
  // intentionally omitted from rendering in the initial isometric cutaway.
  hulls.push(box("cave:entrance-ceiling",caveOrigin+10.5,caveOrigin+14,-1.9,1.9,2.38,3.2,{overhead:true,render:false}));
  hulls.push(prism("cave:shelf",[[98.15,-2.38],[100.7,-2.8],[101.3,-1.62],[98.8,-1.48]],-.55,.45,{traversable:true}));
  return hulls;
}
// One site per world at most. Only topologically useful pairs qualify.
// A coarse surface path is a conservative walking comparison: diagonal
// moves cost one grid step, and sampled intervals must remain clear.
function findHollow(layout,caveMouth){
  const solids=indexHulls(layout.solidHulls),free=(x,z,r=.26)=>!steepTerrain(x,z)&&!waterAt(x,z)&&!nearbyHulls(solids,around(x,z,r)).some(h=>hullContains(h,x,z,r));
  const candidate=(x,z,dir)=>{
    const y=terrainHeight(x,z);
    if(Math.hypot(...terrainSlope(x,z))>.43||Math.max(Math.abs(x),Math.abs(z))>44)return false;
    for(const u of [-.55,0,.55,1.15,1.65])for(const v of [-1.05,0,1.05]){
      const a=x-dir*u,b=z+v;
      if(!free(a,b,.32)||Math.abs(terrainHeight(a,b)-y)>.6||
        layout.items.some(i=>Math.hypot(i.x-a,i.z-b)<.50)||
        layout.bushes.some(i=>Math.hypot(i.x-a,i.z-b)<Math.max(i.width,i.depth)*.40+.3))return false;
    }
    return true;
  };
  const upper=[],lower=[],site=definitionForLayout(layout).geography.dungeonSites.hollow;
  for(const t of layout.trees.filter(t=>t.species==="oak"&&["adult","elder"].includes(t.age)&&t.x<site.treeMaxX&&t.z>site.treeMinZ&&t.z<site.treeMaxZ)){
    for(const dx of [-2.8,-3.4,-4])for(const dz of [-2,-1,0,1,2]){
      const x=t.x+dx,z=t.z+dz;
      if(candidate(x,z,1))upper.push({x,z,y:terrainHeight(x,z),treeX:t.x,treeZ:t.z});
    }
  }
  for(let z=site.lower.minZ;z<=site.lower.maxZ;z+=.5)for(let x=site.lower.minX;x<=site.lower.maxX;x+=.5){
    if(caveMouth&&Math.hypot(caveMouth.x-x,caveMouth.z-z)<6)continue;
    const y=terrainHeight(x,z);
    if(terrainHeight(x-2,z)-y>=2.6&&candidate(x,z,-1))lower.push({x,z,y});
  }
  const pairs=[];
  for(const a of upper)for(const b of lower){
    const d=Math.hypot(a.x-b.x,a.z-b.z),rise=a.y-b.y;
    if(d>8&&d<23&&rise>2.7&&rise<7.8&&Math.abs(a.z-b.z)<17)pairs.push({a,b,score:Math.abs(d-14)+Math.abs(rise-4)+Math.abs(a.z-b.z)*.35});
  }
  pairs.sort((a,b)=>a.score-b.score);
  const grid=new Map(),distances=new Map(),edges=new Map(),key=(x,z)=>x+":"+z;
  const walk=(x,z)=>{
    const k=key(x,z);
    if(!grid.has(k))grid.set(k,Math.abs(x)<=46&&Math.abs(z)<=46&&free(x,z,.27));
    return grid.get(k);
  };
  const accessible=(x,z,X,Z)=>walk(X,Z)&&[.25,.5,.75].every(t=>free(x+(X-x)*t,z+(Z-z)*t,.26));
  const adjacent=(x,z,X,Z)=>{
    const a=key(x,z),b=key(X,Z),k=a<b?a+"/"+b:b+"/"+a;
    if(!edges.has(k))edges.set(k,accessible(x,z,X,Z));
    return edges.get(k);
  };
  const snap=(p,dir)=>{
    const x=p.x-dir*.9,z=p.z;
    return [[0,0],[-1,0],[1,0],[0,-1],[0,1]].map(([dx,dz])=>[Math.round(x)+dx,Math.round(z)+dz]).find(([X,Z])=>accessible(x,z,X,Z));
  };
  function route(a,b){
    const from=snap(a,1),to=snap(b,-1);if(!from||!to)return 0;
    const k=key(...to);
    if(!distances.has(k)){
      const seen=new Map([[k,0]]),q=[to];
      for(let i=0;i<q.length;i++){
        const [x,z]=q[i],d=seen.get(key(x,z));
        for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
          const X=x+dx,Z=z+dz,K=key(X,Z);
          if(seen.has(K)||!walk(X,Z)||!adjacent(x,z,X,Z))continue;
          seen.set(K,d+1);q.push([X,Z]);
        }
      }
      distances.set(k,seen);
    }
    return distances.get(k).get(key(...from))??0;
  }
  for(const {a,b} of pairs.slice(0,80)){
    const surfaceDistance=route(a,b);
    if(surfaceDistance>=28){
      // The original candidate is a safe approach at the foot of the
      // escarpment. Recess the actual threshold as far towards the rock
      // face as the checked foothold allows instead of putting a tube on
      // the flat meadow. Identity and the interior chart stay unchanged.
      const setback=[.75,.50,.25].find(o=>Math.hypot(...terrainSlope(b.x-o,b.z))<.43&&
        Math.abs(terrainHeight(b.x-o,b.z)-b.y)<.42&&
        [-.56,0,.56].every(v=>free(b.x-o,b.z+v,.30))&&
        !layout.items.some(i=>Math.hypot(i.x-b.x+o,i.z-b.z)<.65)&&
        !layout.bushes.some(i=>Math.hypot(i.x-b.x+o,i.z-b.z)<Math.max(i.width,i.depth)*.40+.30))??0;
      const x=b.x-setback;
      return {upper:a,lower:{...b,x,y:terrainHeight(x,b.z)},surfaceDistance};
    }
  }
  return null;
}
function hollowMouthHulls(m,name,dir){
  const {x,z}=m,profile=hollowBankProfile(m,dir),y=profile.ground(x,z),lip=(m.x-profile.front)*dir+.08,roof=Math.max(1.96,profile.ground(profile.front-dir*.23,z)-y+1.86),at=(u,v)=>[x-dir*u,z+v],
    hull=(suffix,u0,u1,v0,v1,bottom,top,options)=>prism("hollow:"+name+":"+suffix,[at(u0,v0),at(u1,v0),at(u1,v1),at(u0,v1)],y+bottom,y+top,options);
  const bank=hollowBankEnvelopes(m,dir).map(e=>{
    const body=solidHull(e.points,e.x,e.z,{id:"hollow:"+name+":bank:"+e.i,indices:e.indices});
    return Object.assign(body,{overhead:false,traversable:false,dungeon:true,render:false});
  });
  return [
    hull("left",-.65,lip,-1.42,-.80,-.55,2.38),
    hull("right",-.65,lip,.80,1.42,-.55,2.38),
    hull("roof",-.65,lip,-1.42,1.42,roof,roof+.27,{overhead:true}),
    hull("back",-.78,-.58,-.82,.82,-.55,2.38,{render:false}),...bank
  ];
}
function buildHollow(site){
  if(!site)return null;
  const start=hollowOrigin,end=start+hollowLength,
    interior=passageWalls("hollow",start,hollowSections);
  for(const [name,x,y] of [["upper",start,hollowSection(start).y],["lower",end,hollowSection(end).y]]){
    const a=x+(name==="upper"?-.65:0),b=x+(name==="upper"?0:.65);
    interior.push(box("hollow:back:"+name,a,b,-1.2,1.2,y-.5,y+3,{render:false}));
    interior.push(box("hollow:ceiling:"+name,x-1.5,x+1.5,-1.4,1.4,y+2.12,y+2.8,{overhead:true,render:false}));
  }
  // A broad slanted root across the shallow gully. Its actual surfaces
  // can carry the player, but the unobstructed dirt path is always open.
  const rings=[[166.55,-.86,.82,.32,.24],[167.35,-.98,.76,.48,.38],[168.65,-1.10,.51,.43,.36],[170.0,-1.20,.20,.36,.32],[171.45,-1.31,-.45,.25,.22]],
    points=[],indices=[],cross=[[-.60,0],[.60,0],[1,-.26],[.68,-1],[-.68,-1],[-1,-.26]];
  for(const [x,z,y,w,h] of rings)for(const [v,t] of cross)points.push({x,z:z+v*w,y:y+t*h});
  for(let i=1;i<rings.length;i++)for(let j=0;j<cross.length;j++){const a=(i-1)*6+j,b=(i-1)*6+(j+1)%6,c=a+6,d=b+6;indices.push(a,d,b,a,c,d);}
  for(let j=1;j<5;j++){indices.push(0,j,j+1);const n=(rings.length-1)*6;indices.push(n,n+j+1,n+j);}
  const bridge=solidHull(points,169,-1.05,{id:"hollow:bridge",indices});Object.assign(bridge,{traversable:true,dungeon:true,render:true});interior.push(bridge);
  const upperPortal={id:"hollow-upper",out:{...site.upper,y:hollowBankProfile(site.upper,1).ground(site.upper.x,site.upper.z),nx:1,nz:0},inside:{x:start+.66,z:0,y:hollowSection(start+.66).y,nx:-1,nz:0}},
    lowerPortal={id:"hollow-lower",out:{...site.lower,y:hollowBankProfile(site.lower,-1).ground(site.lower.x,site.lower.z),nx:-1,nz:0},inside:{x:end-.66,z:0,y:hollowSection(end-.66).y,nx:1,nz:0}};
  return {...site,interior,outdoor:[...hollowMouthHulls(site.upper,"upper",1),...hollowMouthHulls(site.lower,"lower",-1)],portals:[upperPortal,lowerPortal]};
}
export function addHollowDiscoveries(layout){
  const d=dungeonLayout(layout),h=d.hollow;if(!h)return layout;
  for(const item of layout.items)if(item.supportId===groundSupport&&localGroundProfile(d.hulls,item.x,item.z))item.surfaceY=groundSurface(d.hulls,item.x,item.z).y;
  for(const [i,x,z] of [[0,165,2.25],[1,170,-1.9]]){
    const q=resolveItemSurface(h.interior,{x,z,supportId:groundSupport},"mushroom");
    if(!q||q.supportId!==groundSupport||!caveGroundReachable(h.interior,{...q,kind:"mushroom"}))continue;
    const {normal,...contact}=q;layout.items.push({...contact,id:"hollow:mushroom:"+i,kind:"mushroom",scale:[.30,.30,.30],rotation:[0,i*2.2,0],burial:.045});
  }
  return layout;
}
export function dungeonLayout(layout){
  if(layouts.has(layout))return layouts.get(layout);
  const mouth=layout.version>=42&&layout.solidHulls&&layout.items?findMouth(layout):null;const outdoor=[],interior=mouth?buildCave():[];
  if(mouth){
    const {x,z,y}=mouth;
    // An authored rock awning projects in front of the intact cliff. Its
    // black back is beyond the portal, not a visible painted doorway.
    outdoor.push(mouthRock("cave:mouth:left",[[x-.48,z-.84],[x+1.45,z-.88],[x+1.60,z-1.48],[x-.72,z-1.48]],y-.65,[y+3.05,y+2.66,y+2.77,y+3.08]));
    outdoor.push(mouthRock("cave:mouth:right",[[x-.72,z+1.48],[x+1.65,z+1.37],[x+1.38,z+.83],[x-.48,z+.86]],y-.65,[y+3.08,y+2.82,y+2.65,y+3.01]));
    outdoor.push(mouthRock("cave:mouth:lintel",[[x-.73,z-1.47],[x+1.48,z-1.48],[x+1.6,z+1.38],[x-.72,z+1.48]],y+2.55,[y+3.38,y+2.98,y+3.02,y+3.4],{overhead:true}));
    outdoor.push(box("cave:mouth:dark",x-.72,x-.52,z-.87,z+.87,y-.42,y+2.56));
  }
  const portal=mouth?{id:"limestone-entrance",out:{x:mouth.x+.03,z:mouth.z,y:surfaceAt(mouth.x+.03,mouth.z).y},inside:{x:caveOrigin+13.34,z:0,y:caveFloor(caveOrigin+13.34)}}:null;
  const hollow=layout.version>=44&&layout.solidHulls&&layout.items?buildHollow(findHollow(layout,mouth)):null;
  const portals=[...(portal?[portal]:[]),...(hollow?.portals??[])];
  const d={mouth,portal,portals,hollow,outdoor,interior,hulls:[...(layout.solidHulls??layout.rockHulls??[]),...outdoor,...interior,...(hollow?.outdoor??[]),...(hollow?.interior??[])]};if(hollow)setGroundProfiles(d.hulls,[hollowBankProfile(hollow.upper,1),hollowBankProfile(hollow.lower,-1)]);layouts.set(layout,d);return d;
}
// Commit only on an actual grounded crossing, preserving lateral offset.
// A single shared function also runs during network movement prediction.
export function portalCrossing(portal,before,after,motion,hulls){
  if(!portal||motion.traversal||motion.supportId!=="ground"||!sameSpace(before,after))return null;
  if(Array.isArray(portal)){
    for(const link of portal){const hit=portalCrossing(link,before,after,motion,hulls);if(hit)return hit;}
    return null;
  }
  const space=pointSpace(before),entering=space===pointSpace(portal.out);
  if(!entering&&space!==pointSpace(portal.inside))return null;
  const from=entering?portal.out:portal.inside,to=entering?portal.inside:portal.out;
  const nx=from.nx??(entering?-1:1),nz=from.nz??0,
    dx=-(to.nx??(entering?1:-1)),dz=-(to.nz??0),
    a=(before.x-from.x)*nx+(before.z-from.z)*nz,b=(after.x-from.x)*nx+(after.z-from.z)*nz;
  if(b<=0||a>.50||b-a<.0001)return null;
  const t=a<=0?-a/(b-a):0,x0=before.x+(after.x-before.x)*t,z0=before.z+(after.z-before.z)*t,
    offset=(x0-from.x)*nz-(z0-from.z)*nx;
  if(Math.abs(offset)>.53||Math.abs(after.y-from.y)>.42)return null;
  const x=to.x+dx*.57+dz*offset,z=to.z+dz*.57-dx*offset;
  const rotation=Math.atan2(-dx,-dz)-Math.atan2(-nx,-nz);
  return {x,z,y:groundSurface(hulls,x,z).y,spaceId:pointSpace(to),portalId:portal.id,yaw:(motion.yaw??0)+rotation};
}
