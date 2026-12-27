// One persistent coil owns its attachments. Routes are bounded sampled
// curves over the real terrain, not a collection of simulated rigid bodies.
import { surfaceAt,terrainSlope,clearOfSteepTerrain,playableExtent,waterAt } from "../environment/terrain.js";
import { regionalCrossings } from "../environment/terrain-relief.js";
import { rockColliders,hullContains,bodyRadius,sweepContact,climbContact,clearUnder } from "./collision.js";
import { nearbyHulls,hullById,around } from "./spatial.js";
import { resolveItemSurface,groundSupport } from "./item-surfaces.js";
import { clamp,lerp,smooth } from "../math.js";

export const ropeLength=12,ropeReach=1.02,ropeHoldMs=850;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),d3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const mix=(a,b,t)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),z:lerp(a.z,b.z,t)});
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.max(Math.abs(p.x),Math.abs(p.z))<playableExtent;
const ground=p=>({...p,y:surfaceAt(p.x,p.z).y});
const eligible=h=>h?.id&&(h.id.startsWith("rope-anchor:")||h.id.startsWith("tree")&&h.radius>=.23&&h.radius<1.25||
  h.id.startsWith("rock")&&h.kind!=="stepping"&&h.maxY-h.minY>.55&&h.radius<1.40||h.kind==="ruin"&&h.radius<.90&&h.maxY-h.minY>.65);
export function addCrossingAnchors(layout){
  const {upper,lower}=regionalCrossings.escarpment,{north,south}=regionalCrossings.gorge;
  // Reserve natural upright stones just beside the established trailheads,
  // before the outer ecology competes for their space.
  for(const [key,base,dx,dz] of [["high",upper,-1.1,1.25],["low",lower,1.25,1.2],["north",north,-1.4,0],["south",south,-1.4,0]]){
    const x=base[0]+dx,z=base[1]+dz;
    if(!clearOfSteepTerrain(x,z,.55))continue;
    const rock={id:"rope-anchor:"+key,x,z,scale:[.58,.92,.58],rotation:[0,key==="north"?.6:.25,0],color:"#AAA08E",burial:.18,shape:"upright",moss:false};
    layout.placements.boulder.push(rock);layout.rockHulls.push(...rockColliders([rock]));
  }
  // A single abandoned starter coil makes the first traversal tool
  // discoverable without changing the weighted basket loot.
  for(const [x,z] of [[-2.1,.65],[-1.0,-2.2],[-2.8,.8]]){
    const p=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},"rope");
    if(!p||layout.items.some(i=>dist(i,p)<.48))continue;
    const item={id:"rope-0",kind:"rope",x,z,supportId:p.supportId,surfaceY:p.surfaceY,scale:[.22,.22,.22],rotation:[0,.6,0],burial:.025};
    layout.placements.rope.push(item);layout.items.push(item);break;
  }
  return layout;
}
function rim(h,a){
  const dx=Math.cos(a),dz=Math.sin(a);
  let r=Infinity;
  for(const e of h.edges){const d=e.nx*dx+e.nz*dz;if(d>1e-7)r=Math.min(r,(e.offset-e.nx*h.x-e.nz*h.z)/d);}
  return {dx,dz,r};
}
export function ropeAnchor(hulls,id,side){
  const h=hullById(hulls,id);
  if(!eligible(h)||!Number.isInteger(side)||side<0||side>7)return null;
  const {dx,dz,r}=rim(h,side*Math.PI/4);
  if(!Number.isFinite(r)||r<0||r>2)return null;
  const stand=ground({x:h.x+dx*(r+.40),z:h.z+dz*(r+.40)}),centerY=surfaceAt(h.x,h.z).y,
    y=Math.min(h.maxY-.06,centerY+.50);
  if(!clearOfSteepTerrain(stand.x,stand.z,.10)||waterAt(stand.x,stand.z)||Math.abs(y-stand.y)>.83||y-stand.y<.13||
    nearbyHulls(hulls,around(stand.x,stand.z,.30)).some(k=>k!==h&&!clearUnder(k,stand.y)&&hullContains(k,stand.x,stand.z,bodyRadius-.01)))return null;
  const point={x:h.x+dx*(r+.055),y,z:h.z+dz*(r+.055)};
  return {id,side,point,stand,center:{x:h.x,y,z:h.z},radius:r,rx:(h.maxX-h.minX)*.5,rz:(h.maxZ-h.minZ)*.5};
}
export function nearbyRopeAnchors(hulls,p,range=3){
  const result=[];
  for(const h of nearbyHulls(hulls,around(p.x,p.z,range+1.5))){
    if(!eligible(h))continue;
    for(let side=0;side<8;side++){const a=ropeAnchor(hulls,h.id,side);if(a&&dist(p,a.stand)<=range&&Math.abs(p.y-a.stand.y)<.8)result.push(a);}
  }
  return result.sort((a,b)=>dist(p,a.stand)-dist(p,b.stand));
}
export const anchorReachable=(p,a,hulls)=>!!a&&dist(p,a.stand)<=ropeReach&&Math.abs(p.y-a.stand.y)<.48&&!sweepContact(hulls,p,a.stand,bodyRadius-.06,h=>h.id!==a.id);
export function ropeItems(state){return Object.values(state.items).filter(i=>i.kind==="rope"&&i.rope);}
export const ropeAttached=i=>i?.kind==="rope"&&!!i.rope;
export const occupiedAnchor=(state,id,skip)=>ropeItems(state).some(i=>i.id!==skip&&(i.rope.a.id===id||i.rope.b?.id===id));
export const ropeEndFor=p=>({x:p.x,y:p.y+.62,z:p.z});
export function ropeCurve(a,end,hulls,second=null){
  if(!finite(a?.point)||!finite(end)||!Number.isFinite(end.y))return null;
  const start=a.point,horizontal=dist(start,end);
  if(horizontal>ropeLength+.6||d3(start,end)>ropeLength+1.5)return null;
  function segment(from,to){
    const distance=dist(from,to),count=Math.max(2,Math.min(30,Math.ceil(distance/.36))),points=[{...from}],sag=Math.min(.48,distance*.038);
    for(let i=1;i<count;i++){
      const t=i/count,p=mix(from,to,t);p.y-=sag*Math.sin(Math.PI*t);
      p.y=Math.max(p.y,surfaceAt(p.x,p.z).y+.065,waterAt(p.x,p.z)?.y??-Infinity);
      for(const h of nearbyHulls(hulls,around(p.x,p.z,.035))){
        if(h.id===a.id||h.id===second?.id||!hullContains(h,p.x,p.z,.025)||p.y>=h.maxY+.035||p.y<h.minY-.05)continue;
        const crown=h.traversable!==false&&h.maxY-p.y<=1.25?climbContact(h,p.x,p.z,.15):null;
        if(!crown)return {blocked:h};p.y=Math.max(p.y,crown.y+.06);
      }
      points.push(p);
    }
    points.push({...to});return {points};
  }
  let result=segment(start,end),points=result.points;
  if(!points&&result.blocked&&horizontal>.1){
    const h=result.blocked,dx=(end.x-start.x)/horizontal,dz=(end.z-start.z)/horizontal,r=h.radius+.10;
    // Two candidate bends around a real blocking trunk/wall. Keep the
    // shorter clear route, never simulate a chain or search indefinitely.
    for(const sign of [1,-1]){
      const p1=ground({x:h.x-dx*r-dz*r*sign,z:h.z-dz*r+dx*r*sign}),p2=ground({x:h.x+dx*r-dz*r*sign,z:h.z+dz*r+dx*r*sign});
      p1.y+=.07;p2.y+=.07;
      const s1=segment(start,p1),s2=segment(p1,p2),s3=segment(p2,end);
      if(s1.points&&s2.points&&s3.points){points=[...s1.points,...s2.points.slice(1),...s3.points.slice(1)];break;}
    }
  }
  if(!points)return null;
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,length};
}
export function pointOnRope(points,d){
  for(let i=1;i<points.length;i++){const l=d3(points[i-1],points[i]);if(d<=l)return mix(points[i-1],points[i],clamp(d/Math.max(.0001,l),0,1));d-=l;}
  return {...points.at(-1)};
}
export function ropeDropPlan(rope,position,requested,hulls){
  if(!rope||!finite(requested)||dist(position,requested)>4.65)return null;
  const q=resolveItemSurface(hulls,requested,"rope",true);
  if(!q)return null;
  const end={x:q.x,y:q.surfaceY+.06,z:q.z},curve=ropeCurve(rope.a,end,hulls);
  if(!curve)return null;
  if(curve.length<=ropeLength)return {point:q,end,grounded:true,curve};
  // A short coil can hang before it reaches the floor. It remains
  // retrievable from the anchor instead of creating a phantom ground item.
  const dangling=pointOnRope(curve.points,ropeLength);
  return {point:{x:dangling.x,z:dangling.z,surfaceY:dangling.y,supportId:"rope-air"},end:dangling,grounded:false,curve};
}
export function ropeLimitDrive(rope,position,input,hulls){
  if(!rope)return input;
  const strength=Math.hypot(input.x,input.z);if(strength<.01)return input;
  const end=ropeEndFor(position),d=d3(rope.a.point,end);
  if(d<ropeLength-5&&Math.abs(end.y-rope.a.point.y)<2)return input;
  const curve=ropeCurve(rope.a,end,hulls),ahead={x:position.x+input.x/strength*.35,z:position.z+input.z/strength*.35};
  const next=ropeCurve(rope.a,ropeEndFor(ground(ahead)),hulls);
  if(!curve||!next)return d3(rope.a.point,ropeEndFor(ground(ahead)))<d?input:{...input,x:0,z:0};
  if(next.length<=curve.length)return input;
  const factor=smooth((ropeLength-curve.length-.24)/.85);
  return factor>=.999?input:{...input,x:input.x*factor,z:input.z*factor};
}
// Use the exact supported trailheads for mounts; the rope itself can
// cross the air above a gorge or lie on a steep surface.
export function ropeTravelPlan(item,hulls){
  const r=item?.rope;if(!r||item.location.type==="inventory"||item.location.type==="transfer"||!r.b&&!r.grounded)return null;
  const a=r.a.stand,b=r.b?.stand??ground(r.end),end=r.b?.point??r.end;
  if(!finite(a)||!finite(b)||dist(a,b)<1.0||!clearOfSteepTerrain(b.x,b.z,.10)||waterAt(b.x,b.z))return null;
  const curve=ropeCurve(r.a,end,hulls,r.b);if(!curve||curve.length>ropeLength+.015)return null;
  const gap=curve.points.filter(p=>surfaceAt(p.x,p.z).y<Math.min(a.y,b.y)-.8&&p.y-surfaceAt(p.x,p.z).y>1.2).length;
  const type=gap>=3?"balance":Math.abs(a.y-b.y)>1.15?"climb":"handline";
  // Only a secured second end may support a balance crossing.
  if(type==="balance"&&!r.b)return null;
  const points=[a],n=Math.max(4,Math.min(32,Math.ceil(dist(a,b)/.32)));
  for(let i=1;i<n;i++){
    const t=i/n,p=mix(a,b,t),cable=pointOnRope(curve.points,curve.length*t),
      fit=smooth(t/.14)*smooth((1-t)/.14);
    p.x=lerp(p.x,cable.x,fit);p.z=lerp(p.z,cable.z,fit);
    const y=surfaceAt(p.x,p.z).y;
    p.y=type==="balance"?lerp(y,Math.max(y,cable.y),fit):y;
    if(nearbyHulls(hulls,around(p.x,p.z,bodyRadius)).some(h=>h.id!==r.a.id&&h.id!==r.b?.id&&!clearUnder(h,p.y)&&h.maxY>p.y+.05&&hullContains(h,p.x,p.z,bodyRadius-.025)))return null;
    points.push(p);
  }
  points.push(b);let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,length,type,rope:curve.points,ropeLength:curve.length,a,b};
}
