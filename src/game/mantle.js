// One reserved traversal plan, sampled by both authority and presentation.
// Hands and boots are real world-space contacts on the authored solid.
import { clamp,lerp,smooth,angleDelta } from "../math.js";
import { stanceDimensions,standingLegReach,armReach } from "./stance.js";
import { bodyRadius,hullContains,resolveMove,supportOn,sweepContact } from "./collision.js";

export const mantleLimits={minRise:.30,maxRise:.96,maxTravel:1.12};
export const mantlePose={spineLean:.85,chestLean:.55,palmY:.048,palmZ:.052};
const {spineLean,chestLean,palmY,palmZ}=mantlePose;
const {hipY,spineY,chestY,shoulderY,shoulderX}=stanceDimensions;
const shoulderHeightFor=lean=>spineY-hipY+(chestY-spineY)*Math.cos(lean*spineLean)+(shoulderY-chestY)*Math.cos(lean*(spineLean+chestLean));
const shoulderDepthFor=lean=>-(chestY-spineY)*Math.sin(lean*spineLean)-(shoulderY-chestY)*Math.sin(lean*(spineLean+chestLean));
const sides=["L","R"];
const point=(p,d,lateral=0,forward=0)=>({x:p.x-d.z*lateral+d.x*forward,z:p.z+d.x*lateral+d.z*forward});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const mix=(a,b,t)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),z:lerp(a.z,b.z,t)});
const forward=yaw=>({x:-Math.sin(yaw),z:-Math.cos(yaw)});
function contacts(colliders,id,center,dir,width){
  const out={};
  for(const side of sides){
    const p=point(center,dir,width*(side==="L"?1:-1)),hit=supportOn(colliders,id,p.x,p.z);
    if(!hit)return null;
    out[side]={...p,y:hit.y};
  }
  return Math.abs(out.L.y-out.R.y)>.16?null:out;
}
function footState(p,yaw,id,grounded){return {point:p,yaw,supportId:id,grounded,lift:0,pitch:0};}

export function planMantle(m,direction,colliders){
  if(!colliders?.length||m.traversal||m.step?.lowStep||!m.supportId)return null;
  const strength=Math.hypot(direction?.x??0,direction?.z??0),wanted=strength>.10?Math.atan2(-direction.x,-direction.z):m.yaw;
  if(Math.abs(angleDelta(m.yaw,wanted))>.68)return null;
  const yaw=m.yaw+clamp(angleDelta(m.yaw,wanted),-.38,.38),dir=forward(yaw),start={...m.position};
  const probe=point(start,dir,0,.25);
  const hit=sweepContact(colliders.filter(c=>c.id!==m.supportId),start,probe);
  if(!hit||dir.x*hit.nx+dir.z*hit.nz>-.52)return null;
  const h=hit.hull,entry=hit.t*.25;
  if(!h.id||!h.surface||h.maxY-start.y<mantleLimits.minRise||h.maxY-start.y>mantleLimits.maxRise+.13)return null;
  const remaining=colliders.filter(c=>c!==h&&c.id!==m.supportId);
  const brace={...point(start,dir,0,Math.max(0,entry-.008)),y:start.y};
  // Find a pair of actual hand contacts and a broad enough landing.
  // Search along the approach, not around the whole obstacle.
  const handCandidates=[];
  for(let d=entry+.13;d<=Math.min(entry+.64,.87);d+=.045){
    const center=point(start,dir,0,d);
    for(const width of [.20,.16,.125]){
      const hands=contacts(colliders,h.id,center,dir,width);
      if(!hands)continue;
      const height=(hands.L.y+hands.R.y)*.5-start.y;
      if(height<mantleLimits.minRise-.07||height>mantleLimits.maxRise+.06||distance(brace,center)>.65)continue;
      handCandidates.push({hands,center,d});
      break;
    }
  }
  if(!handCandidates.length)return null;
  for(let d=entry+.24;d<=mantleLimits.maxTravel;d+=.045){
    const p=point(start,dir,0,d),centerHit=supportOn(colliders,h.id,p.x,p.z,true);
    if(!centerHit)continue;
    const dy=centerHit.y-start.y;
    if(dy<mantleLimits.minRise||dy>mantleLimits.maxRise)continue;
    const feet=contacts(colliders,h.id,p,dir,stanceDimensions.width);
    if(!feet||sides.some(s=>Math.abs(feet[s].y-centerHit.y)>.13))continue;
    const end={...p,y:centerHit.y};
    if(resolveMove(remaining,start,end,bodyRadius,false)!==end||remaining.some(o=>hullContains(o,end.x,end.z,bodyRadius+.02)))continue;
    // Palm targets sit near the front edge of the landing, within reach
    // of the shoulders during the pull. No distant or imaginary ledges.
    const validHands=handCandidates.filter(c=>c.d<=d+.035&&c.d>=d-.45&&Math.abs(c.hands.L.y-end.y)<.24&&Math.abs(c.hands.R.y-end.y)<.24);
    if(!validHands.length)continue;
    const fromFeet={};
    for(const side of sides){
      const f=m.feet[side],s=m.step,active=s?.swing===side;
      const p=(active?s?.swingPoint:s?.supportPoint)??f.point;
      fromFeet[side]={...p,y:(p.y??start.y)+((active?s?.swingLift:s?.supportLift)??f.lift??0)};
    }
    const lead=m.next??"L",duration=clamp(.69+dy*.43+distance(start,end)*.18,.87,1.28);
    for(const hc of validHands){
      const plan={kind:"mantle",obstacleId:h.id,fromSupport:m.supportId,start,brace,end,yawStart:m.yaw,yawEnd:yaw,dir,lead,
        fromFeet,feet,hands:hc.hands,duration,elapsed:0,launchSpeed:0};
      if(contactFit(plan,colliders))return plan;
    }
  }
  return null;
}

export function sampleMantle(a,t){
  t=clamp(t,0,1);
  const rise=a.end.y-a.start.y,turn=smooth(t/.23),yaw=a.yawStart+angleDelta(a.yawStart,a.yawEnd)*turn;
  // Reach and spring, pull the torso over the edge, bring the second boot
  // up, then straighten. The feet are not dragged underneath the body.
  const braceEnd=.21,pull=smooth((t-braceEnd)/.53);
  const approach=mix(a.start,a.brace,smooth(t/braceEnd));
  const p=mix(approach,a.end,pull);
  const preload=Math.min(.12,Math.max(0,rise-.53)*.30),firstLift=Math.max(preload,rise-.18);
  const first=smooth((t-.08)/.42),finish=smooth((t-.47)/.26);
  p.y=a.start.y+lerp(firstLift*first,rise,finish);
  const tuck=Math.sin(Math.PI*clamp((t-.10)/.81,0,1))**.9;
  const handWeight=smooth(t/.18)*(1-smooth((t-.47)/.21));
  const handCenter=mix(a.hands.L,a.hands.R,.5),handAhead=(handCenter.x-p.x)*a.dir.x+(handCenter.z-p.z)*a.dir.z-palmZ;
  const leanTarget=clamp(Math.asin(clamp((handAhead-.12)/.35,.10,.93))/.82,.23,1.35);
  const lean=lerp(.38*tuck,leanTarget,handWeight);
  const shoulderHeight=shoulderHeightFor(lean),handHeight=handCenter.y-p.y+palmY;
  const hipTarget=clamp(handHeight+.13-shoulderHeight,.16,.45);
  const pelvis={x:(a.lead==="L"?-.012:.012)*Math.sin(Math.PI*2*t),y:lerp(stanceDimensions.hipY-.12*tuck,hipTarget,handWeight),z:-.055*tuck};
  const feet={};
  for(const side of sides){
    const lead=side===a.lead,off=lead?.11:lerp(.26,.12,clamp((rise-.48)/.40,0,1)),land=lead?.60:.84,u=clamp((t-off)/(land-off),0,1);
    if(u<=0){feet[side]=footState(a.fromFeet[side],a.yawStart,a.fromSupport,true);continue;}
    if(u>=1){feet[side]=footState(a.feet[side],a.yawEnd,a.obstacleId,true);continue;}
    const q=point(p,a.dir,stanceDimensions.width*(side==="L"?1:-1),lead?.105:-.105);
    q.y=p.y+.16+.09*Math.sin(Math.PI*u);
    const take=smooth(u/.34),place=smooth((u-.52)/.48),boot=mix(mix(a.fromFeet[side],q,take),a.feet[side],place);
    feet[side]=footState(boot,yaw,a.obstacleId,false);
    feet[side].pitch=-.16*Math.sin(Math.PI*u);
  }
  // Hands are on the real surface during the short load-bearing interval.
  // Release before standing tall so the arms never have to stretch.
  return {position:p,yaw,feet,pelvis,handWeight,lean,supportId:t>=.84?a.obstacleId:null};
}

// Check reach before committing, using the same torso offsets and leg
// constraint as the rig. A marginal crown is not advertised as climbable.
function contactFit(a,colliders){
  const leg=standingLegReach,arm=armReach;
  for(const t of [.12,.17,.21,.25,.29,.33,.37,.41,.45,.48,.53,.57,.62,.68,.74,.80,.86,1]){
    const p=sampleMantle(a,t),c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const local=q=>{const x=q.x-p.position.x,z=q.z-p.position.z;return {x:x*c-z*s,y:q.y-p.position.y,z:x*s+z*c};};
    let hip=p.pelvis.y;
    for(const side of sides){
      const f=p.feet[side],q=local(f.point),sign=side==="L"?1:-1;
      const hit=supportOn(colliders,a.obstacleId,f.point.x,f.point.z);
      if(hit&&!f.grounded&&f.point.y<hit.y-.035)return false;
      const horizontal=Math.hypot(q.x-p.pelvis.x-sign*stanceDimensions.width,q.z-p.pelvis.z);
      if(f.grounded&&horizontal>leg+.025)return false;
      hip=Math.min(hip,q.y+stanceDimensions.ankleY+Math.sqrt(Math.max(0,leg*leg-horizontal*horizontal)));
    }
    if(p.handWeight<.96)continue;
    const y=hip+shoulderHeightFor(p.lean);
    const z=p.pelvis.z+shoulderDepthFor(p.lean);
    for(const side of sides){
      const q=local(a.hands[side]);q.y+=palmY;q.z+=palmZ;
      const x=p.pelvis.x+(side==="L"?shoulderX:-shoulderX);
      if(Math.hypot(q.x-x,q.y-y,q.z-z)>arm+.022)return false;
    }
  }
  return true;
}
