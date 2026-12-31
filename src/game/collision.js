import { nearbyHulls,hullById,around,sweptBounds,withoutHull } from "./spatial.js";
import { rockWorldVertices,rockGeometry } from "../environment/rock-geometry.js";
import { surfaceAt,groundSurface,groundNormal } from "../environment/terrain.js";
import { createCrownSampler } from "../environment/surface-query.js";

// The motor uses the same authored solid envelopes as the renderer. Project
// the rotated loft once, then expand its convex edges by the actor radius.
// No scene meshes, raycasts or physics bodies enter authoritative state.
export const bodyRadius=.25,bodyClearance=1.72;
// Only explicitly elevated architecture can be walked beneath. Natural
// cliffs, trees and ordinary masonry retain their existing solid sweep.
export const clearUnder=(h,y,clearance=bodyClearance)=>!!h.overhead&&Number.isFinite(y)&&y+clearance<h.minY-.012;
export function ceilingLimit(colliders,old,end){
  let ceiling=end.y;
  if(end.y<=old.y)return ceiling;
  for(const h of nearbyHulls(colliders,sweptBounds(old,end,bodyRadius))){
    if(!h.overhead||!hullContains(h,end.x,end.z,bodyRadius)||!clearUnder(h,old.y))continue;
    ceiling=Math.min(ceiling,h.minY-bodyClearance-.015);
  }
  return ceiling;
}
function hull(points){
  points.sort((a,b)=>a.x-b.x||a.z-b.z);
  const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  const chain=rows=>{const out=[];for(const p of rows){
    while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=1e-8)out.pop();out.push(p);
  }out.pop();return out;};
  return [...chain(points),...chain(points.slice().reverse())];
}
export function solidHull(points,x,z,surface=null){
  let radius=-Infinity,minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const p of points){
    radius=Math.max(radius,Math.hypot(p.x-x,p.z-z));minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);
    minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z);
    if(surface){minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
  }
  const polygon=hull(points.slice()),edges=polygon.map((p,i)=>{
    const q=polygon[(i+1)%polygon.length],dx=q.x-p.x,dz=q.z-p.z,l=Math.hypot(dx,dz);
    const nx=dz/l,nz=-dx/l;return {nx,nz,offset:p.x*nx+p.z*nz};
  });
  return {edges,x,z,radius,...(surface?{id:surface.id,minY,maxY,surface:{points,indices:surface.indices}}:{}),minX,maxX,minZ,maxZ};
}
export function rockColliders(rocks){
  return rocks.map((rock,i)=>{
    const h=solidHull(rockWorldVertices(rock,surfaceAt(rock.x,rock.z).y),rock.x,rock.z,{id:rock.id??"rock-"+i,indices:(rockGeometry[rock.shape]??rockGeometry.round).indices});
    if(rock.shape==="stepping")h.kind="stepping";
    return h;
  });
}
function hit(colliders,start,end,radius,accept){
  const dx=end.x-start.x,dz=end.z-start.z;
  let best=null;
  // Expanded convex halfplanes produce mitered corners that can extend
  // farther than the body radius past the raw mesh bounds. Keep the cheap
  // broadphase conservative so the actual narrow-phase sweep owns contact.
  const margin=radius*2.5;
  for(const c of nearbyHulls(colliders,sweptBounds(start,end,margin))){
    if(accept&&!accept(c)||c.overhead&&clearUnder(c,start.y??surfaceAt(start.x,start.z).y))continue;
    if(Math.max(start.x,end.x)<c.minX-margin||Math.min(start.x,end.x)>c.maxX+margin||
       Math.max(start.z,end.z)<c.minZ-margin||Math.min(start.z,end.z)>c.maxZ+margin)continue;
    let entry=0,exit=1,normal=null,inside=true,nearest=null,deepest=-Infinity;
    for(const e of c.edges){
      const a=start.x*e.nx+start.z*e.nz-e.offset-radius,b=dx*e.nx+dz*e.nz;
      if(a>0)inside=false;
      if(a>deepest){deepest=a;nearest=e;}
      if(Math.abs(b)<1e-10){if(a>0){entry=2;break;}continue;}
      const t=-a/b;
      if(b<0){if(t>=entry){entry=t;normal=e;}}
      else exit=Math.min(exit,t);
      if(entry>exit)break;
    }
    // A legacy checkpoint or externally placed actor inside a rock may
    // move out along its nearest face, never further in.
    if(inside){if(dx*nearest.nx+dz*nearest.nz>=0)continue;entry=0;normal=nearest;exit=1;}
    if(normal&&entry<=exit&&entry<=1&&exit>=0&&(!best||entry<best.t))best={t:entry,nx:normal.nx,nz:normal.nz,hull:c};
  }
  return best;
}
export const sweepContact=(colliders,start,end,radius=bodyRadius,accept)=>hit(colliders??[],start,end,radius,accept);
export function nearRock(colliders,start,end,margin=bodyRadius+.12){
  return nearbyHulls(colliders,sweptBounds(start,end,margin)).length>0;
}
export function resolveMove(colliders,start,end,radius=bodyRadius,slide=true,accept){
  if(!colliders?.length)return end;
  const contact=hit(colliders,start,end,radius,accept);
  if(!contact)return end;
  const dx=end.x-start.x,dz=end.z-start.z,t=Math.max(0,contact.t-.001/(Math.hypot(dx,dz)||1));
  const point={x:start.x+dx*t,y:0,z:start.z+dz*t};
  if(!slide)return point;
  const inward=(dx*contact.nx+dz*contact.nz)*(1-t);
  const target={x:point.x+dx*(1-t)-contact.nx*inward,y:0,z:point.z+dz*(1-t)-contact.nz*inward};
  // The straight chord to the sliding endpoint must also clear other rocks.
  return resolveMove(colliders,start,target,radius,false,accept);
}

// The same authored, posed surfaces support walking, jumps and later ledges.
// A cached triangle sampler is only built for props actually queried.
const crowns=new WeakMap();
function crownAt(h,x,z,minSlope=.68){
  if(!h?.surface||x<h.minX||x>h.maxX||z<h.minZ||z>h.maxZ)return null;
  let sample=crowns.get(h);if(!sample){sample=createCrownSampler(h.surface);crowns.set(h,sample);}
  return sample(x,z,minSlope);
}
export function hullContains(h,x,z,margin=0){
  return h.edges.every(e=>x*e.nx+z*e.nz<e.offset+margin);
}
// Climbing can use a real sloping foothold without declaring it a
// walkable crown. It shares the exact same cached exterior triangles.
export function climbContact(h,x,z,minSlope=.44){
  const p=crownAt(h,x,z,minSlope);
  return p&&!(h.dungeon&&h.traversable===false)?{id:h.id,y:p.y,normal:p.normal,slope:p.slope}:null;
}
export function supportOn(colliders,id,x,z,stable=false){
  if(id==="ground"||!id)return {id:"ground",y:groundSurface(colliders,x,z).y,normal:groundNormal(colliders,x,z)};
  const h=hullById(colliders,id),p=h?.traversable===false?null:crownAt(h,x,z,.60);
  if(!p||p.slope<.60)return null;
  if(stable){
    for(const [dx,dz] of [[.085,0],[-.085,0],[0,.085],[0,-.085]]){
      const q=crownAt(h,x+dx,z+dz,.60);
      if(!q||Math.abs(q.y-p.y)>.14)return null;
    }
  }
  return {id,y:p.y,normal:p.normal};
}
// Highest real standable support below a height. Ground and elevated
// contacts share the same result and are independent of the renderer.
export function supportBelow(colliders,x,z,maxY=Infinity,stable=true,minSlope=null){
  let best=supportOn(colliders,"ground",x,z);
  if(best.y>maxY)best=null;
  for(const h of nearbyHulls(colliders,around(x,z))){
    if(!h.id||h.minY>maxY||!hullContains(h,x,z))continue;
    const p=!stable&&minSlope!==null?climbContact(h,x,z,minSlope):supportOn(colliders,h.id,x,z,stable);
    if(p&&p.y<=maxY&&(!best||p.y>best.y))best=p;
  }
  return best;
}
export function walkingObstacles(colliders,supportId){
  return supportId&&supportId!=="ground"?withoutHull(colliders,supportId):colliders;
}
// Conservative vertical sweep: a jump can clear a prop only after its
// soles are above the actual highest point. Otherwise it slides against
// the existing full-body hull, just like an ordinary stride.
export function resolveAirMove(colliders,start,end,ignoreId=null,blockedIds=[]){
  const bottom=Math.min(start.y,end.y);
  const p=resolveMove(colliders,start,end,bodyRadius,true,h=>h.id!==ignoreId&&(!h.surface||bottom<h.maxY+.014||blockedIds.includes(h.id)));
  return {x:p.x,y:end.y,z:p.z};
}
// If a narrow crown cannot support a landing, steer the body out of its
// expanded envelope rather than leaving the actor inside solid geometry.
export function clearLanding(colliders,point,supportId){
  let x=point.x,z=point.z;
  for(const h of colliders??[]){
    if(h.id===supportId||clearUnder(h,point.y)||point.y>h.maxY+.015||!hullContains(h,x,z,bodyRadius))continue;
    let nearest=null,depth=Infinity;
    for(const e of h.edges){const d=e.offset+bodyRadius-x*e.nx-z*e.nz;if(d<depth){depth=d;nearest=e;}}
    if(nearest){x+=nearest.nx*(depth+.002);z+=nearest.nz*(depth+.002);}
  }
  return {x,z};
}

// Before crossing a low obstacle, reserve a stable touchdown or prove
// there is enough flight time to clear its far side. Use the same actual
// crown query as landing; impossible jumps meet the hull instead of
// requiring a corrective teleport at the end of the arc.
export function canCrossInFlight(h,colliders,position,vx,vz,vy,gravity){
  const timeTo=y=>(vy+Math.sqrt(Math.max(0,vy*vy+2*gravity*(position.y-y))))/gravity;
  const predicted=y=>{const t=timeTo(y);return {x:position.x+vx*t,z:position.z+vz*t};};
  let p=predicted(h.maxY);
  const freeOther=q=>(colliders??[]).every(o=>o===h||!hullContains(o,q.x,q.z,bodyRadius+.02)||o.maxY<h.minY||clearUnder(o,h.maxY));
  if(!hullContains(h,p.x,p.z,bodyRadius+.02))return freeOther(p);
  let support=supportOn(colliders,h.id,p.x,p.z,true);
  if(!support)return false;
  p=predicted(support.y);support=supportOn(colliders,h.id,p.x,p.z,true);
  return !!support&&freeOther(p);
}
