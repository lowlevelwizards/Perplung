import {caveSpace,forestSpace,caveOrigin,caveSections,caveFloor,caveContains,pointSpace,sameSpace} from "./spaces.js";
import {solidHull,hullContains,bodyRadius} from "./collision.js";
import {surfaceAt,terrainHeight,terrainSlope,steepTerrain,waterAt} from "../environment/terrain.js";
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
    return caveContains(x,z,bodyRadius)&&!hulls.some(h=>!h.overhead&&hullContains(h,x,z,bodyRadius))&&pickupReachable({x,z,y:caveFloor(x)},p,hulls);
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
  const candidates=[];
  // Anchor against the actual eastern escarpment. Only add an entrance
  // when the mouth, side stones and approach do not consume existing props.
  for(let z=-24;z<=24;z+=.5)for(let x=-24;x<=-18;x+=.25){
    if(steepTerrain(x,z)||waterAt(x,z)||Math.hypot(...terrainSlope(x,z))>.40)continue;
    const y=terrainHeight(x,z),rise=terrainHeight(x-2,z)-y;
    if(rise<2.6||Math.abs(terrainHeight(x+1.5,z)-y)>.50)continue;
    const points=[[x,z],[x+.7,z],[x+1.3,z],[x+.6,z-1.18],[x+.6,z+1.18],[x+1.75,z]];
    if(points.some(([a,b])=>layout.solidHulls.some(h=>hullContains(h,a,b,.56))))continue;
    if(points.some(([a,b])=>layout.items.some(i=>Math.hypot(i.x-a,i.z-b)<.45)))continue;
    if(points.slice(0,3).some(([a,b])=>steepTerrain(a,b)||Math.abs(terrainHeight(a,b)-y)>.48))continue;
    candidates.push({x,z,y,score:Math.abs(z-9)+Math.abs(rise-3.2)});
  }
  candidates.sort((a,b)=>a.score-b.score);return candidates[0]??null;
}
function buildCave(){
  const hulls=[];
  for(let i=1;i<caveSections.length;i++){
    const [u,c,w,y]=caveSections[i-1],[v,d,r,t]=caveSections[i],x=caveOrigin+u,X=caveOrigin+v;
    for(const side of [-1,1]){
      const a=c+side*w,b=d+side*r,k=.75*side;
      const corners=side>0?[[x,a],[X,b],[X,b+k],[x,a+k]]:[[x,a+k],[X,b+k],[X,b],[x,a]];
      const tops=corners.map(([xx,zz])=>[xx,zz+side*.22*(Math.abs(zz-(xx===x?a:b))<.05?1:0)]),
        heights=corners.map(([xx])=>3.27+.40*Math.sin((xx-caveOrigin)*.79+side*.45));
      hulls.push(prism("cave:wall:"+i+":"+side,corners,Math.min(y,t)-.3,heights,{face:side,topCorners:tops}));
    }
  }
  hulls.push(box("cave:back",caveOrigin-.6,caveOrigin,-2.0,.95,-.65,3.3));
  hulls.push(box("cave:threshold-back",caveOrigin+14,caveOrigin+14.7,-1.2,1.2,-.25,3.6));
  // Low entrance roof is collidable from below. The chamber roof is
  // intentionally omitted from rendering in the initial isometric cutaway.
  hulls.push(box("cave:entrance-ceiling",caveOrigin+10.5,caveOrigin+14,-1.9,1.9,2.38,3.2,{overhead:true,render:false}));
  hulls.push(prism("cave:shelf",[[98.15,-2.38],[100.7,-2.8],[101.3,-1.62],[98.8,-1.48]],-.55,.45,{traversable:true}));
  return hulls;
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
  const d={mouth,portal,outdoor,interior,hulls:[...(layout.solidHulls??layout.rockHulls??[]),...outdoor,...interior]};layouts.set(layout,d);return d;
}
// Commit only on an actual grounded crossing, preserving lateral offset.
// A single shared function also runs during network movement prediction.
export function portalCrossing(portal,before,after,motion){
  if(!portal||motion.traversal||motion.supportId!=="ground"||!sameSpace(before,after))return null;
  const entering=pointSpace(before)===forestSpace,from=entering?portal.out:portal.inside,to=entering?portal.inside:portal.out;
  const sign=entering?-1:1;
  const a=(before.x-from.x)*sign,b=(after.x-from.x)*sign;
  // The short throat is also eligible on a landed approach just beyond the
  // plane (e.g. after a jump or finishing a transfer). Never warp sideways.
  if(b<=0||a>.50||b-a<.0001)return null;
  const t=a<=0?(from.x-before.x)/(after.x-before.x):0,z=before.z+(after.z-before.z)*t,offset=z-from.z;
  if(Math.abs(offset)>.53||Math.abs(after.y-from.y)>.42)return null;
  const x=to.x+sign*.57,zz=to.z+offset;
  return {x,z:zz,y:surfaceAt(x,zz).y,spaceId:entering?caveSpace:forestSpace,portalId:portal.id};
}
