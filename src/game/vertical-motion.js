// Ballistic, hand-assisted and landing contacts. These operate on the
// motor's existing serializable plan; they never own a second clock.
import {v,add,sub,scale,length,distance,dot,mix,other,forward,lateral,absoluteFoot,width,gaitAt,beginHand,shouldProbe,supportedEnd,settleFeet,takeoffFeet} from "./motor-state.js";
import {planAirGrab,probeAirGrab,airGrabLimits,handTraversalSample,isHandTraversal} from "./mantle.js";
import {resolveMove,supportOn,supportBelow,walkingObstacles,resolveAirMove,clearLanding,hullContains,bodyRadius,canCrossInFlight,sweepContact,ceilingLimit,clearUnder} from "./collision.js";
import {surfaceAt,playableExtent,terrainSlope,terrainNormal,steepTerrain,limitTerrainWalk,limitTerrainAir} from "../environment/terrain.js";
import {hullById,nearbyHulls,around} from "./spatial.js";
import {clamp,lerp,smooth,angleDelta} from "../math.js";

export const jumpSettings={velocity:3.85,gravity:10.5,landingTime:.15,buffer:.22,airSteer:3.4};
// A level jump rolls into the next stride; increasing drop/impact
// progressively absorbs velocity and lengthens recovery instead of a binary stun.
export function landingProfile(drop,impact,hop=false){
  const severity=smooth(Math.max(drop/.95,(impact-jumpSettings.velocity)/3.5));
  return {retained:hop?.95:lerp(.96,.05,severity),duration:hop?.075:lerp(.085,.46,severity),severity};
}
// Preserve the existing fall-injury balance when takeoff gets taller.
// A deliberate jump adds more vertical energy than a walk-off fall; the
// extra launch energy alone must not make ordinary landings injure players.
export function landingInjuryImpact(impact,jump){
  return jump?Math.sqrt(Math.max(0,impact*impact-jumpSettings.velocity**2+3.15**2)):impact;
}
// A stepping-stone bound is a reserved short ballistic jump between two
// actual broad crowns. It is not a teleport or an unrestricted snap assist.
export function planStoneHop(m,direction,strength,obstacles){
  if(strength<.54||hullById(obstacles,m.supportId)?.kind!=="stepping")return null;
  const dir=scale(direction,1/Math.max(.001,length(direction))),start=m.position;
  let best=null;
  for(const h of nearbyHulls(obstacles,around(start.x,start.z,1.55))){
    if(h.kind!=="stepping"||h.id===m.supportId)continue;
    const offset=sub(h,start),dist=length(offset),alignment=dot(offset,dir)/Math.max(.001,dist);
    if(dist<.42||dist>1.48||alignment<.77)continue;
    const contact=supportOn(obstacles,h.id,h.x,h.z,true);
    if(!contact||Math.abs(contact.y-start.y)>.23)continue;
    const end={x:h.x,y:contact.y,z:h.z},yaw=Math.atan2(-offset.x,-offset.z),lead=m.next;
    const foot=add(add(end,lateral(yaw,lead,.50)),scale(forward(yaw),.10));
    if(!supportOn(obstacles,h.id,foot.x,foot.z))continue;
    const blockers=obstacles.filter(q=>q.id!==h.id&&q.id!==m.supportId);
    if(sweepContact(blockers,start,end,bodyRadius))continue;
    const duration=clamp(dist/lerp(2.0,2.5,smooth(strength)),.39,.60);
    const vy=(end.y-start.y+.5*jumpSettings.gravity*duration**2)/duration;
    if(vy<1.4||vy>3.6)continue;
    const score=alignment-.16*dist;
    if(!best||score>best.score)best={score,from:m.supportId,id:h.id,end,yaw,duration,vy,lead};
  }
  return best;
}
export function beginStoneHop(m,plan){
  const startFeet=takeoffFeet(m),velocity=scale(sub(plan.end,m.position),1/plan.duration);
  m.velocityY=plan.vy;
  m.traversal={kind:"air",id:++m.traversalSerial,elapsed:0,baseY:m.position.y,fromSupport:m.supportId,
    velocityX:velocity.x,velocityZ:velocity.z,launchSpeed:length(velocity),jump:false,startFeet,hop:plan};
  m.supportId=null;m.supportLost=false;m.step=null;m.walking=true;m.idleTime=0;m.edgeTime=0;m.edgeDir=null;
}
export function beginAir(m,direction,strength,settings,jump=true){
  const from=m.supportId??"ground",startFeet=takeoffFeet(m),s=m.step;
  const desired=strength>.06?scale(direction,gaitAt(strength,settings).speed/Math.max(strength,.001)):v();
  const current=s?scale(s.heading,s.average):m.lastVelocity;
  const velocity=jump?mix(current,desired,strength>.06?.56:.18):current;
  // A deliberate edge departure is a compact hop rather than a frozen
  // step falling out from underneath the character. It retains momentum.
  const dismount=!jump&&from!=="ground"&&strength>.16;
  m.velocityY=jump?jumpSettings.velocity:dismount?.72:0;
  const bound=jump&&strength>.58&&length(velocity)>1.35;
  m.traversal={kind:"air",id:++m.traversalSerial,elapsed:0,baseY:m.position.y,fromSupport:from,
    velocityX:velocity.x,velocityZ:velocity.z,launchSpeed:Math.hypot(velocity.x,velocity.z),jump,dismount,startFeet,...(bound?{bound:true,lead:m.next}:{})};
  m.supportId=null;m.supportLost=false;m.step=null;m.walking=false;m.idleTime=0;m.logTravel=0;
}
// Both renderer and a midair catch use exactly the same boot positions.
export function airbornePose(m,a){
  const duration=a.hop?.duration??(a.dismount?.47:2*jumpSettings.velocity/jumpSettings.gravity),t=clamp(a.elapsed/duration,0,1);
  const take=smooth(t/.14),reach=smooth((t-.70)/.30),arc=Math.sin(Math.PI*t),
    tuck=arc*(1-.70*reach)*(a.dismount?.65:1),speed=clamp(a.launchSpeed/2.6,0,1),feet={};
  for(const side of ["L","R"]){
    const sign=side==="L"?1:-1,lead=(a.hop?.lead??a.lead??m.next)===side?1:-1,start=a.startFeet?.[side]??{x:sign*width,y:0,z:0};
    feet[side]=a.hop||a.bound?{x:lerp(start.x,sign*width*(a.hop?.52:1),take),y:lerp(start.y,lead>0?.15*tuck:.24*tuck+.075*reach,take),
      z:lerp(start.z,-lead*(.13+.055*arc)-.025*arc,take)}:
      {x:lerp(start.x,sign*(width+.013*tuck),take),y:lerp(start.y,.155*tuck+.036*lead*tuck+.020*arc,take),
      z:lerp(start.z,-lead*(.09+.045*speed)*tuck-.027*speed*arc,take)};
  }
  return {t,take,reach,arc,tuck,speed,feet};
}
export function airContacts(m,a){
  const {feet}=airbornePose(m,a),c=Math.cos(m.yaw),s=Math.sin(m.yaw);
  return Object.fromEntries(Object.entries(feet).map(([side,f])=>[side,{point:{x:m.position.x+f.x*c+f.z*s,y:m.position.y+f.y,z:m.position.z-f.x*s+f.z*c},yaw:m.yaw,lift:0,pitch:0}]));
}
// A terrain slide is the contact phase of the existing airborne traversal,
// not another movement controller. Sample actual world-space boot contacts
// for both the local rig and a delayed multiplayer presentation.
export function slopeSlidePose(m,a){
  const slide=a.slopeSlide,elapsed=Math.max(0,a.elapsed-slide.startElapsed),
    weight=smooth(elapsed/.13),[sx,sz]=terrainSlope(m.position.x,m.position.z),
    grade=clamp(Math.hypot(sx,sz),.45,2.5),speed=clamp(grade*1.18,.7,2.5),
    heading=Math.hypot(sx,sz)>.001?{x:-sx/Math.hypot(sx,sz),z:-sz/Math.hypot(sx,sz)}:forward(m.yaw);
  const feet={},c=Math.cos(m.yaw),s=Math.sin(m.yaw),phase=elapsed*8,along=1/Math.sqrt(1+grade*grade);
  for(const side of ["L","R"]){
    const sign=side==="L"?1:-1,lead=side===slide.lead,start=slide.startFeet[side]??{x:sign*width,y:0,z:0};
    // A staggered, shoulder-width brace; the leading boot tracks ahead
    // while the trailing foot scrapes, without alternating walk strides.
    const x=lerp(start.x,sign*(width+.032),weight),
      // Keep the fore/aft stance measured along the hillside rather
      // than stretched horizontally across a near-vertical bank.
      z=lerp(start.z,((lead?-.125:.075)+Math.sin(phase+sign*.8)*.012)*along,weight),
      p={x:m.position.x+x*c+z*s,z:m.position.z-x*s+z*c};
    const y=surfaceAt(p.x,p.z).y,n=terrainNormal(p.x,p.z),
      normal=[n[0]*weight,lerp(1,n[1],weight),n[2]*weight],norm=Math.hypot(...normal)||1;
    const lift=Math.max(0,(start.y+m.position.y-y)*(1-weight));
    feet[side]={point:{...p,y},supportId:"ground",lift:lift<.002?0:lift,
      pitch:0,yaw:m.yaw,grounded:weight>.95&&lift<.002,normal:normal.map(n=>n/norm),ankleOnNormal:true};
  }
  const steepness=smooth((grade-.88)/1.35);
  // The upper body may lean uphill on a gentle scrape, but has to lean
  // away from the face of a cliff to keep the oversized head in free air.
  const body={crouch:.105+.065*clamp(grade/1.7,.34,1),
    pelvisZ:lerp(.025,-.065,steepness),spine:lerp(.27,-.34,steepness),
    chest:lerp(.09,-.13,steepness),head:lerp(-.16,.18,steepness)};
  return {feet,weight,grade,speed,heading,phase,body};
}
export function beginGroundSlide(m,entry){
  const startFeet=takeoffFeet(m),speed=clamp(m.lastSpeed??0,.65,1.40),id=++m.traversalSerial;
  m.traversal={kind:"air",id,elapsed:0,baseY:m.position.y,fromSupport:"ground",
    velocityX:0,velocityZ:0,launchSpeed:speed,jump:false,startFeet,sliding:true,
    slopeSlide:{startElapsed:0,startFeet,lead:m.next,speed,entry}};
  m.step=null;m.supportId=null;m.walking=false;m.supportLost=false;m.edgeTime=0;m.edgeDir=null;
  m.velocityY=0;m.logTravel=0;m.idleTime=0;
}
function beginSlopeSlide(m,a,support){
  const startFeet=airbornePose(m,a).feet;
  m.position.y=support.y;
  const slide={startElapsed:a.elapsed,startFeet,lead:a.lead??m.next,speed:clamp(Math.hypot(a.velocityX,a.velocityZ),.7,2.5)};
  // New plan identity publishes the transition to remote playout. The
  // display phase derives from authoritative elapsed time thereafter.
  m.traversal={...a,slopeSlide:slide,sliding:true,crossingId:null,velocityX:0,velocityZ:0};
  m.velocityY=Math.max(-3,m.velocityY);
}
function finishSlopeSlide(m,a,view,obstacles){
  const support=supportOn(obstacles,"ground",m.position.x,m.position.z);
  m.position.y=support.y;
  const contacts=slopeSlidePose(m,a).feet;
  m.supportId="ground";m.velocityY=0;settleFeet(m,obstacles);
  // Retain the final stagger and actual sole contacts instead of snapping
  // to parallel feet. A trailing boot still on the cliff uses safe footing.
  for(const side of ["L","R"]){
    const f=contacts[side];if(Math.abs(f.point.y-support.y)<.18&&!steepTerrain(f.point.x,f.point.z))
      m.feet[side]={point:f.point,supportId:"ground",yaw:m.yaw,lift:0,pitch:0,heel:0,grounded:true};
  }
  const speed=a.slopeSlide.speed,heading=forward(m.yaw),impact=Math.min(3,Math.max(.8,speed*.85));
  m.traversal={kind:"landing",id:a.id,elapsed:0,impact,velocityX:heading.x*speed,velocityZ:heading.z*speed,
    launchSpeed:a.launchSpeed,baseY:support.y,jump:a.jump,slideExit:true,retained:.30,duration:.27,severity:.25};
  view?.footfall?.(m.position,heading,impact,"ground",{drop:0});
}
function advanceSlopeSlide(m,a,dt,view,obstacles){
  a.elapsed+=dt;
  const slide=a.slopeSlide,start=m.position,[sx,sz]=terrainSlope(start.x,start.z),grade=Math.hypot(sx,sz);
  // Once committed, a slightly lower exit threshold prevents a lip
  // or signed relief zero-crossing from alternating slide and landing.
  if(steepTerrain(start.x,start.z))slide.entry=null;
  if(grade<.70&&!slide.entry){
    finishSlopeSlide(m,a,view,obstacles);view?.traverse?.(dt,m,m.traversal,obstacles);return true;
  }
  const heading=slide.entry?scale(sub(slide.entry,start),1/Math.max(.001,distance(slide.entry,start))):{x:-sx/grade,z:-sz/grade};
  const speed=slide.speed=lerp(slide.speed,slide.entry?.94:clamp(grade*1.18,.7,2.5),1-Math.exp(-dt/.09));
  m.yaw+=clamp(angleDelta(m.yaw,Math.atan2(-heading.x,-heading.z)),-dt*8,dt*8);
  const step=slide.entry?Math.min(speed*dt,distance(slide.entry,start)):speed*dt,
    wanted={x:start.x+heading.x*step,z:start.z+heading.z*step,y:start.y},
    bottom=Math.min(start.y,surfaceAt(wanted.x,wanted.z).y),
    end=resolveMove(obstacles,start,wanted,bodyRadius,true,h=>!h.surface||bottom<h.maxY+.014);
  const height=surfaceAt(end.x,end.z).y;
  if(distance(start,end)<1e-5||height>start.y+.025){
    // A real obstacle may interrupt the scrape. Never push through it or
    // trap the traversal in an endless slide against the same tree.
    finishSlopeSlide(m,a,view,obstacles);
  }else{
    m.position={x:end.x,y:height,z:end.z};
    m.velocityY=Math.max(-3,Math.min(0,(height-start.y)/dt));
    if(!slide.entry&&Math.hypot(...terrainSlope(end.x,end.z))<.70)finishSlopeSlide(m,a,view,obstacles);
  }
  view?.traverse?.(dt,m,m.traversal,obstacles);return true;
}
// A soft running touchdown plants one boot ahead and keeps the other
// airborne. Its actual world contact and lift feed the next ordinary
// stride (or the next buffered jump); no second presentation-only gait.
function beginBoundLanding(m,a,obstacles,lead=m.next){
  const tail=other(lead),heading=forward(m.yaw);
  const front=add(absoluteFoot(m.position,m.yaw,lead),scale(heading,.13));
  const rear=add(absoluteFoot(m.position,m.yaw,tail),scale(heading,-.13));
  const frontSupport=supportOn(obstacles,m.supportId,front.x,front.z);
  const rearSupport=supportOn(obstacles,m.supportId,rear.x,rear.z);
  if(!frontSupport||!rearSupport||Math.abs(frontSupport.y-m.position.y)>.12||Math.abs(rearSupport.y-m.position.y)>.12)return false;
  m.feet[lead]={point:{...front,y:frontSupport.y},supportId:m.supportId,yaw:m.yaw,lift:0,pitch:0,heel:0,grounded:true};
  m.feet[tail]={point:{...rear,y:rearSupport.y},supportId:m.supportId,yaw:m.yaw,lift:.075,pitch:0,heel:0,grounded:false};
  a.lead=lead;a.bound=true;
  return true;
}
function advanceBoundTrail(m,a,t,obstacles){
  const tail=other(a.lead),f=m.feet[tail],point=add(absoluteFoot(m.position,m.yaw,tail),scale(forward(m.yaw),lerp(-.13,-.035,smooth(t))));
  const contact=supportOn(obstacles,m.supportId,point.x,point.z);
  if(contact&&Math.abs(contact.y-m.position.y)<.15){
    f.point={...point,y:contact.y};f.lift=.075+.025*Math.sin(Math.PI*t);f.grounded=false;
  }
}
export function advanceVerticalTraversal(m,dt,direction,strength,settings,view,obstacles,automatic=false){
  const a=m.traversal;
  if(isHandTraversal(a)){
    a.elapsed=Math.min(a.duration,a.elapsed+dt);
    const pose=handTraversalSample(a);
    m.position=pose.position;m.yaw=pose.yaw;m.supportId=pose.supportId;
    view?.traverse?.(dt,m,a,obstacles);
    if(a.elapsed>=a.duration){
      for(const side of ["L","R"])m.feet[side]={...pose.feet[side],heel:0};
      m.supportId=a.toSupport??a.obstacleId;m.traversal=null;m.velocityY=0;m.idleTime=0;
      const facing=forward(m.yaw),resume=strength>.12&&dot(facing,direction)/Math.max(strength,.001)>.65;
      m.lastSpeed=resume?Math.min(.95,gaitAt(strength,settings).speed*.65):0;
      m.lastTurn=m.lastFlight=0;m.lastEnergy=resume?.42:0;m.lastVelocity=scale(facing,m.lastSpeed);m.walking=resume;
      m.next=a.lead==="L"?"R":"L";
    }
    return true;
  }
  if(a.slopeSlide)return advanceSlopeSlide(m,a,dt,view,obstacles);
  if(a.kind==="landing"){
    const duration=a.duration??jumpSettings.landingTime,step=Math.min(dt,Math.max(0,duration-a.elapsed));
    a.elapsed+=step;
    const dir=length(direction)>0?scale(direction,1/length(direction)):v(),velocity=v(a.velocityX,a.velocityZ);
    const aligned=strength>.10&&dot(velocity,dir)>.05;
    if(aligned&&step>0){
      const speed=length(velocity),amount=Math.min(speed*step*(a.retained??.82),Math.max(0,.19-(a.travel??0)));
      if(amount>0){
        const start=m.position,wanted=add(start,scale(velocity,amount/speed));
        let end=resolveMove(walkingObstacles(obstacles,m.supportId),start,wanted,bodyRadius,false);
        if(m.supportId!=="ground")end=supportedEnd(obstacles,m.supportId,start,end);else end=limitTerrainWalk(start,end);
        const contact=supportOn(obstacles,m.supportId,end.x,end.z,true);
        if(contact){a.travel=(a.travel??0)+distance(start,end);m.position={x:end.x,y:contact.y,z:end.z};}
      }
    }
    if(a.bound&&aligned)advanceBoundTrail(m,a,clamp(a.elapsed/duration,0,1),obstacles);
    view?.traverse?.(dt,m,a,obstacles);
    if(a.elapsed>=duration-1e-8){
      m.traversal=null;m.idleTime=0;m.walking=aligned;m.lastTurn=0;
      m.lastFlight=aligned&&a.bound?gaitAt(strength,settings).flight*(a.retained??.82):0;
      m.lastVelocity=aligned?scale(velocity,a.retained??.82):v();m.lastSpeed=length(m.lastVelocity);
      m.lastEnergy=aligned?clamp(m.lastSpeed/1.4,.25,1.15):0;
      m.pace=Math.min(m.pace,lerp(.28,1,a.retained??.82));
      if(a.lead)m.next=other(a.lead);
      // A buffered jump is still handled by the normal entry path next tick.
      if(!aligned&&!a.slideExit)settleFeet(m,obstacles);
    }
    return true;
  }
  if(a.hop){
    const h=a.hop,step=Math.min(dt,h.duration-a.elapsed);
    a.elapsed+=step;
    const old=m.position,vy=m.velocityY;m.velocityY-=jumpSettings.gravity*step;
    const end={x:old.x+a.velocityX*step,y:old.y+vy*step-.5*jumpSettings.gravity*step**2,z:old.z+a.velocityZ*step};
    m.yaw+=clamp(angleDelta(m.yaw,h.yaw),-step*10,step*10);
    m.position=end;
    if(a.elapsed>=h.duration-1e-8){
      const contact=supportOn(obstacles,h.id,end.x,end.z,true);
      if(contact){
        m.position.y=contact.y;m.supportId=contact.id;m.velocityY=0;settleFeet(m,obstacles);
        const f=m.feet[h.lead],point=add(add(m.position,lateral(m.yaw,h.lead,.50)),scale(forward(m.yaw),.10));
        const foot=supportOn(obstacles,h.id,point.x,point.z);
        if(foot)Object.assign(f,{point:{...point,y:foot.y},supportId:h.id});
        const impact=-vy+jumpSettings.gravity*step;
        m.traversal={kind:"landing",id:a.id,elapsed:0,impact,velocityX:a.velocityX,velocityZ:a.velocityZ,launchSpeed:a.launchSpeed,baseY:contact.y,jump:false,hop:true,lead:h.lead,...landingProfile(a.baseY-contact.y,impact,true)};
        view?.footfall?.(m.position,forward(m.yaw),impact,h.id,{drop:Math.max(0,a.baseY-contact.y)});
      }else{a.hop=null;a.jump=false;}
    }
    view?.traverse?.(dt,m,m.traversal,obstacles);return true;
  }
  a.elapsed+=dt;
  const desired=strength>.06?scale(direction,gaitAt(strength,settings).speed/Math.max(strength,.001)):v(a.velocityX*.76,a.velocityZ*.76);
  // Commit briefly while above a solid footprint. Changing directions
  // here could make the reserved physical touchdown impossible.
  const blend=a.crossingId||a.sliding?0:1-Math.exp(-dt*jumpSettings.airSteer);
  a.velocityX=lerp(a.velocityX,desired.x,blend);a.velocityZ=lerp(a.velocityZ,desired.z,blend);
  if(strength>.06){
    const wanted=Math.atan2(-direction.x,-direction.z);
    m.yaw+=clamp(angleDelta(m.yaw,wanted),-dt*6,dt*6);
  }
  const old={...m.position},vy=m.velocityY;
  m.velocityY-=jumpSettings.gravity*dt;
  const end={x:clamp(old.x+a.velocityX*dt,-playableExtent,playableExtent),y:old.y+vy*dt-.5*jumpSettings.gravity*dt*dt,z:clamp(old.z+a.velocityZ*dt,-playableExtent,playableExtent)};
  const ceiling=ceilingLimit(obstacles,old,end);
  if(ceiling<end.y){end.y=ceiling;m.velocityY=Math.min(0,m.velocityY);}
  // Only ignore the prop we actually launched from until leaving its hull.
  // After completely leaving a launch surface, it is a real obstacle
  // again. An intentional turn back can re-grab it, but not immediately
  // on takeoff or while still inside its expanded footprint.
  const source=hullById(obstacles,a.fromSupport);
  if(source&&!a.sourceCleared&&!hullContains(source,old.x,old.z,bodyRadius+airGrabLimits.sourceMargin))a.sourceCleared=true;
  const solids=walkingObstacles(obstacles,a.sourceCleared?null:a.fromSupport),blocked=[],crossings=[];
  if(a.crossingId&&!solids?.some(h=>h.id===a.crossingId&&hullContains(h,old.x,old.z,bodyRadius)))a.crossingId=null;
  for(const h of solids??[]){
    if(!h.surface||h.id===a.crossingId||Math.min(old.y,end.y)<h.maxY+.014||
      hullContains(h,old.x,old.z,bodyRadius)||!hullContains(h,end.x,end.z,bodyRadius))continue;
    if(canCrossInFlight(h,solids,old,a.velocityX,a.velocityZ,vy,jumpSettings.gravity))crossings.push(h);
    else blocked.push(h.id);
  }
  m.position=limitTerrainAir(old,resolveAirMove(solids,old,end,a.crossingId,blocked));
  for(const h of crossings)if(hullContains(h,m.position.x,m.position.z,bodyRadius)){a.crossingId=h.id;break;}
  if(Math.hypot(m.position.x-end.x,m.position.z-end.z)>1e-5){
    a.velocityX=(m.position.x-old.x)/dt;a.velocityZ=(m.position.z-old.z)/dt;
  }
  // Deliberate airborne approaches include a jump, a gap between
  // elevated supports, or a controlled fall/dismount. Let the actual
  // ballistic jump win when it can still clear the crown, but permit a
  // reachable catch on descent or when the exposed ledge is too high.
  if(automatic&&a.elapsed>.055&&strength>(a.jump?airGrabLimits.minInput:airGrabLimits.fallInput)&&
    m.velocityY>=-airGrabLimits.maxFallSpeed&&!a.crossingId){
    const dir=scale(direction,1/strength),probe=add(m.position,scale(dir,airGrabLimits.probe)),wanted=Math.atan2(-dir.x,-dir.z);
    if(shouldProbe(m,solids,probe,wanted,true)){
      const face=probeAirGrab(m,direction,obstacles),apex=m.position.y+Math.max(0,m.velocityY)**2/(2*jumpSettings.gravity);
      if(face&&(face.h.maxY>apex+.015||m.velocityY<=0&&face.h.maxY>m.position.y+.10)){
        const plan=planAirGrab(m,direction,obstacles,airContacts(m,a),face);
        if(plan){
          beginHand(m,plan);view?.traverse?.(dt,m,m.traversal,obstacles);return true;
        }
      }
    }
  }
  if(m.velocityY<=0){
    // If a curved crown loses its stable landing area at the very edge,
    // slide away at a bounded rate while still airborne. Never snap the
    // actor sideways to the outer envelope on the touchdown frame.
    const obstructing=(obstacles??[]).filter(h=>h.id&&hullContains(h,m.position.x,m.position.z,bodyRadius)&&
      !clearUnder(h,m.position.y)&&m.position.y<=h.maxY+.035&&!supportOn(obstacles,h.id,m.position.x,m.position.z,true));
    if(obstructing.length){
      const clear=clearLanding(obstructing,{...m.position,y:m.position.y-.04},"ground"),dx=clear.x-m.position.x,dz=clear.z-m.position.z,
        distance=Math.hypot(dx,dz),maxStep=dt*3.2;
      if(distance>1e-5){
        const step=Math.min(distance,maxStep);
        m.position.x+=dx/distance*step;m.position.z+=dz/distance*step;
        m.position.y=Math.max(m.position.y,old.y);
        a.velocityX=dx/distance*3.2;a.velocityZ=dz/distance*3.2;
        m.velocityY=Math.max(m.velocityY,-1.1);a.crossingId=null;a.sliding=true;
        view?.traverse?.(dt,m,a,obstacles);return true;
      }
    }
    a.sliding=false;
    let support=supportBelow(obstacles,m.position.x,m.position.z,old.y+.045,true);
    const ground=supportOn(obstacles,"ground",m.position.x,m.position.z);
    if(!support&&m.position.y<=ground.y)support=ground;
    if(support&&m.position.y<=support.y){
      // Contact on an actual too-steep terrain bank starts the
      // continuous rooted scrape, rather than replaying the jump pose.
      if(support.id==="ground"&&steepTerrain(m.position.x,m.position.z)){
        beginSlopeSlide(m,a,support);
        view?.traverse?.(dt,m,m.traversal,obstacles);return true;
      }
      const impact=-m.velocityY,clear=clearLanding(obstacles,{...m.position,y:support.y},support.id);
      const correction=Math.hypot(clear.x-m.position.x,clear.z-m.position.z);
      if(correction>dt*3.2){
        a.velocityX=(clear.x-m.position.x)/correction*3.2;a.velocityZ=(clear.z-m.position.z)/correction*3.2;
        m.position.x+=a.velocityX*dt;m.position.z+=a.velocityZ*dt;m.position.y=old.y;
        m.velocityY=Math.max(m.velocityY,-1.1);a.sliding=true;a.crossingId=null;
        view?.traverse?.(dt,m,a,obstacles);return true;
      }
      if(correction>1e-6){m.position.x=clear.x;m.position.z=clear.z;support=supportOn(obstacles,"ground",clear.x,clear.z);}

      m.position.y=support.y;m.supportId=support.id;m.velocityY=0;settleFeet(m,obstacles);
      m.traversal={kind:"landing",id:a.id,elapsed:0,impact,velocityX:a.velocityX,velocityZ:a.velocityZ,
        launchSpeed:a.launchSpeed,baseY:support.y,jump:a.jump,...landingProfile(Math.max(0,a.baseY-support.y),impact)};
      const landing=m.traversal,velocity=v(a.velocityX,a.velocityZ);
      if(a.bound&&landing.retained>.75&&strength>.58&&length(velocity)>1.15&&dot(velocity,direction)/Math.max(.001,strength*length(velocity))>.72){
        beginBoundLanding(m,landing,obstacles,a.lead);
      }
      view?.footfall?.(m.position,forward(m.yaw),impact,support.id,{drop:Math.max(0,a.baseY-support.y)});
      view?.traverse?.(dt,m,m.traversal,obstacles);return true;
    }
  }
  view?.traverse?.(dt,m,a,obstacles);return true;
}
