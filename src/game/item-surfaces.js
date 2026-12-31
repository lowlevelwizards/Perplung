import {validGroundPoint,sameSpace} from "./spaces.js";
import {featherKinds} from "./catalog.js";
import { nearbyHulls,hullById,around,sweptBounds } from "./spatial.js";
// One support contract for collectible generation, drop previews and authority.
// The renderer can decorate a contact, but never choose a different landing.
import { surfaceAt,groundSurface,groundNormal,waterAt,clearOfSteepTerrain } from "../environment/terrain.js";
import { climbContact,hullContains,clearUnder } from "./collision.js";
import { pickupReach,throwReach,throwArc,isBasket,basketUse,basketContact } from "./actions.js";

export const groundSupport="ground",waterSupport="water";
const rules={...Object.fromEntries(featherKinds.map(kind=>[kind,{slope:.64,radius:.12}])),basket:{slope:.83,radius:.48},openBasket:{slope:.83,radius:.48},cloth:{slope:.65,radius:.05},thread:{slope:.65,radius:.08},rope:{slope:.65,radius:.10},torch:{slope:.65,radius:.07},burntTorch:{slope:.65,radius:.07},berry:{slope:.64,radius:.035},stick:{slope:.62,radius:.06},forkedStick:{slope:.62,radius:.08},leafCache:{slope:.72,radius:.12},relicCache:{slope:.72,radius:.12},relic:{slope:.64,radius:.06},branch:{slope:.68,radius:.10},rod:{slope:.68,radius:.09},minnow:{slope:.64,radius:.05},perch:{slope:.64,radius:.07},trout:{slope:.64,radius:.08},carp:{slope:.64,radius:.12},stone:{slope:.64,radius:.055},mushroom:{slope:.64,radius:.04},pot:{slope:.92,radius:.22}};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const itemSupport=item=>item.supportId??groundSupport;
export const itemSurfaceY=item=>itemSupport(item)===groundSupport?(item.surfaceY??surfaceAt(item.x,item.z).y):
  itemSupport(item)===waterSupport?(waterAt(item.x,item.z)?.y??item.surfaceY):item.surfaceY;
const contact=(x,z,supportId,y,normal)=>({x,z,supportId,surfaceY:y,normal});

export function seededItemSurface(colliders,p){
  if(p.surfaceY!=null){
    let best=null,error=.08;
    for(const h of nearbyHulls(colliders,around(p.x,p.z))){const q=climbContact(h,p.x,p.z,.10);if(q&&Math.abs(q.y-p.surfaceY)<error){best=q;error=Math.abs(q.y-p.surfaceY);}}
    if(best)return {supportId:best.id,surfaceY:p.surfaceY};
  }
  return {supportId:groundSupport,surfaceY:groundSurface(colliders,p.x,p.z).y};
}
export function itemSurfaceNormal(colliders,p){
  if(itemSupport(p)===groundSupport)return groundNormal(colliders,p.x,p.z);
  if(itemSupport(p)===waterSupport)return [0,1,0];
  return climbContact(hullById(colliders,p.supportId),p.x,p.z,.01)?.normal??[0,1,0];
}
function exactSurface(colliders,p,kind,id){
  const r=rules[kind]??rules.stone;
  if(id===groundSupport||id===waterSupport){
    const water=waterAt(p.x,p.z);
    if(water){
      // Water is an item landing surface, never a walking surface. An
      // overhead bridge is allowed only when its actual underside clears.
      if(nearbyHulls(colliders,around(p.x,p.z,r.radius*2)).some(h=>h.minY<=water.y+.08&&h.maxY>=water.y-.09&&hullContains(h,p.x,p.z,r.radius*.6)))return null;
      return contact(p.x,p.z,waterSupport,water.y,[0,1,0]);
    }
    if(id===waterSupport||nearbyHulls(colliders,around(p.x,p.z,r.radius*2)).some(h=>!(h.overhead&&clearUnder(h,groundSurface(colliders,p.x,p.z).y,.40))&&hullContains(h,p.x,p.z,r.radius*.6)))return null;
    const n=groundNormal(colliders,p.x,p.z);if(n[1]<r.slope||!clearOfSteepTerrain(p.x,p.z,r.radius))return null;
    return contact(p.x,p.z,id,groundSurface(colliders,p.x,p.z).y,n);
  }
  const h=hullById(colliders,id),q=h&&climbContact(h,p.x,p.z,r.slope);
  if(!q||q.y<groundSurface(colliders,p.x,p.z).y+.015)return null;
  // Both small items and pots require actual surrounding material; pots
  // need a much broader, flatter base. Never "support" a hole or an edge.
  for(const [dx,dz] of [[r.radius,0],[-r.radius,0],[0,r.radius],[0,-r.radius]]){
    const v=climbContact(h,p.x+dx,p.z+dz,r.slope-.06);
    if(!v||Math.abs(v.y-q.y)>(kind==="pot"?.075:.10))return null;
  }
  return contact(p.x,p.z,id,q.y,q.normal);
}
export function resolveItemSurface(colliders,p,kind,snap=false){
  if(!validGroundPoint(p))return null;
  let id=p.supportId;
  if(id==null){
    // Legacy callers that supplied only XZ get the visible upper surface.
    let top=null;
    for(const h of nearbyHulls(colliders,around(p.x,p.z))){const q=climbContact(h,p.x,p.z,.01);if(q&&(!top||q.y>top.y))top=q;}
    id=top?.id??groundSupport;
  }
  const attempt=q=>{
    if(!validGroundPoint(q))return null;
    const found=exactSurface(colliders,q,kind,id);
    const match=!Number.isFinite(p.surfaceY)||Math.abs((found?.surfaceY??Infinity)-p.surfaceY)<=.32||
      (id===groundSupport&&found?.supportId===waterSupport&&Math.abs(groundSurface(colliders,q.x,q.z).y-p.surfaceY)<=.32);
    return found&&match?found:null;
  };
  const exact=attempt(p);if(exact||!snap)return exact;
  for(const r of [.065,.13,.23])for(let i=0;i<8;i++){
    const a=i*Math.PI/4,q=attempt({x:p.x+Math.cos(a)*r,z:p.z+Math.sin(a)*r});
    if(q)return q;
  }
  return null;
}

// Ray from the touch point to the visible water rather than the bed.
// Bounded refinement is only used on explicit pointer picks, never per frame.
export function rayWaterSurface(o,d,max){
  if(!Number.isFinite(max)||d.y>=-.001)return null;
  const first=Math.max(0,max-1.15/-d.y),count=Math.min(64,Math.max(8,Math.ceil((max-first)/.14)));
  const sample=t=>{const x=o.x+d.x*t,z=o.z+d.z*t,w=waterAt(x,z);return w&&o.y+d.y*t<=w.y+.002?{x,z,surfaceY:w.y,supportId:waterSupport,distance:t}:null;};
  let before=first;
  for(let i=0;i<=count;i++){
    const t=first+(max-first)*i/count,hit=sample(t);
    if(hit){
      let lo=before,hi=t;
      for(let n=0;n<10;n++){const mid=(lo+hi)/2;if(sample(mid))hi=mid;else lo=mid;}
      return sample(hi);
    }
    before=t;
  }
  return null;
}

// XZ alone cannot pick between the front face of a boulder and the terrain
// behind it. Intersect its cached exterior triangles, using slab broadphase.
function rayBounds(h,o,d,max){
  let lo=0,hi=max;
  for(const [k,min,top] of [["x",h.minX,h.maxX],["y",h.minY,h.maxY],["z",h.minZ,h.maxZ]]){
    const v=d[k];if(Math.abs(v)<1e-9){if(o[k]<min||o[k]>top)return false;continue;}
    const a=(min-o[k])/v,b=(top-o[k])/v;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return false;
  }
  return true;
}
export function rayItemSurface(colliders,o,d,max=Infinity,visible=null){
  let best=null;
  for(const h of Number.isFinite(max)?nearbyHulls(colliders,sweptBounds(o,{x:o.x+d.x*max,z:o.z+d.z*max})):colliders){
    if(!h.surface||!rayBounds(h,o,d,max))continue;
    const {points,indices}=h.surface;
    for(let i=0;i<indices.length;i+=3){
      const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]],
        ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z,vx=c.x-a.x,vy=c.y-a.y,vz=c.z-a.z,
        px=d.y*vz-d.z*vy,py=d.z*vx-d.x*vz,pz=d.x*vy-d.y*vx,det=ux*px+uy*py+uz*pz;
      if(Math.abs(det)<1e-8)continue;
      const tx=o.x-a.x,ty=o.y-a.y,tz=o.z-a.z,u=(tx*px+ty*py+tz*pz)/det;if(u<0||u>1)continue;
      const qx=ty*uz-tz*uy,qy=tz*ux-tx*uz,qz=tx*uy-ty*ux,v=(d.x*qx+d.y*qy+d.z*qz)/det;if(v<0||u+v>1)continue;
      const t=(vx*qx+vy*qy+vz*qz)/det;
      if(t<0||t>=max||visible&&!visible(o.x+d.x*t,o.y+d.y*t,o.z+d.z*t,h))continue;
      max=t;best={x:o.x+d.x*t,z:o.z+d.z*t,surfaceY:o.y+d.y*t,supportId:h.id,distance:t};
    }
  }
  return best;
}

export function pickupReachable(position,item,colliders=[]){
  if(!sameSpace(position,item))return false;
  const y=itemSurfaceY(item),dy=y-position.y,d=dist(position,item),pot=item.kind==="pot";
  if(!Number.isFinite(dy)||dy<(pot?-.23:-.36)||dy>(pot?(itemSupport(item)===waterSupport?.60:.36):.83))return false;
  const basket=isBasket(item.kind),range=basket?basketUse.reach:pot?.62:pickupReach;
  if(d>range-Math.max(0,Math.abs(dy-.18)-.38)*.30)return false;
  // Reject reaching through an intervening solid. The target's own upper
  // surface may be touched from beside it, when the hand path can clear.
  const target=basket?basketContact(position,{...item,surfaceY:y}):{x:item.x,z:item.z,y:y+.13};
  const y0=position.y+.66,y1=target.y;
  for(let i=1;i<6;i++){
    const t=i/6,x=position.x+(target.x-position.x)*t,z=position.z+(target.z-position.z)*t,hand=y0+(y1-y0)*t;
    for(const h of nearbyHulls(colliders,around(x,z))){const q=climbContact(h,x,z,.01);if(q&&!clearUnder(h,hand,.05)&&hand<q.y-.07)return false;}
  }
  return true;
}
export function dropReachable(position,point,kind,profile,colliders){
  const dy=point.surfaceY-position.y,pot=kind==="pot",d=dist(position,point);
  if(pot){if(d>.70||dy>(itemSupport(point)===waterSupport?.60:.27)||dy<-.32)return false;}
  else if(d>throwReach-Math.max(0,dy)*.65||dy>1.03||dy<-2.3)return false;
  // Check the same short flight arc that the presentation will play. The
  // hand starts above the feet, and the endpoint rests on its real support.
  const startY=position.y+(profile.style==="place"?.40:profile.style==="underhand"?.76:1.02),endY=point.surfaceY+.08,arc=throwArc[profile.style]??.65;
  for(let i=1;i<12;i++){
    const t=i/12,x=position.x+(point.x-position.x)*t,z=position.z+(point.z-position.z)*t,y=startY+(endY-startY)*t+arc*4*t*(1-t);
    if(y<groundSurface(colliders,x,z).y-.04)return false;
    for(const h of nearbyHulls(colliders,around(x,z))){const q=climbContact(h,x,z,.01);if(q&&!clearUnder(h,y,.08)&&y<q.y-.04)return false;}
  }
  return true;
}
