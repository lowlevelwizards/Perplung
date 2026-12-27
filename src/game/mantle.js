// One reserved traversal plan, sampled by both authority and presentation.
// Hands and boots are real world-space contacts on the authored solid.
import { clamp,lerp,smooth,angleDelta } from "../math.js";
import { stanceDimensions,standingLegReach,armReach } from "./stance.js";
import { bodyRadius,hullContains,resolveMove,supportOn,sweepContact,climbContact,clearUnder } from "./collision.js";

export const mantleLimits={minRise:.28,maxRise:1.13,maxTravel:1.18};
export const climbLimits={minRise:.48,maxRise:2.5,maxTravel:1.85,footholdSlope:.40,handSlope:.28};
export const isHandTraversal=a=>a?.kind==="mantle"||a?.kind==="climb"||a?.kind==="lower";
export const airGrabLimits=Object.freeze({probe:.43,minInput:.23,fallInput:.36,minInward:.31,maxFallSpeed:5.40,sourceMargin:.08});
export const canQueueTraversalJump=a=>(a?.kind!=="rope"||["balance","zipline","hanging"].includes(a.plan?.type))&&(!isHandTraversal(a)||a.duration-a.elapsed<=.18);
// The complete reservation owns both hands, including the climb seam.
// Stow/restore is only a presentation envelope, never a slot mutation.
export function traversalStow(a){
  if(a?.kind==="rope")return smooth(a.elapsed/.15);
  if(!isHandTraversal(a))return 0;
  return smooth(a.elapsed/.095)*(1-smooth((a.elapsed-a.duration+.19)/.19));
}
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
function contacts(colliders,h,center,dir,width,minSlope=null){
  const out={};
  for(const side of sides){
    const p=point(center,dir,width*(side==="L"?1:-1)),hit=minSlope===null?supportOn(colliders,h.id,p.x,p.z):climbContact(h,p.x,p.z,minSlope);
    if(!hit)return null;
    out[side]={...p,y:hit.y,...(minSlope!==null?{normal:hit.normal}:{})};
  }
  return Math.abs(out.L.y-out.R.y)>.16?null:out;
}
function footState(p,yaw,id,grounded){return {point:p,yaw,supportId:id,grounded,lift:0,pitch:0,...(p.normal?{normal:p.normal}:{})};}

function approach(m,direction,colliders,air=false){
  if(!colliders?.length||(!air&&(m.traversal||!m.supportId))||m.step?.lowStep)return null;
  const strength=Math.hypot(direction?.x??0,direction?.z??0),wanted=strength>.10?Math.atan2(-direction.x,-direction.z):m.yaw;
  if(Math.abs(angleDelta(m.yaw,wanted))>(air?1.02:.68))return null;
  const turn=air?.62:.38,yaw=m.yaw+clamp(angleDelta(m.yaw,wanted),-turn,turn),dir=forward(yaw),start={...m.position};
  const reach=air?airGrabLimits.probe:.25,probe=point(start,dir,0,reach);
  const source=air?(m.traversal?.sourceCleared?null:m.traversal?.fromSupport):m.supportId;
  const hit=sweepContact(colliders,start,probe,bodyRadius,h=>h.id!==source);
  if(!hit||dir.x*hit.nx+dir.z*hit.nz>-(air?airGrabLimits.minInward:.52))return null;
  const h=hit.hull,entry=hit.t*reach;
  if(!h.id||!h.surface||h.traversable===false||h.maxY-start.y<(air?.12:mantleLimits.minRise))return null;
  return {h,entry,yaw,dir,start,normal:{x:hit.nx,z:hit.nz}};
}
// A jump may approach a corner at an angle. Only the same intended
// inward direction can authorize a side catch; a glancing pass cannot.
export function probeAirGrab(m,direction,colliders){
  const strength=Math.hypot(direction?.x??0,direction?.z??0);
  if(strength<airGrabLimits.minInput)return null;
  const intent={x:direction.x/strength,z:direction.z/strength},yaw=Math.atan2(-intent.x,-intent.z);
  for(const offset of [0,-.30,.30]){
    const a=approach(m,forward(yaw+offset),colliders,true);
    if(a&&intent.x*a.normal.x+intent.z*a.normal.z<-airGrabLimits.minInward)return a;
  }
  return null;
}
export function planMantle(m,direction,colliders){
  const a=approach(m,direction,colliders);if(!a||a.h.maxY-a.start.y>mantleLimits.maxRise+.13)return null;
  return segment(m,colliders,a);
}
// Each part uses the SAME mantle pose/clearance contract. The optional
// first stage ends on a qualified pair of intermediate footholds, and the
// second stage proves a complete exit before either stage is committed.
function segment(m,colliders,{h,entry,yaw,dir,start},options={}){
  const {intermediate=false,fromLedge=false,fromAir=false,maxTravel=mantleLimits.maxTravel,minRise=mantleLimits.minRise,maxRise=mantleLimits.maxRise,accept=null,exactEnd=null}=options;
  const climbing=intermediate||fromLedge;
  const sample=(p,slope)=>climbContact(h,p.x,p.z,slope);

  const remaining=colliders.filter(c=>c!==h&&c.id!==m.supportId&&
    !(fromAir&&c.id===m.traversal?.fromSupport&&start.y>=c.maxY+.015));
  const brace={...point(start,dir,0,Math.max(0,entry-.008)),y:start.y};
  // Find a pair of actual hand contacts and a broad enough landing.
  // Search along the approach, not around the whole obstacle.
  const handCandidates=[];
  for(let d=entry+(fromLedge?.07:.13);d<=Math.min(entry+.70,.90);d+=.045){
    const center=point(start,dir,0,d);
    for(const width of [.20,.16,.125]){
      const hands=contacts(colliders,h,center,dir,width,climbLimits.handSlope);
      if(!hands)continue;
      const height=(hands.L.y+hands.R.y)*.5-start.y;
      if(height<(fromAir?.08:fromLedge?.12:mantleLimits.minRise-.07)||height>mantleLimits.maxRise+.06||distance(brace,center)>.72)continue;
      handCandidates.push({hands,d});
      break;
    }
  }
  if(!handCandidates.length)return null;
  const distances=[];
  if(exactEnd){const d=distance(start,exactEnd);if(d>maxTravel+.005)return null;distances.push(d);}
  else for(let d=entry+(fromLedge?.16:.24);d<=maxTravel;d+=.045)distances.push(d);
  for(const d of distances){
    const p=exactEnd??point(start,dir,0,d),centerHit=intermediate?sample(p,climbLimits.footholdSlope):supportOn(colliders,h.id,p.x,p.z,true);
    if(!centerHit)continue;
    const dy=centerHit.y-start.y;
    if(dy<minRise||dy>maxRise)continue;
    let feet=null;
    for(const width of [stanceDimensions.width,.085,.065]){
      feet=contacts(colliders,h,p,dir,width,intermediate?climbLimits.footholdSlope:null);
      if(feet&&sides.every(s=>Math.abs(feet[s].y-centerHit.y)<=.13))break;
    }
    if(!feet||sides.some(s=>Math.abs(feet[s].y-centerHit.y)>.13))continue;
    if(intermediate&&Object.values(feet).some(f=>{
      // A boot needs an actual small supporting patch, not a single vertex.
      const forward=point(f,dir,0,.035),back=point(f,dir,0,-.035);
      return !sample(forward,climbLimits.footholdSlope)||!sample(back,climbLimits.footholdSlope);
    }))continue;
    const end={...p,y:centerHit.y};
    if(resolveMove(remaining,start,end,bodyRadius,false)!==end||remaining.some(o=>!clearUnder(o,end.y)&&hullContains(o,end.x,end.z,bodyRadius+.02)))continue;
    // Palm targets sit near the front edge of the landing, within reach
    // of the shoulders during the pull. No distant or imaginary ledges.
    const validHands=handCandidates.filter(c=>c.d<=d+(intermediate?.18:.035)&&c.d>=d-.45&&Math.abs(c.hands.L.y-end.y)<(intermediate?.38:.24)&&Math.abs(c.hands.R.y-end.y)<(intermediate?.38:.24));
    if(!validHands.length)continue;
    const fromFeet={};
    for(const side of sides){
      const f=m.feet[side],s=m.step,active=s?.swing===side;
      const p=(active?s?.swingPoint:s?.supportPoint)??f.point;
      fromFeet[side]={...p,y:(p.y??start.y)+((active?s?.swingLift:s?.supportLift)??f.lift??0)};
    }
    const lead=m.next??"L",duration=clamp(.49+dy*.39+distance(start,end)*.16,.63,1.13);
    for(const hc of validHands){
      const plan={kind:"mantle",obstacleId:h.id,fromSupport:m.supportId,start,brace,end,yawStart:m.yaw,yawEnd:yaw,dir,lead,
        fromFeet,feet,hands:hc.hands,duration:intermediate?duration*.88:fromLedge?duration*.94:fromAir?duration*.82:duration,elapsed:0,launchSpeed:m.lastSpeed??0,
        ...(fromAir?{fromAir:true}:{}),
        ...(climbing?{climbing:true,intermediate,fromLedge}:{})};
      if(contactFit(plan,colliders,h)&&(!accept||accept(plan)))return plan;
    }
  }
  return null;
}

export function planClimb(m,direction,colliders){
  return climbFromApproach(m,colliders,approach(m,direction,colliders));
}
function climbFromApproach(m,colliders,a,air=false){
  if(!a||a.h.maxY-a.start.y<climbLimits.minRise-.025)return null;
  const direct=climbFrom(m,colliders,air?{...a,fromAir:true}:a);if(direct)return direct;
  // A nearby offset can expose a real root or sloping face. Keep the
  // search local to the aimed obstacle and a small forward cone.
  for(const offset of air?[-.24,.24]:[-.19,.19,-.36,.36]){
    const alternative=approach(m,forward(a.yaw+offset),colliders,air);
    if(alternative?.h!==a.h)continue;
    const result=climbFrom(m,colliders,air?{...alternative,fromAir:true}:alternative);if(result)return result;
  }
  return null;
}
function climbFrom(m,colliders,a){
  const visited=new Set();let budget=14;
  function continueFrom(actor,approach,stages,travel,air=false){
    const remaining=climbLimits.maxTravel-travel;
    if(remaining<.12||budget<=0)return null;
    if(stages.length){
      const finish=segment(actor,colliders,approach,{fromLedge:true,minRise:.18,maxTravel:Math.min(.90,remaining)});
      if(finish)return [...stages,finish];
    }
    if(stages.length>=3)return null;
    let result=null;
    const first=segment(actor,colliders,approach,{intermediate:true,fromLedge:stages.length>0,fromAir:air,
      minRise:.22,maxRise:.94,maxTravel:Math.min(.98,remaining),accept:stage=>{
        const key=[Math.round(stage.end.x*20),Math.round(stage.end.y*20),Math.round(stage.end.z*20)].join("|");
        if(visited.has(key)||budget<=0)return false;visited.add(key);budget--;
        if(a.h.maxY-stage.end.y<.18)return false;
        const next={...actor,position:stage.end,yaw:stage.yawEnd,supportId:a.h.id,step:null,traversal:null,next:stage.lead==="L"?"R":"L",
          feet:Object.fromEntries(sides.map(side=>[side,{point:stage.feet[side],yaw:stage.yawEnd,lift:0,pitch:0}]))};
        result=continueFrom(next,{...a,start:stage.end,entry:0},[...stages,stage],travel+distance(stage.start,stage.end));
        return !!result;
      }});
    return first?result:null;
  }
  const segments=continueFrom(m,a,[],0,!!a.fromAir);
  if(!segments)return null;
  const first=segments[0],finish=segments.at(-1);
  return {kind:"climb",obstacleId:a.h.id,fromSupport:m.supportId,start:first.start,end:finish.end,segments,
    duration:segments.reduce((n,stage)=>n+stage.duration,0),elapsed:0,lead:finish.lead,launchSpeed:m.lastSpeed??0,...(a.fromAir?{fromAir:true}:{})};
}
// Broken masonry has uneven, often narrow courses. Search a short
// approach cone for a genuine paired boot/palm landing on the same ruin
// segment. The existing contact-fit proof still owns every reserved path.
function reachableMantle(m,colliders,a,options={},air=false){
  if(!a)return null;
  const ruin=a.h.kind==="ruin"&&!a.h.overhead;
  if(!ruin&&a.h.maxY-a.start.y>mantleLimits.maxRise+(air?.18:.13))return null;
  const direct=segment(m,colliders,a,options);
  if(direct||!ruin&&!air)return direct;
  for(const offset of [-.20,.20,-.36,.36]){
    const alternate=approach(m,forward(a.yaw+offset),colliders,air);
    if(alternate?.h!==a.h)continue;
    const result=segment(m,colliders,alternate,options);
    if(result)return result;
  }
  return null;
}
export function planHandTraversal(m,direction,colliders){
  const a=approach(m,direction,colliders);if(!a)return null;
  return reachableMantle(m,colliders,a)??climbFromApproach(m,colliders,a);
}
// A jump uses the same contact solver, but starts from actual airborne
// boots, not an imaginary floor. Only deliberate movement into the face
// qualifies; a leap which is already clearing the crown stays a leap.
export function planAirGrab(m,direction,colliders,feet,approachHint=null){
  const a=approachHint??probeAirGrab(m,direction,colliders);
  if(!a||a.h.kind!=="ruin"&&a.h.maxY-m.position.y>climbLimits.maxRise+.10)return null;
  const actor={...m,step:null,feet,supportId:null};
  return reachableMantle(actor,colliders,a,{fromAir:true,minRise:.10,maxRise:mantleLimits.maxRise},true)??
    climbFromApproach(actor,colliders,a,true);
}
function turnPlan(colliders,center,fromYaw,toYaw,fromFeet,toFeet,id){
  const delta=angleDelta(fromYaw,toYaw),count=6,frames=[],current={};
  for(const side of sides)current[side]={...fromFeet[side],yaw:fromYaw};
  for(let i=0;i<count;i++){
    const side=sides[i%2],yaw=fromYaw+delta*Math.min(1,(i+2)/count),sign=side==="L"?1:-1;
    const goal=i>=count-2?toFeet[side]:{x:center.x+Math.cos(yaw)*stanceDimensions.width*sign,z:center.z-Math.sin(yaw)*stanceDimensions.width*sign};
    const hit=supportOn(colliders,id,goal.x,goal.z);
    if(!hit||Math.abs(hit.y-center.y)>.14)return null;
    const next={...goal,y:hit.y,yaw},old=current[side],mid={x:(old.x+next.x)/2,z:(old.z+next.z)/2};
    if(!supportOn(colliders,id,mid.x,mid.z))return null;
    frames.push({side,from:{...current},to:next,yawStart:fromYaw+delta*i/count,yawEnd:fromYaw+delta*(i+1)/count});
    current[side]=next;
  }
  return {center,id,frames,duration:.48};
}
function turnSample(turn,elapsed,stage,t){
  const phase=clamp(elapsed/turn.duration,0,1)*turn.frames.length,index=Math.min(turn.frames.length-1,Math.floor(phase)),f=turn.frames[index],u=clamp(phase-index,0,1),v=smooth(u),feet={};
  const yaw=lerp(f.yawStart,f.yawEnd,v);
  for(const side of sides){
    const moving=side===f.side,p=moving?mix(f.from[side],f.to,v):f.from[side];
    const footYaw=moving?f.from[side].yaw+angleDelta(f.from[side].yaw,f.to.yaw)*v:f.from[side].yaw;
    feet[side]=footState(p,footYaw,turn.id,!moving||u===0||u===1);feet[side].lift=moving?.045*Math.sin(Math.PI*u):0;
  }
  return {position:turn.center,yaw,feet,pelvis:{x:0,y:stanceDimensions.hipY-.018*Math.sin(Math.PI*u),z:0},handWeight:0,lean:0,supportId:turn.id,stage,t};
}
// A controlled backward lower is literally a proved ascent sampled in
// reverse, including actual contacts. Short descents use ordinary steps;
// impossible or distant ledges use the motor's normal hop/fall.
export function planLower(m,direction,colliders){
  const h=colliders?.find(o=>o.id===m.supportId);if(!h)return null;
  const strength=Math.hypot(direction.x,direction.z);if(strength<.23)return null;
  const dir={x:direction.x/strength,z:direction.z/strength};let exit=Infinity;
  for(const e of h.edges){const d=e.nx*dir.x+e.nz*dir.z;if(d>1e-8)exit=Math.min(exit,(e.offset+bodyRadius-e.nx*m.position.x-e.nz*m.position.z)/d);}
  if(exit<.15||exit>1.17)return null;
  const outer=point(m.position,dir,0,exit+.025),ground=supportOn(colliders,"ground",outer.x,outer.z),drop=m.position.y-ground.y;
  if(drop<.72||drop<1.05&&strength>.65)return null;
  const pos={...outer,y:ground.y},other=colliders.filter(o=>o!==h);
  if(resolveMove(other,m.position,pos,bodyRadius,false)!==pos)return null;
  const back={x:-dir.x,z:-dir.z},yaw=Math.atan2(-back.x,-back.z),feet={};
  for(const side of sides){
    const p=point(pos,back,stanceDimensions.width*(side==="L"?1:-1)),hit=supportOn(colliders,"ground",p.x,p.z);
    if(hullContains(h,p.x,p.z,.045))return null;
    feet[side]={point:{...p,y:hit.y},yaw,lift:0,pitch:0,supportId:"ground"};
  }
  const actor={...m,position:pos,yaw,feet,supportId:"ground",step:null,traversal:null,lastSpeed:0};
  const a=approach(actor,back,colliders);
  if(!a||a.h!==h)return null;
  let ascent=segment(actor,colliders,a,{exactEnd:m.position,maxTravel:1.20});
  if(!ascent&&drop>mantleLimits.maxRise)ascent=climbFromApproach(actor,colliders,a);
  if(!ascent||distance(ascent.end,m.position)>.085||Math.abs(ascent.end.y-m.position.y)>.05)return null;
  // Only exact crown endpoints can be reversed without root snapping.
  if(distance(ascent.end,m.position)>.005)return null;
  const stages=ascent.segments??[ascent],first=stages[0],last=stages.at(-1),fromFeet=Object.fromEntries(sides.map(side=>[side,m.feet[side].point]));
  const enter=turnPlan(colliders,m.position,m.yaw,last.yawEnd,fromFeet,last.feet,h.id);
  const outYaw=Math.atan2(-dir.x,-dir.z),finishFeet=Object.fromEntries(sides.map(side=>{const p=point(pos,dir,stanceDimensions.width*(side==="L"?1:-1));return [side,{...p,y:supportOn(colliders,"ground",p.x,p.z).y}];}));
  const leave=turnPlan(colliders,pos,first.yawStart,outYaw,first.fromFeet,finishFeet,"ground");
  if(!enter||!leave)return null;
  return {kind:"lower",obstacleId:h.id,toSupport:"ground",fromSupport:h.id,start:m.position,end:pos,segments:stages,enter,leave,
    duration:enter.duration+ascent.duration+leave.duration,elapsed:0,lead:last.lead,launchSpeed:0,reverseDuration:ascent.duration};
}

export function handTraversalSample(a,elapsed=a.elapsed){
  const stages=a.segments??[a],lower=a.kind==="lower";
  if(lower){
    if(elapsed<a.enter.duration)return turnSample(a.enter,elapsed,stages.at(-1),1);
    if(elapsed>=a.enter.duration+a.reverseDuration)return turnSample(a.leave,elapsed-a.enter.duration-a.reverseDuration,stages[0],0);
    elapsed=a.reverseDuration-(elapsed-a.enter.duration);
  }
  let age=elapsed,stage=stages.at(-1);
  for(const s of stages){stage=s;if(age<s.duration||s===stages.at(-1))break;age-=s.duration;}
  const t=clamp(age/stage.duration,0,1),pose=sampleMantle(stage,t);
  return {...pose,stage,t};
}

// Palm positions and normals are stored in world space; solve the wrist
// just outside the actual sloped face, not inside the rock.
export function mantleWrist(hand,dir){
  const n=hand.normal??[0,1,0];
  return {x:hand.x+n[0]*palmY-dir.x*palmZ,y:hand.y+n[1]*palmY,z:hand.z+n[2]*palmY-dir.z*palmZ};
}
export function sampleMantle(a,t){
  t=clamp(t,0,1);
  const rise=a.end.y-a.start.y,turn=smooth(t/.23),yaw=a.yawStart+angleDelta(a.yawStart,a.yawEnd)*turn;
  // Reach and spring, pull the torso over the edge, bring the second boot
  // up, then straighten. The feet are not dragged underneath the body.
  const braceEnd=a.climbing?.22:.18,pull=smooth((t-braceEnd)/(a.climbing?.56:.56));
  const approach=mix(a.start,a.brace,smooth(t/braceEnd));
  const p=mix(approach,a.end,pull);
  const preload=Math.min(.12,Math.max(0,rise-.53)*.30),firstLift=Math.max(preload,rise-.18);
  const first=smooth((t-.055)/(a.climbing?.39:.42)),finish=smooth((t-(a.climbing?.45:.47))/(a.climbing?.24:.26));
  p.y=a.start.y+lerp(firstLift*first,rise,finish);
  const tuck=Math.sin(Math.PI*clamp((t-.10)/.81,0,1))**.9;
  const handWeight=smooth(t/.18)*(1-smooth((t-.47)/.21));
  const handCenter=mix(mantleWrist(a.hands.L,a.dir),mantleWrist(a.hands.R,a.dir),.5),handAhead=(handCenter.x-p.x)*a.dir.x+(handCenter.z-p.z)*a.dir.z;
  const leanTarget=clamp(Math.asin(clamp((handAhead-.12)/.35,.10,.93))/.82,.23,1.35);
  const staged=Math.max(a.intermediate?smooth((t-.72)/.28):0,a.fromLedge?1-smooth(t/.20):0);
  const lean=lerp(.38*tuck+.25*staged,leanTarget,handWeight);
  const shoulderHeight=shoulderHeightFor(lean),handHeight=handCenter.y-p.y;
  const hipTarget=clamp(handHeight+.13-shoulderHeight,.16,.45);
  const pelvis={x:(a.lead==="L"?-.012:.012)*Math.sin(Math.PI*2*t),y:lerp(stanceDimensions.hipY-.12*tuck-.075*staged,hipTarget,handWeight),z:-.055*tuck-.025*staged};
  const feet={};
  for(const side of sides){
    const lead=side===a.lead,off=lead?.085:lerp(.23,.08,clamp((rise-.48)/.55,0,1)),land=lead?.60:.84,u=clamp((t-off)/(land-off),0,1);
    if(u<=0){feet[side]=footState(a.fromFeet[side],a.yawStart,a.fromSupport,!a.fromAir);continue;}
    if(u>=1){feet[side]=footState(a.feet[side],a.yawEnd,a.obstacleId,true);continue;}
    const q=point(p,a.dir,stanceDimensions.width*(side==="L"?1:-1),lead?.105:-.105);
    q.y=p.y+(a.climbing?.21:.16)+.09*Math.sin(Math.PI*u);
    const take=smooth(u/.34),place=smooth((u-(a.climbing?.60:.52))/(a.climbing?.40:.48)),boot=mix(mix(a.fromFeet[side],q,take),a.feet[side],place);
    feet[side]=footState(boot,yaw,a.obstacleId,false);
    feet[side].pitch=-.16*Math.sin(Math.PI*u);
  }
  // Hands are on the real surface during the short load-bearing interval.
  // Release before standing tall so the arms never have to stretch.
  return {position:p,yaw,feet,pelvis,handWeight,lean,supportId:t>=.84?a.obstacleId:null};
}

// Check reach before committing, using the same torso offsets and leg
// constraint as the rig. A marginal crown is not advertised as climbable.
function contactFit(a,colliders,h){
  const leg=standingLegReach,arm=armReach;
  for(const t of [.12,.17,.21,.25,.29,.33,.37,.41,.45,.48,.53,.57,.62,.68,.74,.80,.86,1]){
    const p=sampleMantle(a,t),c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const local=q=>{const x=q.x-p.position.x,z=q.z-p.position.z;return {x:x*c-z*s,y:q.y-p.position.y,z:x*s+z*c};};
    let hip=p.pelvis.y;
    for(const side of sides){
      const f=p.feet[side],q=local(f.point),sign=side==="L"?1:-1;
      const hit=a.climbing?climbContact(h,f.point.x,f.point.z,.32):supportOn(colliders,a.obstacleId,f.point.x,f.point.z);
      if(hit&&!f.grounded&&f.point.y<hit.y-.035)return false;
      const horizontal=Math.hypot(q.x-p.pelvis.x-sign*stanceDimensions.width,q.z-p.pelvis.z);
      if(f.grounded&&horizontal>leg+.025)return false;
      hip=Math.min(hip,q.y+stanceDimensions.ankleY+Math.sqrt(Math.max(0,leg*leg-horizontal*horizontal)));
    }
    if(a.climbing){
      const surface=climbContact(h,p.position.x,p.position.z,.01);
      if(surface&&surface.y>p.position.y+hip-.065)return false;
    }
    if(p.handWeight<.96)continue;
    const y=hip+shoulderHeightFor(p.lean);
    const z=p.pelvis.z+shoulderDepthFor(p.lean);
    for(const side of sides){
      const q=local(mantleWrist(a.hands[side],a.dir));
      const x=p.pelvis.x+(side==="L"?shoulderX:-shoulderX);
      if(Math.hypot(q.x-x,q.y-y,q.z-z)>arm+.022)return false;
    }
  }
  return true;
}
