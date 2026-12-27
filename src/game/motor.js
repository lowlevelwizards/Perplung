import {pointOnRope,ropeGrip,ropeContactAt,suspendedRope,swingRopePoint} from "./rope.js";
import { stanceDimensions } from "./stance.js";
export { stanceDimensions } from "./stance.js";
import { planLowStep,sampleLowStep } from "./low-step.js";
import { planHandTraversal,planAirGrab,probeAirGrab,airGrabLimits,canQueueTraversalJump,planLower,handTraversalSample,isHandTraversal } from "./mantle.js";
export { planMantle,planHandTraversal,isHandTraversal } from "./mantle.js";
import { nearRock, resolveMove, supportOn, supportBelow, walkingObstacles, resolveAirMove, clearLanding, hullContains, bodyRadius, canCrossInFlight, sweepContact,ceilingLimit,clearUnder } from "./collision.js";
import { surfaceAt,playableExtent,terrainSlope,terrainNormal,reliefAt,steepTerrain,limitTerrainWalk,limitTerrainAir } from "../environment/terrain.js";
import { hullById,nearbyHulls,around } from "./spatial.js";
import { clamp, lerp, smooth, angleDelta } from "../math.js";

// One height-aware motor: planted strides and airborne traversal share the same state.
// All state is JSON data, including an in-progress step.
const v=(x=0,z=0)=>({x,y:0,z}),add=(a,b)=>v(a.x+b.x,a.z+b.z),sub=(a,b)=>v(a.x-b.x,a.z-b.z);
const scale=(a,n)=>v(a.x*n,a.z*n),length=a=>Math.hypot(a.x,a.z),distance=(a,b)=>length(sub(a,b)),dot=(a,b)=>a.x*b.x+a.z*b.z;
const mix=(a,b,t)=>v(lerp(a.x,b.x,t),lerp(a.z,b.z,t));
const cubic=(t,a,b)=>t*t*(3-2*t)+t*(1-t)**2*a-t*t*(1-t)*b;
const other=side=>side==="L"?"R":"L";
export const walkDefaults={speed:1.15,stride:.30,height:.07};
const {ankleY,width}=stanceDimensions;
const gaitCurve=[
  [.06,.23,.10,.025,0,.50],[.20,.55,.18,.040,0,.70],[.44,1.15,.30,.070,0,1],
  [.73,1.90,.40,.105,.54,1.12],[1,2.60,.46,.145,1,1.22]
];
export function gaitAt(input,settings=walkDefaults){
  const strength=clamp(input,.06,1);
  let i=1;while(i<gaitCurve.length-1&&strength>gaitCurve[i][0])i++;
  const a=gaitCurve[i-1],b=gaitCurve[i],t=(strength-a[0])/(b[0]-a[0]);
  const [,speed,stride,height,flight,energy]=a.map((n,k)=>lerp(n,b[k],t));
  return {speed:speed*settings.speed/walkDefaults.speed,stride:Math.min(.48,stride*settings.stride/walkDefaults.stride),
    height:Math.min(.16,height*settings.height/walkDefaults.height),flight,energy,
    name:strength<.32?"Relaxed walk":strength<.60?"Steady walk":strength<.86?"Jog":"Run"};
}
const forward=a=>v(-Math.sin(a),-Math.cos(a));
const lateral=(a,side,stance=1)=>v(Math.cos(a)*width*stance*(side==="L"?1:-1),-Math.sin(a)*width*stance*(side==="L"?1:-1));
const absoluteFoot=(center,a,side,stance=1)=>add(center,lateral(a,side,stance));
// Balance depends on authoritative support, never nearby scenery.
export const logSupport=(m,obstacles)=>m.supportId!=="ground"&&hullById(obstacles,m.supportId)?.kind==="log";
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
export function updateSlopeMomentum(m,dt,direction,strength,faceOnly,carrying){
  const aligned=strength>.06?dot(forward(m.yaw),direction)/Math.max(.001,length(direction)):0;
  let target=0,grade=0;
  if(!faceOnly&&m.supportId==="ground"&&!m.traversal&&!m.step?.lowStep&&!m.step?.pivot&&carrying!=="pot"&&strength>.66&&aligned>.70&&(m.lastSpeed>.9||(m.step?.average??0)>.9)){
    const [sx,sz]=terrainSlope(m.position.x,m.position.z);
    grade=(sx*direction.x+sz*direction.z)/Math.max(.001,length(direction));
    target=clamp(-grade*1.65,-slopeRun.uphill,slopeRun.downhill)*smooth((m.pace-.58)/.38);
  }
  const prior=m.slopeMomentum??0,rate=target>prior&&target>0?slopeRun.build:slopeRun.release;
  m.slopeMomentum=lerp(prior,target,1-Math.exp(-dt/rate));
  m.runGrade=grade;return m.slopeMomentum;
}
function footPivot(anchor,a,pitch){
  const z=pitch>=0?.081:-.193;
  const lift=-ankleY*(1-Math.cos(pitch))+z*Math.sin(pitch);
  const dz=z*(1-Math.cos(pitch))+ankleY*Math.sin(pitch);
  return {point:add(anchor,v(dz*Math.sin(a),dz*Math.cos(a))),lift,pitch,yaw:a};
}
export function createMotion(x=0,z=0,yaw=0){
  const position={x,y:surfaceAt(x,z).y,z},feet={};
  for(const side of ["L","R"]){
    const point=absoluteFoot(position,yaw,side);point.y=surfaceAt(point.x,point.z).y;
    feet[side]={point,supportId:"ground",yaw,lift:0,pitch:0,heel:0,grounded:true};
  }
  return {position,yaw,feet,supportId:"ground",velocityY:0,traversal:null,traversalSerial:0,lastJumpId:0,jumpBuffer:0,
    step:null,next:"L",walking:false,edgeTime:0,edgeDir:null,logTravel:0,pace:0,slopeMomentum:0,runGrade:0,lastSpeed:0,lastFlight:0,lastEnergy:0,lastTurn:0,lastVelocity:v(),idleTime:0,idleShift:0};
}
// Reserve once, then commit. The motor remains the sole movement owner.
function beginHand(m,plan){
  m.traversal={...plan,id:++m.traversalSerial};m.step=null;m.walking=false;
  m.supportId=null;m.supportLost=false;m.velocityY=0;m.idleTime=0;m.logTravel=0;m.autoProbe=null;m.autoLaunch=null;
}
function shouldProbe(m,obstacles,requested,yaw,air=false){
  if(!obstacles?.length||!nearRock(obstacles,m.position,requested,.50))return false;
  const p=m.autoProbe,pos=m.position;
  if(p&&p.air===air&&Math.abs(p.y-pos.y)<(air?.020:.07)&&Math.hypot(p.x-pos.x,p.z-pos.z)<(air?.040:.065)&&Math.abs(angleDelta(p.yaw,yaw))<(air?.12:.18)&&p.next===m.next&&p.supportId===m.supportId)return false;
  m.autoProbe={x:pos.x,y:pos.y,z:pos.z,yaw,air,next:m.next,supportId:m.supportId};
  return true;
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
function supportedEnd(obstacles,id,start,end){
  if(supportOn(obstacles,id,end.x,end.z,true))return end;
  let a=0,b=1;
  for(let i=0;i<8;i++){const t=(a+b)*.5,q=mix(start,end,t);if(supportOn(obstacles,id,q.x,q.z,true))a=t;else b=t;}
  return mix(start,end,Math.max(0,a-.025));
}
// A stepping-stone bound is a reserved short ballistic jump between two
// actual broad crowns. It is not a teleport or an unrestricted snap assist.
function planStoneHop(m,direction,strength,obstacles){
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
function beginStoneHop(m,plan){
  const startFeet=takeoffFeet(m),velocity=scale(sub(plan.end,m.position),1/plan.duration);
  m.velocityY=plan.vy;
  m.traversal={kind:"air",id:++m.traversalSerial,elapsed:0,baseY:m.position.y,fromSupport:m.supportId,
    velocityX:velocity.x,velocityZ:velocity.z,launchSpeed:length(velocity),jump:false,startFeet,hop:plan};
  m.supportId=null;m.supportLost=false;m.step=null;m.walking=true;m.idleTime=0;m.edgeTime=0;m.edgeDir=null;
}
// A fast reversal reserves one short, collision-checked braking stride.
// The character turns sideways WHILE both boots slide, then completes
// the turn around one planted boot. The angular curve spans both phases.
export function sampleRunPivot(s,t){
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
  position.y=surfaceAt(position.x,position.z).y;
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
    point.y=surfaceAt(point.x,point.z).y;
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
    for(const f of Object.values(feet))if(f.heel){const contact=footPivot(f.point,f.yaw,f.heel);f.point={...contact.point,y:surfaceAt(contact.point.x,contact.point.z).y};f.lift=contact.lift;f.pitch=f.heel;}
    const s={start,yawStart:m.yaw,yawEnd:m.yaw+angle,support,swing,elapsed:0,duration:.36+Math.min(.045,speed*.01),
      heading,average:speed,turnOnly:true,braking:true,flight:0,settling:false,
      pivot:{skidEnd,skidYaw,anchor,angle,brake,feet,speed}};
    // Check the curved body path and both boot paths once at reservation.
    // Failed reservations fall back to the ordinary guarded turn.
    let previous=sampleRunPivot(s,0),valid=true;
    for(let i=1;i<=16;i++){
      const q=sampleRunPivot(s,i/16);
      if(Math.abs(q.position.x)>playableExtent||Math.abs(q.position.z)>playableExtent||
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
    const p=sampleRunPivot(s,t);m.position=p.position;m.yaw=p.yaw;m.supportLost=false;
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
export const isTraversing=m=>!!(m.traversal||m.step?.lowStep||m.step?.pivot);
function settleFeet(m,obstacles){
  for(const side of ["L","R"]){
    let point=absoluteFoot(m.position,m.yaw,side,logSupport(m,obstacles)?.68:1),contact=supportOn(obstacles,m.supportId,point.x,point.z);
    if(!contact){point=add(m.position,scale(lateral(m.yaw,side),.50));contact=supportOn(obstacles,m.supportId,point.x,point.z);}
    point.y=contact?.y??m.position.y;
    m.feet[side]={point,supportId:m.supportId,yaw:m.yaw,lift:0,pitch:0,heel:0,grounded:true};
  }
}
function takeoffFeet(m){
  const s=m.step,out={},c=Math.cos(m.yaw),sn=Math.sin(m.yaw);
  for(const side of ["L","R"]){
    const f=m.feet[side],swing=s?.swing===side;
    const p=(swing?s?.swingPoint:s?.supportPoint)??f.point,lift=(swing?s?.swingLift:s?.supportLift)??f.lift??0;
    const dx=p.x-m.position.x,dz=p.z-m.position.z;
    out[side]={x:dx*c-dz*sn,y:(p.y??m.position.y)-m.position.y+lift,z:dx*sn+dz*c};
  }
  return out;
}
function beginAir(m,direction,strength,settings,jump=true){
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
function airContacts(m,a){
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
function beginGroundSlide(m,entry){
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
// One cable traversal owner. Upward climbing and downward rappelling
// share the same contact path but differ in pace and body/hand posture.
export function beginRopeTraversal(m,id,plan,end,obstacles,airCatch=false){
  const grip=airCatch?{progress:end,stand:ropeContactAt(plan,end).position}:typeof end==="number"?ropeGrip(plan,m.position,obstacles,end):null;
  const from=grip?.stand??(end==="b"?plan.b:plan.a);
  if(!airCatch&&(typeof end==="number"&&!grip||distance(m.position,from)>.96||Math.abs(m.position.y-from.y)>.58||sweepContact(obstacles,m.position,from,bodyRadius-.06)))return false;
  const progress=grip?.progress??(end==="b"?plan.length:0),uphill=plan.a.y>=plan.b.y?-1:1,
    entry=progress>plan.length*.5?-1:1;
  const contact=ropeContactAt(plan,progress),phase=suspendedRope(plan)?"span":contact.wall<.25?"ground":"wall",
    right=v(Math.cos(m.yaw),-Math.sin(m.yaw)),side=dot(right,sub(contact.grip,m.position))>=0?"L":"R";
  m.traversal={kind:"rope",id:++m.traversalSerial,ropeId:id,elapsed:0,progress,plan,mount:{...m.position},mountYaw:m.yaw,mountFeet:{L:{...m.feet.L,point:{...m.feet.L.point}},R:{...m.feet.R,point:{...m.feet.R.point}}},entry,travel:0,velocity:0,rappel:plan.type==="climb"&&entry!==uphill?1:0,uphill,phase,gripSide:side,wasWall:phase==="wall"};
  if(suspendedRope(plan)&&plan.type!=="balance"){
    const t=ropeTangent(m.traversal),perp=v(-t.z,t.x);
    m.traversal.spanSide=dot(perp,sub(m.position,contact.grip))>=0?1:-1;
  }
  if(plan.type==="hanging"){
    const t=ropeTangent(m.traversal);
    m.traversal.swing={x:-t.z,z:t.x,angle:0,speed:0};
  }
  m.step=null;m.supportId=phase==="ground"?"ground":null;m.walking=false;m.velocityY=0;m.lastSpeed=0;m.lastVelocity=v();m.lastFlight=0;m.idleTime=0;
  if(airCatch){m.traversal.airCatch=true;m.traversal.direction=-uphill;m.traversal.velocity=plan.type==="zipline"?-uphill*.85:0;m.traversal.sliding=plan.type==="zipline";}
  if(phase==="ground")settleFeet(m,obstacles);
  return true;
}
export function ropeTangent(a){
  const {plan,progress}=a,before=pointOnRope(plan.points,Math.max(0,progress-.24)),after=pointOnRope(plan.points,Math.min(plan.length,progress+.24));
  let dx=after.x-before.x,dz=after.z-before.z;
  if(Math.hypot(dx,dz)<.045){dx=plan.b.x-plan.a.x;dz=plan.b.z-plan.a.z;}
  if(Math.hypot(dx,dz)<.001){dx=1;dz=0;}
  const length=Math.hypot(dx,dz);return {x:dx/length,z:dz/length,y:after.y-before.y};
}
export function ropeVerticalDrive(a,up,strength){
  const t=ropeTangent(a),sign=(a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1))*Math.sign(up);
  return {x:t.x*strength*sign,z:t.z*strength*sign};
}
export function sampleRopeMotion(a){
  const {plan,progress}=a,contact=ropeContactAt(plan,progress),p=contact.position,t=ropeTangent(a),uphill=a.uphill??(plan.a.y>=plan.b.y?-1:1);
  let heading=scale(t,(a.direction??a.entry)<0?-1:1);
  if(suspendedRope(plan)){
    const mount=smooth(a.elapsed/(a.airCatch?.42:.32)),balance=plan.type==="balance",hang=plan.type==="hanging",
      // Weight increases and drops continuously across bank contacts.
      weight=contact.air??0,grip=swingRopePoint(plan,contact.grip,contact.along,a.swing),
      d={x:grip.x-contact.grip.x,y:grip.y-contact.grip.y,z:grip.z-contact.grip.z},
      sag=balance?balanceRopeSag(a,weight):0,side=a.spanSide??1,
      outward=v(-t.z*side,t.x*side);
    const zip=plan.type==="zipline",
      rx=p.x+d.x+(balance?0:outward.x*(zip?.27:.34)*weight),
      rz=p.z+d.z+(balance?0:outward.z*(zip?.27:.34)*weight),
      floor=zip?surfaceAt(rx,rz).y:p.y,
      normal=zip?terrainNormal(rx,rz):[0,1,0],
      // Feet meet the actual cliff before the torso. Steep, nearby ground
      // is support, not a second airborne traversal or a snap to the bank.
      wall=zip?smooth((.86-normal[1])/.42)*(1-smooth((p.y-floor-.16)/.58)):0;
    if(!balance){
      const face=scale(outward,-1),blend=mix(heading,face,weight*(zip?.56:1));
      heading=length(blend)>.05?scale(blend,1/length(blend)):face;
      if(wall>.001){const h=Math.hypot(normal[0],normal[2])||1,toward=v(-normal[0]/h,-normal[2]/h),f=mix(heading,toward,wall*.88);if(length(f)>.05)heading=scale(f,1/length(f));}
    }
    const ry=zip?Math.max(floor,p.y+d.y+sag):p.y+d.y+sag,
      yaw=Math.atan2(-heading.x,-heading.z);
    return {position:{x:lerp(a.mount.x,rx,mount),y:lerp(a.mount.y,ry,mount),z:lerp(a.mount.z,rz,mount)},
      yaw:a.mountYaw+angleDelta(a.mountYaw,yaw)*mount,heading,mount,wall,air:weight,normal,
      grip:{...grip,y:grip.y+sag},rappel:0,suspended:true,hang};
  }
  if(plan.type==="climb"){
    const [nx,ny,nz]=contact.normal,wall=a.phase==="wall"?Math.max(.68,contact.wall):contact.wall;
    if(wall>.02){
      const h=length(v(-nx,-nz));if(h>.01){
        // Both climb and rappel face the wall. During the flat approach
        // face the direction of travel, with a gradual turn on contact.
        const toward=v(-nx/h,-nz/h),c=mix(scale(t,uphill),toward,.84),blend=a.phase==="wall"?c:mix(heading,c,wall);
        heading=scale(blend,1/Math.max(.001,length(blend)));
      }
    }else if(a.phase==="wall")heading=scale(t,uphill);
  }
  const yaw=Math.atan2(-heading.x,-heading.z),mount=smooth(a.elapsed/.32);
  const normal=contact.normal,nh=Math.hypot(normal[0],normal[2])||1,
    lean=.12*contact.wall,leanX=normal[0]/nh*lean,leanZ=normal[2]/nh*lean;
  const rx=p.x+leanX,rz=p.z+leanZ;
  // A two-ended span may hang well above the underlying cliff. The
  // character should walk the wall, not suspend its root from the chord.
  // Place the sole origin relative to the actual reachable uphill face.
  const braceY=plan.type==="climb"&&contact.wall>.015
    ?Math.max(surfaceAt(rx,rz).y,surfaceAt(rx+heading.x*.40,rz+heading.z*.40).y-.18):p.y,
    y=lerp(p.y,braceY,smooth(contact.wall/.72));
  const position={x:lerp(a.mount.x,rx,mount),y:lerp(a.mount.y,y,mount),z:lerp(a.mount.z,rz,mount)};
  if(a.wallMount){const blend=smooth((a.wallElapsed??0)/.42);position.x=lerp(a.wallMount.x,position.x,blend);position.y=lerp(a.wallMount.y,position.y,blend);position.z=lerp(a.wallMount.z,position.z,blend);}
  return {position,yaw:a.mountYaw+angleDelta(a.mountYaw,yaw)*mount,heading,mount,rappel:a.rappel??0,wall:contact.wall,normal:contact.normal,grip:contact.grip};
}
const balanceRopeSag=(a,weight)=>-(.085+.018*Math.sin(a.travel*20)*clamp(Math.abs(a.velocity??0),0,1))*weight;
// Each foot walks along the actual cable instead of stepping in midair.
export function ropeBalanceFoot(a,m,side){
  const cycle=a.progress/.32+(side==="L"?0:.5),f=cycle-Math.floor(cycle),
    swing=f>.60,u=swing?(f-.60)/.40:0,offset=(.30-f+(swing?smooth(u):0))*.32,
    c=ropeContactAt(a.plan,clamp(a.progress+offset,0,a.plan.length)),weight=c.air??0,
    lift=swing?Math.sin(Math.PI*u)*.08*clamp(Math.abs(a.velocity??0)/.6,0,1):0,
    sign=side==="L"?1:-1,t=ropeTangent(a),w=lerp(.09,.018,weight);
  return {point:{x:c.position.x-t.z*w*sign,y:c.position.y+balanceRopeSag(a,weight),z:c.position.z+t.x*w*sign},
    yaw:m.yaw,lift,pitch:0,normal:[0,1,0],supportId:"ground",swing};
}
// A shared distance cycle for the carried span: one fixed grip remains
// while the other reaches the next point on the same cable. Sliding
// holds both hands; no free-hand animation changes the rope progression.
export function ropeSpanHand(a,side,sliding=a.sliding){
  const direction=a.direction??a.entry??1,sign=side==="L"?1:-1,
    stride=.46,cycle=a.progress/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=!sliding&&f>.60,
    u=swing?(f-.60)/.40:0,
    offset=sliding?sign*.13:(.30-f+(swing?smooth(u):0))*stride;
  const c=ropeContactAt(a.plan,clamp(a.progress+offset,0,a.plan.length));
  return {point:c.grip,swing,lift:swing?Math.sin(Math.PI*u)*.07:0,direction};
}
// The shore approach is an alternating stride on real terrain. On a
// steep bank the same feet reach forward onto the face and push away.
export function ropeSpanFoot(a,m,side,ground=surfaceAt){
  const stride=.37,sign=side==="L"?1:-1,cycle=a.progress/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=f>.60,u=swing?(f-.60)/.40:0,
    progress=clamp(a.progress+(.30-f+(swing?smooth(u):0))*stride,0,a.plan.length),
    ref=sampleRopeMotion({...a,progress}),depth=.22*ref.wall,
    x=ref.position.x-ref.heading.z*.115*sign+ref.heading.x*depth,
    z=ref.position.z+ref.heading.x*.115*sign+ref.heading.z*depth,
    y=ground(x,z).y,normal=terrainNormal(x,z),
    lift=swing?Math.sin(Math.PI*u)*.09*clamp(Math.abs(a.velocity??0)/.7,0,1):0;
  return {point:{x:x+normal[0]*lift,y:y+normal[1]*lift,z:z+normal[2]*lift},yaw:m.yaw,normal,lift:0,pitch:0,ankleOnNormal:ref.wall>.35,supportId:"ground"};
}
// A distance-driven two-foot cycle on the real cliff, rather than a
// fresh best-contact search around the moving actor. Each stance interval
// has one fixed progress anchor; only the swinging foot advances to the
// next anchor. Reversing the rope direction reverses the same cycle.
export function ropeWallFoot(a,m,side,pace=1,ground=surfaceAt){
  const uphill=a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1),stride=.42,
    sign=side==="L"?1:-1,cycle=a.progress*uphill/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=f>.60,u=swing?(f-.60)/.40:0,
    offset=(.30-f+(swing?smooth(u):0))*stride*uphill,
    progress=clamp(a.progress+offset,0,a.plan.length),
    reference=sampleRopeMotion({...a,progress}),
    lateral=.135*sign,depth=.39;
  const x=reference.position.x+reference.heading.x*depth-reference.heading.z*lateral,
    z=reference.position.z+reference.heading.z*depth+reference.heading.x*lateral,
    y=ground(x,z).y,normal=terrainNormal(x,z);
  // The contact stays on terrain until toe-off. Push the swinging boot
  // away from the face for a readable knee bend before it plants again.
  const lift=swing?Math.sin(Math.PI*u)*.115*clamp(pace,0,1):0;
  return {point:{x:x+normal[0]*lift,y:y+normal[1]*lift,z:z+normal[2]*lift},
    yaw:m.yaw,normal,lift:0,pitch:0,ankleOnNormal:true,supportId:"ground",
    swing,progress};
}
// Project a normal planted stride onto the adjacent portion of the cable.
// The actor is not slid along a rail: ordinary locomotion owns feet, yaw,
// acceleration and world collision on both flat approaches.
function projectRopeWalk(plan,position,progress){
  let along=0,best=progress,score=Infinity;
  for(let i=1;i<plan.points.length;i++){
    const p=plan.points[i-1],q=plan.points[i],segment=Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z);
    if(along+segment>=progress-1.1&&along<=progress+1.1){
      const dx=q.x-p.x,dz=q.z-p.z,t=clamp(((position.x-p.x)*dx+(position.z-p.z)*dz)/Math.max(.00001,dx*dx+dz*dz),0,1),
        gap=Math.hypot(position.x-p.x-dx*t,position.z-p.z-dz*t),candidate=along+segment*t;
      if(gap<score){score=gap;best=candidate;}
    }
    along+=segment;
  }
  return best;
}
function chooseGroundRopeHand(m,a,sign){
  const t=ropeTangent(a),c=ropeContactAt(a.plan,a.progress),dir=scale(t,sign),right=v(-dir.z,dir.x),
    lateral=dot(right,sub(c.grip,m.position));
  if(Math.abs(lateral)>.045)a.gripSide=lateral>=0?"L":"R";
  a.groundGripSign=sign;
}
function ropeGroundStep(m,a,dt,drive,faceOnly,settings,obstacles){
  // Reuse the ground motor verbatim, disabling automatic jump/mantle here
  // because the rope transition owns the edge. Preserve the step plan
  // for the ordinary walking presenter and multiplayer snapshots.
  m.traversal=null;m.pace=Math.min(m.pace,.56);
  advanceMotion(m,dt,drive,faceOnly,null,settings,null,obstacles,m.lastJumpId??0,false,false,false);
  if(m.traversal){m.traversal=null;m.supportId="ground";m.step=null;m.velocityY=0;settleFeet(m,obstacles);}
  m.traversal=a;
}
// A rope span has one signed distance motor. Gravity applies only on
// a freely suspended sloped span; a reverse input changes to climbing.
function releaseRope(m,a,direction,strength,settings){
  const t=ropeTangent(a),speed=a.velocity??0,sw=a.swing,c=ropeContactAt(a.plan,a.progress);
  const next=ropeContactAt(a.plan,clamp(a.progress+Math.sign(speed)*.12,0,a.plan.length)).position;
  let vx=t.x*speed,vz=t.z*speed,vy=(next.y-c.position.y)*Math.abs(speed)/.12;
  if(sw&&a.plan.pivot){
    const p=swingRopePoint(a.plan,c.grip,c.along,sw),
      q=swingRopePoint(a.plan,c.grip,c.along,{...sw,angle:sw.angle+sw.speed*.01});
    vx+=(q.x-p.x)*100;vz+=(q.z-p.z)*100;vy+=(q.y-p.y)*100;
  }
  // Use measured root velocity when available (it already contains
  // both cable travel and pendulum velocity). No double-counting.
  if(a.releaseVelocity&&a.elapsed>.34){({x:vx,y:vy,z:vz}=a.releaseVelocity);}
  const speedLimit=Math.max(1,Math.hypot(vx,vz)/5.5);vx/=speedLimit;vz/=speedLimit;
  if(a.phase==="wall"){
    // A release on a cliff must leave the surface rather than run into it.
    const [nx,,nz]=c.normal,h=Math.hypot(nx,nz);
    if(h>.1){vx=nx/h*Math.max(.65,Math.abs(vx));vz=nz/h*Math.max(.65,Math.abs(vz));}
  }
  m.lastVelocity=v(vx,vz);m.supportId="rope";m.jumpBuffer=0;
  beginAir(m,direction,strength,settings,false);
  m.traversal.releasedRopeId=a.ropeId;
  m.velocityY=clamp(vy+.85,-3.2,3.0);
  return true;
}
function advanceSuspended(m,a,dt,direction,strength,settings,view,obstacles){
  const plan=a.plan,t=ropeTangent(a),input=dot(t,direction),contact=ropeContactAt(plan,a.progress),
    uphill=a.uphill,hang=plan.type==="hanging",balance=plan.type==="balance",
    moving=Math.abs(input)>.10&&a.elapsed>.18,sign=Math.sign(input),down=moving&&sign!==uphill,oldProgress=a.progress;
  if(moving)a.direction=sign;
  // Slow the slide before either bank: the same signed motor moves
  // through the foot-braced climb instead of rocketing up the wall.
  const ahead=ropeContactAt(plan,clamp(a.progress+(a.direction??a.entry)*.65,0,plan.length)),
    open=Math.min(contact.air??0,ahead.air??0),
    slideSpeed=lerp(.72,3.8,smooth((open-.15)/.75)),
    speed=balance?1.12:hang?.75:down||a.sliding?slideSpeed:.90;
  if(!hang&&!balance&&(down||a.sliding&&!(moving&&!down))&&(contact.air>.22||a.sliding)){
    a.sliding=true;
    const before=ropeContactAt(plan,Math.max(0,a.progress-.25)).grip,
      after=ropeContactAt(plan,Math.min(plan.length,a.progress+.25)).grip,
      grade=(after.y-before.y)/Math.max(.01,Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)),
      accel=Math.max(.2,grade*uphill*4.5);
    a.velocity= -uphill*lerp(Math.abs(a.velocity??0),clamp(Math.abs(a.velocity??0)+accel*dt,.45,speed),1-Math.exp(-dt/(speed<Math.abs(a.velocity??0)?.075:.018)));
    a.direction=-uphill;
  }else{
    a.sliding=false;
    a.velocity=lerp(a.velocity??0,moving?input*speed:0,1-Math.exp(-dt/(moving?.16:.11)));
  }
  if(Math.abs(a.velocity)<.014)a.velocity=0;
  if(a.elapsed>(a.airCatch?.32:.24))a.progress=clamp(a.progress+a.velocity*dt,0,plan.length);
  if(hang&&a.swing&&plan.pivot){
    const c=ropeContactAt(plan,a.progress),sw=a.swing,rad=Math.max(.45,Math.hypot(c.grip.x-plan.pivot.x,c.grip.y-plan.pivot.y,c.grip.z-plan.pivot.z)),
      drive=direction.x*(sw.driveX??sw.x)+direction.z*(sw.driveZ??sw.z),
      nextSpeed=clamp(sw.speed+(-9.81/rad*Math.sin(sw.angle)+drive*2.8-sw.speed*.27)*dt,-2.9,2.9),
      angle=clamp(sw.angle+nextSpeed*dt,sw.driveX!==undefined?0:-1.14,1.14);
    if(c.along>plan.pivotS+.25&&c.air>.35){
      const old={...sw};sw.angle=angle;sw.speed=nextSpeed;
      const p=sampleRopeMotion(a).position;
      const hit=sweepContact(obstacles,m.position,p,bodyRadius-.04,h=>h.maxY>Math.min(m.position.y,p.y)+.08&&h.minY<Math.max(m.position.y,p.y)+1.20);
      if(hit||p.y<surfaceAt(p.x,p.z).y-.02){sw.angle=old.angle;sw.speed=-old.speed*.28;}
      if(Math.abs(angle)>=1.14||sw.driveX!==undefined&&angle<=0&&sw.speed<0)sw.speed*=-.3;
    }else{sw.angle*=Math.exp(-dt*8);sw.speed*=Math.exp(-dt*8);}
  }
  a.travel+=Math.abs(a.progress-oldProgress);
  const sample=sampleRopeMotion(a),prior=m.position;
  if(!balance&&contact.air>.30&&sweepContact(obstacles,prior,sample.position,bodyRadius-.045,h=>h.maxY>Math.min(prior.y,sample.position.y)+.10&&h.minY<Math.max(prior.y,sample.position.y)+1.45)){
    a.progress=oldProgress;a.velocity=0;a.sliding=false;view?.traverse?.(dt,m,a,obstacles);return true;
  }
  m.position=sample.position;m.yaw+=angleDelta(m.yaw,sample.yaw)*(1-Math.exp(-dt/.12));
  a.releaseVelocity={x:(m.position.x-prior.x)/Math.max(.001,dt),y:(m.position.y-prior.y)/Math.max(.001,dt),z:(m.position.z-prior.z)/Math.max(.001,dt)};
  m.lastVelocity=v(a.releaseVelocity.x,a.releaseVelocity.z);
  view?.traverse?.(dt,m,a,obstacles);
  const reached=a.elapsed>.32&&(a.progress<=.00001&&input<-.10||a.progress>=plan.length-.00001&&(input>.10||a.sliding&&uphill<0)||a.progress<=.00001&&a.sliding&&uphill>0);
  if(reached){
    // Retain the final hand contact through a brief planted exit instead
    // of switching to a relaxed rig on the exact endpoint frame.
    if(!balance&&!hang){a.exitElapsed=(a.exitElapsed??0)+dt;if(a.exitElapsed<.24){a.velocity=0;return true;}}
    if(plan.dangling&&a.progress>=plan.length-.001&&m.position.y>surfaceAt(m.position.x,m.position.z).y+.20){releaseRope(m,a,direction,strength,settings);return true;}
    m.traversal=null;m.supportId="ground";m.position.y=surfaceAt(m.position.x,m.position.z).y;m.velocityY=0;
    settleFeet(m,obstacles);m.lastSpeed=Math.min(1.5,Math.abs(a.velocity));m.lastVelocity=scale(t,a.velocity<0?-m.lastSpeed:m.lastSpeed);
    m.walking=m.lastSpeed>.20;m.pace=Math.min(m.pace,.56);m.idleTime=0;
  }else a.exitElapsed=0;
  return true;
}
function trySwingFromCliff(m,a,direction,contact){
  if(!a.plan.freeEnd||a.plan.type!=="climb"||a.phase!=="wall"||contact.wall<.62)return false;
  const t=ropeTangent(a),cross=direction.x*(-t.z)+direction.z*t.x;
  if(Math.abs(cross)<.73||Math.abs(dot(t,direction))>.30)return false;
  const {plan}=a;
  // Find the last supported cable point at the lip ABOVE the climber.
  // The free tail is allowed to lift off the surface; a tied lower end
  // may never enter this mode. Select an actual point on the rope.
  let pivot=null,pivotS=0,along=0;
  for(let i=0;i<plan.rope.length;i++){
    const p=plan.rope[i];if(i)along+=Math.hypot(p.x-plan.rope[i-1].x,p.y-plan.rope[i-1].y,p.z-plan.rope[i-1].z);
    if(along>=contact.along-.35)break;
    if(p.y-contact.grip.y>1.0&&terrainNormal(p.x,p.z)[1]>.76&&p.y-surfaceAt(p.x,p.z).y<.30){pivot=p;pivotS=along;}
  }
  if(!pivot)return false;
  const n=contact.normal,h=Math.hypot(n[0],n[2]);if(h<.1)return false;
  const air=plan.grips.map((g,i)=>smooth((pivot.y-g.y-.25)/.85)*smooth((i/(plan.grips.length-1)*plan.ropeLength-pivotS)/.65));
  // Convert the free tail only. Ground/wall approach remains the
  // existing route, so climbing back to the lip remains possible.
  const points=plan.points.map((p,i)=>({...p,y:lerp(p.y,Math.max(surfaceAt(p.x,p.z).y,plan.grips[i].y-1.02),air[i])}));
  let total=0;for(let i=1;i<points.length;i++)total+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y,points[i].z-points[i-1].z);
  // Map arc fraction to the same cable segment on the suspended root path.
  const wanted=contact.along/plan.ropeLength*(points.length-1);let progress=0;
  for(let i=1;i<points.length&&i<=Math.ceil(wanted);i++)progress+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y,points[i].z-points[i-1].z)*clamp(wanted-i+1,0,1);
  a.plan={...plan,type:"hanging",points,air,pivot,pivotS,length:total,dangling:true};
  a.progress=progress;a.phase="span";a.mount={...m.position};a.mountYaw=m.yaw;a.elapsed=0;a.velocity=0;
  a.spanSide=dot(v(-t.z,t.x),sub(m.position,contact.grip))>=0?1:-1;
  // Swing outward from the face. Left/right pump this plane, up/down
  // changes the length using the same signed cable distance.
  a.swing={x:n[0]/h,z:n[2]/h,angle:0,speed:.42,driveX:-t.z*Math.sign(cross),driveZ:t.x*Math.sign(cross)};
  return true;
}
function advanceRope(m,a,dt,direction,strength,settings,view,obstacles){
  a.elapsed+=dt;
  if(suspendedRope(a.plan))return advanceSuspended(m,a,dt,direction,strength,settings,view,obstacles);
  const tangent=ropeTangent(a),input=dot(tangent,direction),climbing=a.plan.type==="climb",
    uphill=a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1),moving=Math.abs(input)>.10&&a.elapsed>.18,
    downward=moving&&Math.sign(input)!==uphill,sign=moving?Math.sign(input):(a.direction??a.entry),
    contact=ropeContactAt(a.plan,a.progress);
  if(trySwingFromCliff(m,a,direction,contact)){view?.traverse?.(dt,m,a,obstacles);return true;}
  if(moving)a.direction=sign;
  if(climbing&&moving)a.rappel=lerp(a.rappel??0,downward?1:0,1-Math.exp(-dt/.19));
  a.phase??=a.plan.type!=="balance"&&contact.wall<.20?"ground":"wall";
  if(a.phase==="ground"){
    if(moving&&a.groundGripSign!==sign)chooseGroundRopeHand(m,a,sign);
    const ahead=ropeContactAt(a.plan,clamp(a.progress+sign*.51,0,a.plan.length));
    // Stop on the safe bank and turn towards the cliff BEFORE stepping
    // over the edge. Both hands engage during this planted pivot.
    if(climbing&&moving&&(ahead.wall>.24||contact.wall>.14)){
      a.phase="edge";a.edgeElapsed=0;a.edgeDirection=sign;a.edgeWeight=0;
    }else{
      const goal=ropeContactAt(a.plan,clamp(a.progress+sign*.40,0,a.plan.length)).position,
        toward=sub(goal,m.position),len=length(toward),
        steer=len>.035?scale(toward,Math.min(.58,Math.abs(input))/len):scale(tangent,sign*Math.min(.58,Math.abs(input)));
      const old=m.position,prior=a.progress;
      ropeGroundStep(m,a,dt,moving?steer:v(),false,settings,obstacles);
      a.progress=projectRopeWalk(a.plan,m.position,a.progress);
      a.travel+=distance(old,m.position);a.velocity=(a.progress-prior)/Math.max(dt,.001);
      if(moving&&(a.progress<=.12&&sign<0||a.progress>=a.plan.length-.12&&sign>0)){
        const endpoint=sign<0?a.plan.a:a.plan.b;
        if(distance(m.position,endpoint)<.34){m.traversal=null;m.supportId="ground";return true;}
      }
      view?.traverse?.(dt,m,a,obstacles);return true;
    }
  }
  if(a.phase==="edge"){
    a.edgeElapsed+=dt;
    if(moving&&sign!==a.edgeDirection){
      a.phase="ground";a.edgeWeight=0;view?.traverse?.(dt,m,a,obstacles);return true;
    }
    const target=ropeContactAt(a.plan,clamp(a.progress+a.edgeDirection*.65,0,a.plan.length)),
      n=target.normal,h=Math.hypot(n[0],n[2]),facing=h>.12?v(-n[0]/h,-n[2]/h):scale(tangent,uphill),
      yaw=Math.atan2(-facing.x,-facing.z);
    a.edgeWeight=smooth(a.edgeElapsed/.46);a.velocity=0;
    ropeGroundStep(m,a,dt,scale(facing,.36),true,settings,obstacles);
    a.progress=projectRopeWalk(a.plan,m.position,a.progress);
    if(a.edgeElapsed>.42&&Math.abs(angleDelta(m.yaw,yaw))<.16&&!m.step&&moving){
      a.phase="wall";a.wallMount={...m.position};a.wallElapsed=0;a.wasWall=false;
      m.step=null;m.supportId=null;m.walking=false;a.edgeWeight=1;
    }
    view?.traverse?.(dt,m,a,obstacles);return true;
  }
  a.wallElapsed=(a.wallElapsed??0)+dt;
  const wall=climbing?contact.wall:0;
  if(wall>.42)a.wasWall=true;
  // Walk naturally out of the climb: feet take over while the lower hand
  // remains on the strand. Do not make the player mime climbing on grass.
  if(a.plan.type!=="balance"&&a.wasWall&&wall<.10&&moving&&ropeContactAt(a.plan,clamp(a.progress+sign*.25,0,a.plan.length)).wall<.12&&
      Math.abs(m.position.y-surfaceAt(m.position.x,m.position.z).y)<.25&&!steepTerrain(m.position.x,m.position.z)&&!steepTerrain(m.position.x+tangent.x*sign*.12,m.position.z+tangent.z*sign*.12)){
    a.phase="ground";a.edgeWeight=0;delete a.wallMount;chooseGroundRopeHand(m,a,sign);m.supportId="ground";m.position.y=surfaceAt(m.position.x,m.position.z).y;
    m.step=null;m.walking=false;m.lastSpeed=0;m.lastVelocity=v();settleFeet(m,obstacles);
    view?.traverse?.(dt,m,a,obstacles);return true;
  }
  const speed=climbing?lerp(1.18,downward?1.25:.82,wall):a.plan.type==="balance"?1.35:1.65,
    desired=moving?input*speed:0,tau=moving?.12:.065;
  a.velocity=lerp(a.velocity??0,desired,1-Math.exp(-dt/tau));
  if(Math.abs(a.velocity)<.014)a.velocity=0;
  if(a.elapsed>.24){
    const next=clamp(a.progress+a.velocity*dt,0,a.plan.length);
    a.travel+=Math.abs(next-a.progress);a.progress=next;
  }
  const sample=sampleRopeMotion(a);m.position=sample.position;m.yaw+=angleDelta(m.yaw,sample.yaw)*(1-Math.exp(-dt/.065));
  view?.traverse?.(dt,m,a,obstacles);
  if(a.elapsed>.32&&(a.progress<=.00001&&input<-.10||a.progress>=a.plan.length-.00001&&input>.10)){
    if(a.progress>=a.plan.length-.00001&&a.plan.dangling&&m.position.y>surfaceAt(m.position.x,m.position.z).y+.20){
      m.lastVelocity=scale(tangent,.55);beginAir(m,direction,strength,settings,false);return true;
    }
    m.traversal=null;m.supportId="ground";m.position.y=surfaceAt(m.position.x,m.position.z).y;m.velocityY=0;settleFeet(m,obstacles);
    m.lastSpeed=m.lastFlight=m.lastTurn=0;m.lastVelocity=v();m.walking=false;m.pace=0;m.idleTime=0;
  }
  return true;
}
function advanceTraversal(m,dt,direction,strength,settings,view,obstacles,automatic=false){
  const a=m.traversal;
  if(a.kind==="rope")return advanceRope(m,a,dt,direction,strength,settings,view,obstacles);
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
export function advanceMotion(m,dt,direction,faceOnly=false,carrying=null,settings=walkDefaults,view=null,obstacles=null,jumpId=0,jumpAllowed=true,lowStepAllowed=true,automatic=false){
  const strength=clamp(Math.hypot(direction.x,direction.z),0,carrying==="pot"?.48:1);
  m.pace=lerp(m.pace,strength,1-Math.exp(-dt/.16));
  updateSlopeMomentum(m,dt,direction,strength,faceOnly,carrying);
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
