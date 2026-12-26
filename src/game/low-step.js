import {steepTerrain} from "../environment/terrain.js";
import { stanceDimensions,standingLegReach } from "./stance.js";
import { clamp,lerp,smooth,angleDelta } from "../math.js";
import { bodyRadius,hullContains,supportOn,resolveMove,sweepContact,climbContact,clearUnder } from "./collision.js";

// A bounded extension of the ordinary step plan. Contacts are world-space,
// serialized exactly like a stride; no secondary motor or physics body.
export const lowStepLimits={rise:.43,drop:.42,over:.37,narrow:.44,reach:standingLegReach,hip:stanceDimensions.hipY,ankle:stanceDimensions.ankleY,width:stanceDimensions.width};
const sides=["L","R"],other=s=>s==="L"?"R":"L";
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const along=(p,dir,d)=>({x:p.x+dir.x*d,z:p.z+dir.z*d});
const foot=(p,yaw,side,offset=0)=>({
  x:p.x+(side==="L"?1:-1)*lowStepLimits.width*Math.cos(yaw)-Math.sin(yaw)*offset,
  z:p.z-(side==="L"?1:-1)*lowStepLimits.width*Math.sin(yaw)-Math.cos(yaw)*offset
});
function interval(h,start,dir,radius){
  let entry=-Infinity,exit=Infinity;
  for(const e of h.edges){
    const d=e.nx*dir.x+e.nz*dir.z,room=e.offset+radius-e.nx*start.x-e.nz*start.z;
    if(Math.abs(d)<1e-8){if(room<0)return null;continue;}
    if(d<0)entry=Math.max(entry,room/d);else exit=Math.min(exit,room/d);
  }
  return entry<=exit?{entry,exit}:null;
}
function stand(colliders,id,p,yaw,lead,leadOffset=0){
  const center=supportOn(colliders,id,p.x,p.z,true);
  if(!center||id==="ground"&&steepTerrain(p.x,p.z))return null;
  const feet={};
  for(const side of sides){
    const pos=foot(p,yaw,side,side===lead?leadOffset:0),contact=supportOn(colliders,id,pos.x,pos.z);
    if(!contact||Math.abs(contact.y-center.y)>.14)return null;
    feet[side]={point:{...pos,y:contact.y},supportId:id};
  }
  return {point:{...p,y:center.y},feet};
}
function makePlan(m,yaw,kind,h,destination,fromFeet,speed,carrying,start){
  const lead=m.next,trail=other(lead),distance=dist(start,destination.point),dir={x:(destination.point.x-start.x)/distance,z:(destination.point.z-start.z)/distance};
  const dy=destination.point.y-start.y;
  const duration=clamp(.26+distance*.30+Math.abs(dy)*.18+(carrying==="pot"?.09:0)-.04*clamp(speed-1,0,1),.36,.66);
  const top=kind==="over"?Math.max(h.maxY,start.y,destination.point.y):Math.max(start.y,destination.point.y);
  return {lowStep:{kind,fromSupport:m.supportId,toSupport:destination.feet[lead].supportId,obstacleId:h.id,top,fromFeet,toFeet:destination.feet},
    start,end:destination.point,yawStart:m.yaw,yawEnd:yaw,swing:lead,support:trail,heading:dir,
    duration,elapsed:0,average:distance/duration,flight:0,energy:.65,settling:false,braking:false,turnOnly:false};
}

function bootPath(from,to,u,top,yaw,fromYaw){
  if(u<=0)return {point:{...from.point},supportId:from.supportId,lift:from.lift??0,pitch:from.pitch??0,yaw:fromYaw,grounded:true};
  if(u>=1)return {point:{...to.point},supportId:to.supportId,lift:0,pitch:0,yaw,grounded:true};
  const horizontal=smooth((u-.10)/.82),rise=smooth(u/.31),lower=smooth((u-.68)/.32);
  const apex=Math.max(top,from.point.y,to.point.y)+.044;
  const y=u<.31?lerp(from.point.y+(from.lift??0),apex,rise):lerp(apex,to.point.y,lower);
  return {point:{x:lerp(from.point.x,to.point.x,horizontal),y,z:lerp(from.point.z,to.point.z,horizontal)},
    lift:0,pitch:.18*Math.sin(Math.PI*u)-.10*Math.sin(2*Math.PI*u),yaw:fromYaw+angleDelta(fromYaw,yaw)*horizontal,
    supportId:u<.5?from.supportId:to.supportId,grounded:false};
}
export function sampleLowStep(plan,t){
  const {kind,top,fromFeet,toFeet,fromSupport,toSupport}=plan.lowStep,lead=plan.swing,trail=plan.support;
  // Transfer weight onto the leading boot before lifting the trailing one.
  // A continuous root curve avoids a stop–hop–stop rhythm.
  const travel=clamp(t+.042*Math.sin(2*Math.PI*t),0,1),turn=smooth(t/.36);
  const dx=lerp(plan.start.x,plan.end.x,travel),dz=lerp(plan.start.z,plan.end.z,travel);
  const shift=kind==="down"?smooth((t-.08)/.48):smooth((t-.20)/.64);
  const y=kind==="over"?lerp(plan.start.y,plan.end.y,travel)+
    (.035+.35*clamp(top-Math.max(plan.start.y,plan.end.y)-.14,0,.24))*Math.sin(Math.PI*t)**1.6:lerp(plan.start.y,plan.end.y,shift);
  const yaw=plan.yawStart+angleDelta(plan.yawStart,plan.yawEnd)*turn;
  const trailingStart={...fromFeet[trail],lift:0,pitch:0};
  const feet={
    [lead]:bootPath(fromFeet[lead],toFeet[lead],clamp(t/.46,0,1),top,plan.yawEnd,fromFeet[lead].yaw),
    [trail]:bootPath(trailingStart,toFeet[trail],clamp((t-.46)/.54,0,1),top,plan.yawEnd,fromFeet[trail].yaw)
  };
  if(t<.46){
    const settle=1-smooth(t/.12);
    feet[trail].lift=(fromFeet[trail].lift??0)*settle;feet[trail].pitch=(fromFeet[trail].pitch??0)*settle;
  }
  return {position:{x:dx,y,z:dz},yaw,feet,supportId:t>=.46?toSupport:fromSupport};
}
// Check the actual world-space contacts throughout the reserved movement,
// not just the final top. Account for the character's unusually short legs.
function reachable(plan,h){
  for(let i=0;i<=20;i++){
    const p=sampleLowStep(plan,i/20);
    let maxPelvis=p.position.y+lowStepLimits.hip+.025;
    for(const side of sides){
      const hip=foot(p.position,p.yaw,side),target=p.feet[side],r=dist(hip,target.point);
      if(r>lowStepLimits.reach-.006)return false;
      const hit=climbContact(h,target.point.x,target.point.z,.12);
      if(hit&&!target.grounded&&target.point.y+target.lift<hit.y-.025)return false;
      const ankle=target.point.y+lowStepLimits.ankle+target.lift;
      maxPelvis=Math.min(maxPelvis,ankle+Math.sqrt(lowStepLimits.reach**2-r*r));
    }
    if(maxPelvis<p.position.y+lowStepLimits.hip-.23)return false;
  }
  return true;
}
export function planLowStep(m,yaw,requested,colliders,speed,carrying){
  if(!colliders?.length||dist(m.position,requested)<.025)return null;
  const start={...m.position},direction={x:-Math.sin(yaw),z:-Math.cos(yaw)},lead=m.next;
  const source=m.supportId??"ground",isRaised=source!=="ground";
  const fromFeet=Object.fromEntries(sides.map(side=>[side,{...m.feet[side],point:{...m.feet[side].point}}]));
  const maxRise=carrying==="pot"?.17:lowStepLimits.rise,maxDrop=carrying==="pot"?.18:lowStepLimits.drop;
  function attempt(kind,h,target,id,offset=0){
    if(dist(start,target)>.83||dist(start,target)<.08)return null;
    const destination=stand(colliders,id,target,yaw,lead,offset);
    if(!destination)return null;
    const dy=destination.point.y-start.y;
    if(dy>maxRise||dy< -maxDrop)return null;
    const remaining=colliders.filter(c=>c.id!==h.id&&c.id!==source);
    // Full-body path and final stance must clear every unrelated solid.
    if(resolveMove(remaining,start,destination.point,bodyRadius,false)!==destination.point||
      remaining.some(c=>!clearUnder(c,destination.point.y)&&hullContains(c,target.x,target.z,bodyRadius+.01)))return null;
    if(id==="ground"&&hullContains(h,target.x,target.z,bodyRadius))return null;
    if(id==="ground"&&Object.values(destination.feet).some(f=>hullContains(h,f.point.x,f.point.z,.055)))return null;
    const plan=makePlan(m,yaw,kind,h,destination,fromFeet,speed,carrying,start);
    return reachable(plan,h)?plan:null;
  }
  const contact=sweepContact(colliders,start,requested,bodyRadius,h=>h.id!==source);
  if(isRaised&&contact&&contact.hull.surface&&contact.hull.traversable!==false&&direction.x*contact.nx+direction.z*contact.nz<-.48){
    const h=contact.hull,span=interval(h,start,direction,bodyRadius);
    if(span)for(let d=Math.max(.10,span.entry+.10);d<=.66;d+=.035){
      const p=attempt("up",h,along(start,direction,d),h.id);if(p)return p;
    }
  }
  if(isRaised&&!supportOn(colliders,source,requested.x,requested.z,true)){
    const h=colliders.find(c=>c.id===source),span=h&&interval(h,start,direction,bodyRadius);
    if(h&&span&&span.exit>.02&&span.exit<.78){
      const goal=along(start,direction,span.exit+.012);
      const dy=surfaceDifference(colliders,goal,start);
      if(dy<=.045&&dy>=-maxDrop){
        for(const inset of [-.12,-.08,0]){
          const p=attempt("down",h,goal,"ground",inset);if(p)return p;
        }
      }
    }
    return null;
  }
  if(!contact||contact.t*dist(start,requested)>.16||direction.x*contact.nx+direction.z*contact.nz>-.48)return null;
  const h=contact.hull;if(!h.id||!h.surface||h.traversable===false||h.minY-start.y>maxRise+.015)return null;
  const span=interval(h,start,direction,bodyRadius),raw=interval(h,start,direction,0);
  if(!span||!raw)return null;
  // Narrow low objects favor a continuous passage to the far side.
  if(!isRaised&&raw.exit-raw.entry<=lowStepLimits.narrow&&h.maxY-start.y<Math.min(maxRise,lowStepLimits.over)){
    if(span.exit<.80)for(const offset of [-.12,-.08,0]){
      const p=attempt("over",h,along(start,direction,span.exit+.012),"ground",offset);if(p)return p;
    }
    // A short approach can make a single step-over possible; do not climb
    // onto a narrow object merely because the first long reach fails.
    if(span.entry>.045)return null;
  }
  // Actual broad top, not an arbitrary bounding-box height. Try the
  // nearest viable crown patch and stop before exhausting leg reach.
  for(let d=Math.max(.10,span.entry+.10);d<=.66;d+=.035){
    const target=along(start,direction,d);
    const p=attempt("up",h,target,h.id);if(p)return p;
  }
  return null;
}
function surfaceDifference(colliders,point,start){
  return supportOn(colliders,"ground",point.x,point.z).y-start.y;
}
