import {insidePlayable} from "./spaces.js";
// Shared locomotion entry point. The motor arbitrates reservations and
// owns time advancement; specialized traversal modules operate on the
// same plain state and existing pose/footfall callbacks.
export {stanceDimensions} from "./stance.js";
import {v,add,sub,scale,length,distance,dot,mix,cubic,other,walkDefaults,gaitAt,width,forward,lateral,absoluteFoot,logSupport,footPivot,beginHand,shouldProbe,supportedEnd} from "./motor-state.js";
export {createMotion,walkDefaults,gaitAt,logSupport} from "./motor-state.js";
import {jumpSettings,beginAir,airContacts,planStoneHop,beginStoneHop,beginGroundSlide,advanceVerticalTraversal} from "./vertical-motion.js";
export {jumpSettings,landingProfile,landingInjuryImpact,airbornePose,slopeSlidePose} from "./vertical-motion.js";
import {advanceRope,releaseRope} from "./rope-motion.js";
export {beginRopeTraversal,ropeTangent,ropeVerticalDrive,sampleRopeMotion,ropeBalanceFoot,ropeSpanHand,ropeSpanFoot,ropeWallFoot} from "./rope-motion.js";
import {planLowStep,sampleLowStep} from "./low-step.js";
import {planHandTraversal,planAirGrab,canQueueTraversalJump,planLower,handTraversalSample,isHandTraversal} from "./mantle.js";
export {planMantle,planHandTraversal,isHandTraversal} from "./mantle.js";
import {nearRock,resolveMove,supportOn,walkingObstacles,bodyRadius,sweepContact} from "./collision.js";
import {surfaceAt,groundSurface,groundNormal,localGroundProfile,terrainSlope,reliefAt,steepTerrain,limitTerrainWalk} from "../environment/terrain.js";
import {clamp,lerp,smooth,angleDelta} from "../math.js";

// Narrow support gets progressively more arm balance as the stride speeds up.
// A stationary actor can relax without turning the pose into a T-pose.
export const logArmBalance=(speed,travel=1.05)=>smooth(clamp(speed/1.10,0,1))*(.16+.84*smooth(travel/1.05));
export const slopeRun={downhill:.30,uphill:.16,build:.60,release:.38};
// A gentle downhill calls for only a small change in arm swing. The
// slope and accumulated speed contribute separately; the full pose is
// reserved for a fast run on a genuinely steep descent.
export function downhillArmBalance(grade,momentum,strength){
  const demand=.62*clamp(momentum/slopeRun.downhill,0,1)+.38*clamp(-grade/.23,0,1);
  return smooth((demand-.055)/.945)*smooth((strength-.67)/.31);
}
// A bounded, continuously accumulating speed bonus only while actively
// running with the actual grade. Turns, stops, carries and traversal shed it.
export function updateSlopeMomentum(m,dt,direction,strength,faceOnly,carrying,obstacles){
  const aligned=strength>.06?dot(forward(m.yaw),direction)/Math.max(.001,length(direction)):0;
  let target=0,grade=0;
  if(!faceOnly&&m.supportId==="ground"&&!m.traversal&&!m.step?.lowStep&&!m.step?.pivot&&carrying!=="pot"&&strength>.66&&aligned>.70&&(m.lastSpeed>.9||(m.step?.average??0)>.9)){
    const [sx,sz]=localGroundProfile(obstacles,m.position.x,m.position.z)?(()=>{const [nx,ny,nz]=groundNormal(obstacles,m.position.x,m.position.z);return [-nx/ny,-nz/ny];})():terrainSlope(m.position.x,m.position.z);
    grade=(sx*direction.x+sz*direction.z)/Math.max(.001,length(direction));
    target=clamp(-grade*1.65,-slopeRun.uphill,slopeRun.downhill)*smooth((m.pace-.58)/.38);
  }
  const prior=m.slopeMomentum??0,rate=target>prior&&target>0?slopeRun.build:slopeRun.release;
  m.slopeMomentum=lerp(prior,target,1-Math.exp(-dt/rate));
  m.runGrade=grade;return m.slopeMomentum;
}
// The existing support sampler owns the safe edge. A weak or brief nudge
// cannot send the actor off it; holding toward the same edge commits.
// A strong, sustained downhill push can commit to a slide rather than
// requiring a jump. Weak nudges, uphill motion and glancing along the rim
// retain the previous edge guard.
function downhillEntry(start,dir){
  if(Math.abs(reliefAt(start.x,start.z))<.045&&Math.abs(reliefAt(start.x+dir.x*.33,start.z+dir.z*.33))<.045)return null;
  for(const d of [.09,.17,.25,.33]){
    const p={x:start.x+dir.x*d,z:start.z+dir.z*d};
    if(!steepTerrain(p.x,p.z))continue;
    const [sx,sz]=terrainSlope(p.x,p.z),grade=Math.hypot(sx,sz);
    if(grade>.83&&(-sx*dir.x-sz*dir.z)/grade>.65&&surfaceAt(p.x,p.z).y<start.y-.025)return p;
  }
  return null;
}
function updateEdgeIntent(m,dt,direction,strength,faceOnly,obstacles){
  const dir=strength>.06?scale(direction,1/Math.max(.001,length(direction))):null;
  const grounded=m.supportId==="ground",edge=dir&&!faceOnly&&!m.traversal&&!m.step?.lowStep&&!m.step?.pivot&&
    (grounded?strength>=.70&&downhillEntry(m.position,dir):
      m.supportId&&strength>=.46&&!supportOn(obstacles,m.supportId,m.position.x+dir.x*.48,m.position.z+dir.z*.48,true));
  if(edge){
    m.edgeTime=m.edgeDir&&dot(m.edgeDir,dir)>.84?(m.edgeTime??0)+dt:dt;
    m.edgeDir=dir;
  }else{m.edgeTime=0;m.edgeDir=null;}
}
function edgeCommitted(m,strength){return (m.edgeTime??0)>=lerp(.17,.12,smooth((strength-.46)/.54));}
// A fast reversal reserves one short, collision-checked braking stride.
// The character turns sideways WHILE both boots slide, then completes
// the turn around one planted boot. The angular curve spans both phases.
export function sampleRunPivot(s,t,obstacles){
  const p=s.pivot,brake=clamp(t/p.brake,0,1),turn=clamp((t-p.brake)/(1-p.brake),0,1);
  const slide=1-(1-brake)**2,arc=smooth(turn);
  // Ease into the sideways orientation early in the skid, and ease out
  // of it on the planted boot. No stop-and-spin or angular snap.
  const yaw=s.yawStart+p.angle*(.5*smooth(brake**.65)+.5*arc);
  const pivotOffset=a=>add(lateral(a,s.support,.70),scale(forward(a),.045));
  const push=.045*clamp((turn-.68)/.32,0,1)**2,offset=pivotOffset(yaw);
  // Blend in the same pivot-radius correction before planting. Both
  // phases meet at the same position and sideways orientation.
  const position=t<=p.brake?add(mix(s.start,p.skidEnd,slide),scale(sub(pivotOffset(p.skidYaw??s.yawStart+p.angle*.5),offset),smooth(brake))):
    add(sub(p.anchor,offset),scale(forward(yaw),push));
  position.y=groundSurface(obstacles,position.x,position.z).y;
  const feet={};
  for(const side of ["L","R"]){
    const lead=side===s.support,old=p.feet[side],stance=lead?.70:.86;
    let point;
    if(t>=p.brake&&lead)point={...p.anchor};
    else if(t<=p.brake){
      const delta=sub(old.point,s.start),c=Math.cos(s.yawStart),sn=Math.sin(s.yawStart);
      const x=lerp(delta.x*c-delta.z*sn,(side==="L"?1:-1)*width*stance,slide);
      const f=lerp(-delta.x*sn-delta.z*c,lead?.045:-.075,slide);
      // Turn the braced stance with the hips as it slides. Do not lerp
      // each boot across the opposite leg in world space.
      point=add(add(position,v(x*Math.cos(yaw),-x*Math.sin(yaw))),scale(forward(yaw),f));
    }else point=add(absoluteFoot(position,yaw,side,stance),scale(forward(yaw),lerp(-.075,.10,arc)));
    point.y=groundSurface(obstacles,point.x,point.z).y;
    const lift=t<=p.brake?lerp(old.lift??0,0,slide):lead?0:.075*Math.sin(Math.PI*turn)**2;
    feet[side]={point,yaw:t<=p.brake?yaw+angleDelta(s.yawStart,old.yaw)*(1-smooth(brake)):yaw,
      lift,pitch:t<=p.brake?lerp(old.pitch??0,0,slide):lead?0:.08*Math.sin(turn*Math.PI*2),
      supportId:"ground",grounded:lift<.003};
  }
  return {position,yaw,feet,brake,turn};
}
function planRunPivot(m,change,obstacles){
  const speed=m.lastSpeed,heading=length(m.lastVelocity)>.01?scale(m.lastVelocity,1/length(m.lastVelocity)):forward(m.yaw);
  const start={...m.position},support=other(m.next),swing=m.next,
    angle=Math.abs(change)>Math.PI-.025?(support==="L"?1:-1)*Math.PI:change;
  if(steepTerrain(start.x,start.z))return null;
  const brake=.50,skidYaw=m.yaw+angle*.5;
  for(const distance of [clamp(speed*.09,.13,.28),.10]){
    const skidEnd=add(start,scale(heading,distance)),anchor=add(absoluteFoot(skidEnd,skidYaw,support,.70),scale(forward(skidYaw),.045));
    const feet=structuredClone(m.feet);
    for(const f of Object.values(feet))if(f.heel){const contact=footPivot(f.point,f.yaw,f.heel);f.point={...contact.point,y:groundSurface(obstacles,contact.point.x,contact.point.z).y};f.lift=contact.lift;f.pitch=f.heel;}
    const s={start,yawStart:m.yaw,yawEnd:m.yaw+angle,support,swing,elapsed:0,duration:.36+Math.min(.045,speed*.01),
      heading,average:speed,turnOnly:true,braking:true,flight:0,settling:false,
      pivot:{skidEnd,skidYaw,anchor,angle,brake,feet,speed}};
    // Check the curved body path and both boot paths once at reservation.
    // Failed reservations fall back to the ordinary guarded turn.
    let previous=sampleRunPivot(s,0,obstacles),valid=true;
    for(let i=1;i<=16;i++){
      const q=sampleRunPivot(s,i/16,obstacles);
      if(!insidePlayable(q.position)||
        steepTerrain(q.position.x,q.position.z)||limitTerrainWalk(previous.position,q.position)!==q.position||
        sweepContact(obstacles,previous.position,q.position,bodyRadius)||
        ["L","R"].some(side=>{const f=q.feet[side].point;return steepTerrain(f.x,f.z)||Math.abs(f.y-q.position.y)>.12||
          sweepContact(obstacles,previous.feet[side].point,f,.065);})) {valid=false;break;}
      previous=q;
    }
    if(valid){s.end=previous.position;s.goal=previous.feet[swing].point;return s;}
  }
  return null;
}
function begin(m,direction,strength,faceOnly,settings,obstacles,carrying,lowStepAllowed,automatic=false,guard=automatic){
  const allObstacles=obstacles;obstacles=walkingObstacles(obstacles,m.supportId);
  const {yaw,feet,lastSpeed,lastVelocity,lastTurn,lastFlight,lastEnergy,idleShift}=m;
  const targetYaw=strength===0?yaw:Math.atan2(-direction.x,-direction.z);
  const stopping=strength===0||(faceOnly&&Math.abs(angleDelta(yaw,targetYaw))<.075),first=!m.walking,start={...m.position};
  if(stopping&&!m.walking)return;
  const desired=stopping?yaw:targetYaw,change=angleDelta(yaw,desired);
  if(!faceOnly&&!stopping&&lowStepAllowed&&carrying!=="pot"&&m.supportId==="ground"&&lastSpeed>1.70&&lastFlight>.35&&length(direction)>.36&&Math.abs(change)>2.52){
    const pivot=planRunPivot(m,change,obstacles);
    if(pivot){m.step=pivot;m.walking=true;m.idleTime=0;m.slopeMomentum=0;m.autoProbe=null;return;}
  }
  // Continuing movement steers through successive planted strides. Reserve
  // the brake/pivot for an actual reversal, stop, or explicit face command.
  // A keyboard diagonal is exactly 45°, and must never become a stop.
  const steering=!stopping&&!faceOnly&&m.supportId==="ground"&&m.walking&&lastSpeed>.25&&Math.abs(change)<=Math.PI*.60;
  const braking=lastSpeed>1.65&&(stopping||(!steering&&Math.abs(change)>Math.PI/4)),settling=stopping&&!braking;
  const swing=m.next,support=other(swing),gait=gaitAt(Math.max(.06,strength),settings);
  const log=logSupport(m,allObstacles),raised=m.supportId&&m.supportId!=="ground",canLeave=!guard||!raised||edgeCommitted(m,length(direction)),stance=log?(settling?.68:.34):1;
  if(!log)m.logTravel=0;
  const momentum=log||stopping||faceOnly||Math.abs(change)>.55?0:(m.slopeMomentum??0);
  if(log){gait.speed=Math.min(gait.speed,1.18);gait.stride=Math.min(gait.stride,.24);gait.flight=0;gait.height=Math.min(gait.height,.047);gait.energy=Math.min(gait.energy,.78);}
  else{gait.speed*=1+momentum;gait.stride*=1+Math.max(0,momentum)*.12;}
  const balance=log?0:momentum>0?downhillArmBalance(m.runGrade??0,momentum,strength):0;
  let end,yawEnd=yaw,goal,stepDistance=0,turnOnly=false,flight=gait.flight,energy=gait.energy;
  if(settling){
    yawEnd=feet[support].yaw;end=sub(feet[support].point,lateral(yawEnd,support,stance));goal=absoluteFoot(end,yawEnd,swing,stance);flight=0;energy=0;
    if(log&&(!supportOn(allObstacles,m.supportId,end.x,end.z,true)||!supportOn(allObstacles,m.supportId,goal.x,goal.z))){
      end=sub(feet[support].point,lateral(yawEnd,support,.34));goal=absoluteFoot(end,yawEnd,swing,.34);
    }
  }else{
    const limit=braking?Math.PI/6:steering?.56:Math.PI/3;
    yawEnd=yaw+clamp(change,-limit,limit);turnOnly=faceOnly||!steering&&Math.abs(change)>Math.PI/3;
    const turn=Math.abs(angleDelta(yaw,yawEnd));
    flight*=clamp(1-turn*(steering?.40:1.4),0,1);energy*=turnOnly?.22:1;
    if(braking){flight=0;energy=.65;}
    stepDistance=braking?clamp(lastSpeed*.115,.12,.30):turnOnly?0:gait.stride*(first?.5:1)*(1-(steering?turn*.13:Math.abs(change)*.45));
    // The body follows the chord of the turn, not its final tangent. The
    // existing stride curve carries the incoming velocity into that chord.
    end=add(start,scale(forward(braking?yaw:steering?yaw+angleDelta(yaw,yawEnd)*.5:yawEnd),stepDistance));
    const supportOffset=sub(add(end,lateral(yawEnd,support,stance)),feet[support].point);
    const supportRange=.22+.025*flight+.055*flight*flight,n=length(supportOffset);
    if(n>supportRange)end=sub(end,scale(supportOffset,1-supportRange/n));
    goal=add(absoluteFoot(end,yawEnd,swing,stance),scale(forward(yawEnd),braking?.045:turnOnly?0:Math.min(stepDistance,distance(start,end))*(.5-.08*flight)));
  }
  if(automatic&&lowStepAllowed&&carrying!=="pot"&&!faceOnly&&!settling&&!braking&&Math.abs(change)<.72){
    const hop=planStoneHop(m,direction,length(direction),allObstacles);if(hop){beginStoneHop(m,hop);return;}
  }
  if(lowStepAllowed&&!settling&&!braking&&!turnOnly&&!faceOnly&&strength>.06&&Math.abs(change)<.60){
    const stepProbe=automatic&&stepDistance<.24?add(start,scale(forward(yawEnd),.24)):end;
    const low=planLowStep(m,yawEnd,stepProbe,allObstacles,gait.speed,carrying);
    if(low&&(low.lowStep.kind!=="down"||canLeave)){m.step=low;m.walking=true;m.idleTime=0;m.autoProbe=null;return;}
    // Ordinary stride → step → assisted traversal. Only a deliberate
    // push toward a blocking face can reserve a climb, never a brush-by.
    if(automatic&&carrying!=="pot"&&Math.hypot(direction.x,direction.z)>=.23&&shouldProbe(m,allObstacles,end,yawEnd)){
      // A low crown may require one ordinary approach stride before the
      // short legs can reach it; don't prematurely choose a hand-assisted move.
      const face=sweepContact(obstacles,start,add(start,scale(forward(yawEnd),.25)));
      const lowAhead=face?.hull.maxY-start.y<=.43&&face.t*.25>.045;
      const plan=!lowAhead&&planHandTraversal(m,direction,allObstacles);
      if(plan){beginHand(m,plan);return;}
      if(face?.hull.surface&&face.t*.25<.085&&face.hull.maxY-start.y>.55&&
        m.autoLaunch!==face.hull.id&&dot(forward(yawEnd),{x:face.nx,z:face.nz})<-.58){
        const apex={...m,step:null,position:{...start,y:start.y+jumpSettings.velocity**2/(2*jumpSettings.gravity)},
          traversal:{kind:"air",fromSupport:m.supportId,elapsed:jumpSettings.velocity/jumpSettings.gravity,launchSpeed:gait.speed,jump:true}};
        if(planAirGrab(apex,direction,allObstacles,airContacts(apex,apex.traversal))){
          m.autoLaunch=face.hull.id;beginAir(m,direction,strength,settings);return;
        }
      }
      if(canLeave&&m.supportId!=="ground"&&!supportOn(allObstacles,m.supportId,end.x,end.z,true)){
        const descent=planLower(m,direction,allObstacles);
        if(descent){beginHand(m,descent);return;}
      }
    }
  }
  if(obstacles?.length){
    const requested=end;
    end=resolveMove(obstacles,start,end);
    if(end!==requested){
      if(!settling&&!braking&&!turnOnly&&distance(start,end)<.008){
        if(Math.abs(angleDelta(yaw,yawEnd))>.075){turnOnly=true;flight=0;energy=.22;}
        else{begin(m,direction,0,false,settings,allObstacles,carrying,lowStepAllowed,automatic,guard);return;}
      }
      // Feet retain their planted contact; only the new swing goal is adjusted.
      goal=add(goal,sub(end,requested));
    }
    goal=resolveMove(obstacles,end,goal,.075,false);
  }
  if(m.supportId==="ground"){
    const requested=end;end=limitTerrainWalk(start,end);
    if(end!==requested){
      if(automatic&&lowStepAllowed&&carrying!=="pot"&&!settling&&!braking&&!turnOnly&&!faceOnly&&length(direction)>=.70&&m.edgeTime>=.24){
        const dir=scale(direction,1/length(direction)),entry=downhillEntry(start,dir);
        if(entry&&resolveMove(obstacles,start,entry,bodyRadius,false)===entry){
          beginGroundSlide(m,entry);return;
        }
      }
      goal=add(goal,sub(end,requested));
      if(!settling&&!braking&&!turnOnly&&distance(start,end)<.008){
        if(Math.abs(angleDelta(yaw,yawEnd))>.075){turnOnly=true;flight=0;energy=.22;}
        else{begin(m,direction,0,false,settings,allObstacles,carrying,lowStepAllowed,automatic,guard);return;}
      }
    }
    goal=limitTerrainWalk(end,goal);
  }
  // Cushion an uncommitted edge approach. Keep the requested planted
  // stride where it still fits, and use the real crown for both contacts.
  if(raised&&!canLeave){
    const requested=end;end=supportedEnd(allObstacles,m.supportId,start,end);
    goal=add(goal,sub(end,requested));
  }
  if(raised&&!supportOn(allObstacles,m.supportId,goal.x,goal.z)){
    const centered=add(end,scale(forward(yawEnd),settling?0:.025));
    if(supportOn(allObstacles,m.supportId,centered.x,centered.z))goal=centered;
    else if(supportOn(allObstacles,m.supportId,end.x,end.z))goal={...end};
  }
  const duration=settling?(faceOnly?.20:.28):braking?clamp(2*distance(start,end)/lastSpeed,.18,.30):turnOnly?.19:clamp(gait.stride/gait.speed,momentum>0?.138:.16,.64);
  const move=sub(end,start),dist=length(move),average=dist/duration,heading=dist>1e-6?scale(move,1/dist):v();
  const along=dot(lastVelocity,heading);
  let curve=dist>1e-6?scale(sub(lastVelocity,scale(heading,along)),duration):v();
  const curveLength=length(curve);if(curveLength>.09)curve=scale(curve,.09/curveLength);
  // A curving stride may bow into a rock even if its endpoints clear.
  if(raised||Math.abs(reliefAt(start.x,start.z))>.045||Math.abs(reliefAt(end.x,end.z))>.045||obstacles?.length&&curveLength>1e-6&&nearRock(obstacles,start,end,bodyRadius*2+.09))curve=v();
  const startSlope=average>1e-6?clamp(along/average,0,2):0,endSlope=settling||braking?0:1;
  const turnAngle=angleDelta(yaw,yawEnd),angularSpeed=turnAngle/duration;
  const turnStart=Math.abs(angularSpeed)>1e-5?clamp(lastTurn/angularSpeed,0,1.7):0;
  const turnEnd=(steering||turnOnly)&&Math.abs(change)>Math.abs(turnAngle)+.01?1:0;
  const heelPitch=settling?0:turnOnly?.025:.13*(1-.62*flight),landing=footPivot(goal,yawEnd,heelPitch);
  m.step={start,end,yawStart:yaw,yawEnd,swing,support,from:{...feet[swing].point},fromYaw:feet[swing].yaw,fromLift:feet[swing].lift,fromPitch:feet[swing].pitch,
    goal,landing,heelPitch,elapsed:0,duration,first,settling,braking,turnOnly,flight,energy,initialShift:idleShift,acceleration:(average*endSlope-lastSpeed)/duration,
    fromFlight:lastFlight,fromEnergy:lastEnergy,gait,average,stance,balance:log?logArmBalance(settling?0:average,(m.logTravel??0)+dist):balance,balanceStart:log?logArmBalance(settling?m.lastSpeed:average,m.logTravel??0):balance,logBalance:log,startSlope,endSlope,heading,curve,turnAngle,angularSpeed,turnStart,turnEnd,fromTurn:lastTurn};
  m.walking=true;m.idleTime=0;
}
// Sample the actual root and contacts. The renderer merely layers body pose.
function sample(m,t,settings,obstacles){
  const s=m.step;
  if(s.pivot){
    const p=sampleRunPivot(s,t,obstacles);m.position=p.position;m.yaw=p.yaw;m.supportLost=false;
    s.swingPoint=p.feet[s.swing].point;s.swingLift=p.feet[s.swing].lift;
    s.supportPoint=p.feet[s.support].point;s.supportLift=p.feet[s.support].lift;
    return p.feet;
  }
  if(s.lowStep){
    const pose=sampleLowStep(s,t);
    m.position=pose.position;m.yaw=pose.yaw;m.supportId=pose.supportId;m.supportLost=false;
    s.swingPoint=pose.feet[s.swing].point;s.swingLift=pose.feet[s.swing].lift;
    s.supportPoint=pose.feet[s.support].point;s.supportLift=pose.feet[s.support].lift;
    return pose.feet;
  }
  const travel=clamp(cubic(t,s.startSlope,s.endSlope),0,1),oldY=m.position.y;
  m.position=add(mix(s.start,s.end,travel),scale(s.curve,t*(1-t)**2));
  const support=supportOn(obstacles,m.supportId,m.position.x,m.position.z,true);
  m.position.y=support?.y??oldY;m.supportLost=!support;
  const yaw=m.yaw=s.yawStart+s.turnAngle*cubic(t,s.turnStart,s.turnEnd);
  const flight=s.flight,style=lerp(s.fromFlight,flight,smooth(t)),delay=.08*(1-flight),land=.90+.10*Math.sqrt(flight);
  const swingT=clamp((t-delay)/(land-delay),0,1),swingBlend=smooth(swingT),arc=Math.sin(Math.PI*swingT)**2;
  const swingPoint=add(mix(s.from,s.landing.point,swingBlend),scale(lateral(yaw,s.swing),(.012+.013*style)*arc*(s.stance??1)/width));
  const liftArc=Math.sin(Math.PI*swingT**(.94-.08*style))**2;
  const pitch=lerp(s.fromPitch,s.heelPitch,swingBlend)-.16*Math.sin(Math.PI*2*swingT)*Math.sin(Math.PI*swingT);
  const lift=Math.max(footPivot(v(),0,pitch).lift,lerp(s.fromLift,s.landing.lift,swingBlend)+(s.settling?settings.height*.45:s.turnOnly?.032:s.gait.height)*liftArc);
  const swingYaw=s.fromYaw+angleDelta(s.fromYaw,s.yawEnd)*swingBlend,foot=m.feet[s.support];
  const heelPitch=foot.heel*(1-smooth(clamp(t/(.22-.10*flight),0,1)));
  const toeRoll=s.settling?0:smooth(clamp((t-(.82-.18*flight))/(.18+.18*flight),0,1));
  const supportPitch=heelPitch-(.12+.08*flight)*toeRoll,supportPose=footPivot(foot.point,foot.yaw,supportPitch);
  const release=s.settling?0:smooth(clamp((t-(.88-.18*flight))/(.12+.18*flight),0,1))*flight;
  const supportLift=supportPose.lift+.025*release,supportPoint=add(supportPose.point,scale(forward(foot.yaw),.038*release*release));
  const groundPoint=(p,id)=>{const contact=supportOn(obstacles,id,p.x,p.z);p.y=contact?.y??m.position.y;return contact?.id??id;};
  const swingSupport=groundPoint(swingPoint,m.supportId),supportId=groundPoint(supportPoint,foot.supportId??m.supportId);
  Object.assign(s,{supportPoint,supportLift,supportPitch,swingPoint,swingLift:lift});
  return {[s.swing]:{point:swingPoint,supportId:swingSupport,lift,pitch,yaw:swingYaw,grounded:swingT===1},[s.support]:{point:supportPoint,supportId,lift:supportLift,pitch:supportPitch,yaw:foot.yaw,grounded:release<1e-5}};
}
export const isTraversing=m=>!!(m.traversal||m.step?.lowStep||m.step?.pivot);
function advanceTraversal(m,dt,direction,strength,settings,view,obstacles,automatic=false){
  return m.traversal.kind==="rope"
    ?advanceRope(m,m.traversal,dt,direction,strength,settings,view,obstacles,advanceMotion)
    :advanceVerticalTraversal(m,dt,direction,strength,settings,view,obstacles,automatic);
}
export function advanceMotion(m,dt,direction,faceOnly=false,carrying=null,settings=walkDefaults,view=null,obstacles=null,jumpId=0,jumpAllowed=true,lowStepAllowed=true,automatic=false){
  const strength=clamp(Math.hypot(direction.x,direction.z),0,carrying==="pot"?.48:1);
  m.pace=lerp(m.pace,strength,1-Math.exp(-dt/.16));
  updateSlopeMomentum(m,dt,direction,strength,faceOnly,carrying,obstacles);
  if(strength<.10)m.autoLaunch=null;
  updateEdgeIntent(m,dt,direction,strength,faceOnly,obstacles);
  const lookYaw=strength>.06?Math.atan2(-direction.x,-direction.z):null;
  if(jumpId>(m.lastJumpId??0)&&m.traversal?.kind==="rope"&&jumpAllowed){
    m.lastJumpId=jumpId;releaseRope(m,m.traversal,direction,strength,settings);return advanceTraversal(m,dt,direction,strength,settings,view,obstacles,automatic);
  }
  if(jumpId>(m.lastJumpId??0)){m.lastJumpId=jumpId;m.jumpBuffer=jumpAllowed&&carrying!=="pot"?jumpSettings.buffer:0;}
  if(!jumpAllowed||carrying==="pot"||m.traversal?.kind==="rope"||!canQueueTraversalJump(m.traversal))m.jumpBuffer=0;
  if(m.jumpBuffer>0&&!m.step?.lowStep&&!m.step?.pivot&&(!m.traversal||m.traversal.kind==="air"&&!m.traversal.jump&&!m.traversal.hop&&!m.traversal.slopeSlide&&m.traversal.elapsed<.085)){
    if(m.traversal)m.supportId=m.traversal.fromSupport;
    m.jumpBuffer=0;
    const mantle=!m.traversal&&!faceOnly&&planHandTraversal(m,direction,obstacles);
    if(mantle){
      beginHand(m,mantle);
    }else beginAir(m,direction,strength,settings);
  }
  if(m.traversal?.kind!=="landing"&&!m.step?.pivot)m.jumpBuffer=Math.max(0,(m.jumpBuffer??0)-dt);
  if(m.traversal)return advanceTraversal(m,dt,direction,strength,settings,view,obstacles,automatic&&jumpAllowed&&carrying!=="pot");
  let remaining=dt,changed=false;
  while(remaining>1e-7){
    if(!m.step)begin(m,direction,strength>.06?Math.max(.06,m.pace,!m.walking?Math.min(strength,.44):0):0,faceOnly,settings,obstacles,carrying,lowStepAllowed,automatic&&jumpAllowed,automatic);
    if(m.traversal)return advanceTraversal(m,remaining,direction,strength,settings,view,obstacles,automatic&&jumpAllowed);
    const s=m.step;
    if(!s){
      m.idleTime+=remaining;const fade=smooth(clamp(m.idleTime/.8,0,1));
      m.idleShift=.017*Math.sin(m.idleTime*2*Math.PI/5.8)*fade;
      const support=supportOn(obstacles,m.supportId,m.position.x,m.position.z,true);
      if(!support){beginAir(m,direction,strength,settings,false);return advanceTraversal(m,remaining,direction,strength,settings,view,obstacles,automatic&&jumpAllowed);}
      m.position.y=support.y;view?.idle?.(remaining,m);changed=true;break;
    }
    const elapsed=Math.min(remaining,Math.max(0,s.duration-s.elapsed));
    const previousT=s.elapsed/s.duration;
    s.elapsed+=elapsed;remaining-=elapsed;
    const done=s.duration-s.elapsed<1e-7,t=done?1:s.elapsed/s.duration,targets=sample(m,t,settings,obstacles);
    if(m.supportLost){beginAir(m,direction,strength,settings,false);view?.traverse?.(elapsed,m,m.traversal,obstacles);return true;}
    view?.step?.(t,elapsed,lookYaw,m,targets);changed=true;
    // The sampled swing foot plants before the stride ends at walking
    // paces. Emit once at that boundary, independently of particle effects.
    if(view?.stepContact&&!s.lowStep&&!s.turnOnly&&!s.settling&&s.average>.08){
      const land=.90+.10*Math.sqrt(s.flight),foot=targets[s.swing];
      if(previousT<land&&foot.grounded)
        view.stepContact(foot.point,s.average,foot.supportId);
    }
    if(!done)break;
    if(s.pivot){
      for(const side of ["L","R"]){const f=targets[side];m.feet[side]={...f,heel:0};}
      const aligned=strength>.06&&dot(forward(m.yaw),direction)/Math.max(.001,length(direction))>.70;
      m.next=s.support;m.lastSpeed=aligned?Math.min(1.05,gaitAt(strength,settings).speed*.45):0;
      m.lastVelocity=scale(forward(m.yaw),m.lastSpeed);m.lastTurn=0;m.lastFlight=.12;m.lastEnergy=.65;m.step=null;
      continue;
    }
    if(s.lowStep){
      for(const side of ["L","R"]){const f=targets[side];m.feet[side]={point:f.point,supportId:f.supportId,yaw:m.yaw,lift:0,pitch:0,heel:0,grounded:true};}
      m.supportId=s.lowStep.toSupport;m.velocityY=0;
      m.next=s.swing;m.lastSpeed=s.average*.8;m.lastVelocity=scale(s.heading,m.lastSpeed);
      m.lastTurn=m.lastFlight=0;m.lastEnergy=.5;m.step=null;
      if(s.lowStep.kind==="down")view?.footfall?.(m.position,s.heading,1.5,m.supportId);
      continue;
    }
    if(m.supportId==="ground"&&!s.turnOnly&&!s.settling&&!s.braking&&s.flight>.25&&s.average>1.45)view?.footfall?.(s.goal,s.heading,s.average);
    s.goal.y=supportOn(obstacles,m.supportId,s.goal.x,s.goal.z)?.y??m.position.y;
    m.feet[s.swing]={point:s.goal,supportId:m.supportId,yaw:s.yawEnd,lift:0,pitch:0,heel:s.heelPitch};
    const old=m.feet[s.support];
    m.feet[s.support]={point:s.supportPoint,supportId:old.supportId??m.supportId,yaw:old.yaw,lift:s.supportLift,pitch:s.supportPitch,heel:0};
    if(s.logBalance)m.logTravel=(m.logTravel??0)+distance(s.start,s.end);
    m.next=other(s.swing);m.lastSpeed=s.average*s.endSlope;m.lastVelocity=scale(s.heading,m.lastSpeed);
    m.lastTurn=s.angularSpeed*s.turnEnd;m.lastFlight=s.flight;m.lastEnergy=s.energy;m.step=null;
    if(s.settling){
      Object.assign(m,{walking:false,idleTime:0,idleShift:0,logTravel:0,pace:0,slopeMomentum:0,runGrade:0,lastSpeed:0,lastFlight:0,lastEnergy:0,lastTurn:0,lastVelocity:v()});
      view?.settled?.();
    }
  }
  return changed;
}
export function paceName(m,settings=walkDefaults){
  if(m.traversal)return m.traversal.kind==="rope"?(m.traversal.plan.type==="climb"?(m.traversal.rappel>.5?"Rappelling":"Climbing rope"):"On rope"):m.traversal.slopeSlide?"Sliding":m.traversal.kind==="lower"?"Lowering":m.traversal.kind==="climb"?"Climbing":m.traversal.kind==="mantle"?"Mantling":m.traversal.kind==="air"?"Airborne":"Landing";
  const s=m.step;if(s?.pivot)return "Skid turn";if(s?.lowStep)return s.lowStep.kind==="up"?"Step up":s.lowStep.kind==="down"?"Step down":"Step over";
  return s?(s.settling||s.braking?"Stopping":s.turnOnly?"Turning":s.gait.name):m.walking?gaitAt(m.pace,settings).name:"Idle";
}

// Presentation samples an authoritative plan at a fractional elapsed time.
// It cannot change the room or a predicted state.
export function presentMotion(motion,dt,view,lookYaw=null,settings=walkDefaults,obstacles=null){
  if(motion.traversal){
    if(isHandTraversal(motion.traversal)){
      const a=motion.traversal,p=handTraversalSample(a);
      motion.position=p.position;motion.yaw=p.yaw;motion.supportId=p.supportId;
    }
    view.traverse?.(dt,motion,motion.traversal,obstacles);return;
  }
  if(!motion.step){
    const fade=smooth(clamp(motion.idleTime/.8,0,1));
    motion.idleShift=.017*Math.sin(motion.idleTime*2*Math.PI/5.8)*fade;
    view.idle(dt,motion);return;
  }
  const t=clamp(motion.step.elapsed/motion.step.duration,0,1);
  view.step(t,dt,lookYaw,motion,sample(motion,t,settings,obstacles));
}
