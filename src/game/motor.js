import { nearRock, resolveMove } from "./collision.js";
import { clamp, lerp, smooth, angleDelta } from "../math.js";

// Planar motion, the same planted contacts and step planner on host and client.
// All state is JSON data, including an in-progress step.
const v=(x=0,z=0)=>({x,y:0,z}),add=(a,b)=>v(a.x+b.x,a.z+b.z),sub=(a,b)=>v(a.x-b.x,a.z-b.z);
const scale=(a,n)=>v(a.x*n,a.z*n),length=a=>Math.hypot(a.x,a.z),distance=(a,b)=>length(sub(a,b)),dot=(a,b)=>a.x*b.x+a.z*b.z;
const mix=(a,b,t)=>v(lerp(a.x,b.x,t),lerp(a.z,b.z,t));
const cubic=(t,a,b)=>t*t*(3-2*t)+t*(1-t)**2*a-t*t*(1-t)*b;
const other=side=>side==="L"?"R":"L";
export const walkDefaults={speed:1.15,stride:.30,height:.07};
export const stanceDimensions={ankleY:.095,hipY:.45,width:.113};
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
const lateral=(a,side)=>v(Math.cos(a)*width*(side==="L"?1:-1),-Math.sin(a)*width*(side==="L"?1:-1));
const absoluteFoot=(center,a,side)=>add(center,lateral(a,side));
function footPivot(anchor,a,pitch){
  const z=pitch>=0?.081:-.193;
  const lift=-ankleY*(1-Math.cos(pitch))+z*Math.sin(pitch);
  const dz=z*(1-Math.cos(pitch))+ankleY*Math.sin(pitch);
  return {point:add(anchor,v(dz*Math.sin(a),dz*Math.cos(a))),lift,pitch,yaw:a};
}
export function createMotion(x=0,z=0,yaw=0){
  const position=v(x,z),feet={};
  for(const side of ["L","R"])feet[side]={point:absoluteFoot(position,yaw,side),yaw,lift:0,pitch:0,heel:0,grounded:true};
  return {position,yaw,feet,step:null,next:"L",walking:false,pace:0,lastSpeed:0,lastFlight:0,lastEnergy:0,lastTurn:0,lastVelocity:v(),idleTime:0,idleShift:0};
}
function begin(m,direction,strength,faceOnly,settings,obstacles){
  const {yaw,feet,lastSpeed,lastVelocity,lastTurn,lastFlight,lastEnergy,idleShift}=m;
  const targetYaw=strength===0?yaw:Math.atan2(-direction.x,-direction.z);
  const stopping=strength===0||(faceOnly&&Math.abs(angleDelta(yaw,targetYaw))<.075),first=!m.walking,start={...m.position};
  if(stopping&&!m.walking)return;
  const desired=stopping?yaw:targetYaw,change=angleDelta(yaw,desired);
  const braking=lastSpeed>1.65&&(stopping||Math.abs(change)>Math.PI/4),settling=stopping&&!braking;
  const swing=m.next,support=other(swing),gait=gaitAt(Math.max(.06,strength),settings);
  let end,yawEnd=yaw,goal,stepDistance=0,turnOnly=false,flight=gait.flight,energy=gait.energy;
  if(settling){
    yawEnd=feet[support].yaw;end=sub(feet[support].point,lateral(yawEnd,support));goal=absoluteFoot(end,yawEnd,swing);flight=0;energy=0;
  }else{
    const limit=braking?Math.PI/6:Math.PI/3;
    yawEnd=yaw+clamp(change,-limit,limit);turnOnly=faceOnly||Math.abs(change)>Math.PI/3;
    flight*=clamp(1-Math.abs(change)*1.4,0,1);energy*=turnOnly?.22:1;
    if(braking){flight=0;energy=.65;}
    stepDistance=braking?clamp(lastSpeed*.115,.12,.30):turnOnly?0:gait.stride*(first?.5:1)*(1-Math.abs(change)*.45);
    end=add(start,scale(forward(braking?yaw:yawEnd),stepDistance));
    const supportOffset=sub(add(end,lateral(yawEnd,support)),feet[support].point);
    const supportRange=.22+.025*flight+.055*flight*flight,n=length(supportOffset);
    if(n>supportRange)end=sub(end,scale(supportOffset,1-supportRange/n));
    goal=add(absoluteFoot(end,yawEnd,swing),scale(forward(yawEnd),braking?.045:turnOnly?0:Math.min(stepDistance,distance(start,end))*(.5-.08*flight)));
  }
  if(obstacles?.length){
    const requested=end;
    end=resolveMove(obstacles,start,end);
    if(end!==requested){
      if(!settling&&!braking&&!turnOnly&&distance(start,end)<.008){
        if(Math.abs(angleDelta(yaw,yawEnd))>.075){turnOnly=true;flight=0;energy=.22;}
        else{begin(m,direction,0,false,settings,obstacles);return;}
      }
      // Feet retain their planted contact; only the new swing goal is adjusted.
      goal=add(goal,sub(end,requested));
    }
    goal=resolveMove(obstacles,end,goal,.075,false);
  }
  const duration=settling?(faceOnly?.20:.28):braking?clamp(2*distance(start,end)/lastSpeed,.18,.30):turnOnly?.19:clamp(gait.stride/gait.speed,.16,.58);
  const move=sub(end,start),dist=length(move),average=dist/duration,heading=dist>1e-6?scale(move,1/dist):v();
  const along=dot(lastVelocity,heading);
  let curve=dist>1e-6?scale(sub(lastVelocity,scale(heading,along)),duration):v();
  const curveLength=length(curve);if(curveLength>.09)curve=scale(curve,.09/curveLength);
  // A curving stride may bow into a rock even if its endpoints clear.
  if(obstacles?.length&&curveLength>1e-6&&nearRock(obstacles,start,end))curve=v();
  const startSlope=average>1e-6?clamp(along/average,0,2):0,endSlope=settling||braking?0:1;
  const turnAngle=angleDelta(yaw,yawEnd),angularSpeed=turnAngle/duration;
  const turnStart=Math.abs(angularSpeed)>1e-5?clamp(lastTurn/angularSpeed,0,1.7):0;
  const turnEnd=turnOnly&&Math.abs(change)>(braking?Math.PI/6:Math.PI/3)+.01?1:0;
  const heelPitch=settling?0:turnOnly?.025:.13*(1-.62*flight),landing=footPivot(goal,yawEnd,heelPitch);
  m.step={start,end,yawStart:yaw,yawEnd,swing,support,from:{...feet[swing].point},fromYaw:feet[swing].yaw,fromLift:feet[swing].lift,fromPitch:feet[swing].pitch,
    goal,landing,heelPitch,elapsed:0,duration,first,settling,braking,turnOnly,flight,energy,initialShift:idleShift,acceleration:(average*endSlope-lastSpeed)/duration,
    fromFlight:lastFlight,fromEnergy:lastEnergy,gait,average,startSlope,endSlope,heading,curve,turnAngle,angularSpeed,turnStart,turnEnd,fromTurn:lastTurn};
  m.walking=true;m.idleTime=0;
}
// Sample the actual root and contacts. The renderer merely layers body pose.
function sample(m,t,settings){
  const s=m.step,travel=clamp(cubic(t,s.startSlope,s.endSlope),0,1);
  m.position=add(mix(s.start,s.end,travel),scale(s.curve,t*(1-t)**2));
  const yaw=m.yaw=s.yawStart+s.turnAngle*cubic(t,s.turnStart,s.turnEnd);
  const flight=s.flight,style=lerp(s.fromFlight,flight,smooth(t)),delay=.08*(1-flight),land=.90+.10*Math.sqrt(flight);
  const swingT=clamp((t-delay)/(land-delay),0,1),swingBlend=smooth(swingT),arc=Math.sin(Math.PI*swingT)**2;
  const swingPoint=add(mix(s.from,s.landing.point,swingBlend),scale(lateral(yaw,s.swing),(.012+.013*style)*arc/width));
  const liftArc=Math.sin(Math.PI*swingT**(.94-.08*style))**2;
  const pitch=lerp(s.fromPitch,s.heelPitch,swingBlend)-.16*Math.sin(Math.PI*2*swingT)*Math.sin(Math.PI*swingT);
  const lift=Math.max(footPivot(v(),0,pitch).lift,lerp(s.fromLift,s.landing.lift,swingBlend)+(s.settling?settings.height*.45:s.turnOnly?.032:s.gait.height)*liftArc);
  const swingYaw=s.fromYaw+angleDelta(s.fromYaw,s.yawEnd)*swingBlend,foot=m.feet[s.support];
  const heelPitch=foot.heel*(1-smooth(clamp(t/(.22-.10*flight),0,1)));
  const toeRoll=s.settling?0:smooth(clamp((t-(.82-.18*flight))/(.18+.18*flight),0,1));
  const supportPitch=heelPitch-(.12+.08*flight)*toeRoll,supportPose=footPivot(foot.point,foot.yaw,supportPitch);
  const release=s.settling?0:smooth(clamp((t-(.88-.18*flight))/(.12+.18*flight),0,1))*flight;
  const supportLift=supportPose.lift+.025*release,supportPoint=add(supportPose.point,scale(forward(foot.yaw),.038*release*release));
  Object.assign(s,{supportPoint,supportLift,supportPitch,swingPoint,swingLift:lift});
  return {[s.swing]:{point:swingPoint,lift,pitch,yaw:swingYaw,grounded:swingT===1},[s.support]:{point:supportPoint,lift:supportLift,pitch:supportPitch,yaw:foot.yaw,grounded:release<1e-5}};
}
export function advanceMotion(m,dt,direction,faceOnly=false,carrying=null,settings=walkDefaults,view=null,obstacles=null){
  const strength=clamp(Math.hypot(direction.x,direction.z),0,carrying==="pot"?.48:1);
  m.pace=lerp(m.pace,strength,1-Math.exp(-dt/.16));
  const lookYaw=strength>.06?Math.atan2(-direction.x,-direction.z):null;
  let remaining=dt,changed=false;
  while(remaining>1e-7){
    if(!m.step)begin(m,direction,strength>.06?Math.max(.06,m.pace,!m.walking?Math.min(strength,.44):0):0,faceOnly,settings,obstacles);
    const s=m.step;
    if(!s){
      m.idleTime+=remaining;const fade=smooth(clamp(m.idleTime/.8,0,1));
      m.idleShift=.017*Math.sin(m.idleTime*2*Math.PI/5.8)*fade;
      view?.idle?.(remaining,m);changed=true;break;
    }
    const elapsed=Math.min(remaining,Math.max(0,s.duration-s.elapsed));
    s.elapsed+=elapsed;remaining-=elapsed;
    const done=s.duration-s.elapsed<1e-7,t=done?1:s.elapsed/s.duration,targets=sample(m,t,settings);
    view?.step?.(t,elapsed,lookYaw,m,targets);changed=true;
    if(!done)break;
    if(!s.turnOnly&&!s.settling&&!s.braking&&s.flight>.25&&s.average>1.45)view?.footfall?.(s.goal,s.heading,s.average);
    m.feet[s.swing]={point:s.goal,yaw:s.yawEnd,lift:0,pitch:0,heel:s.heelPitch};
    const old=m.feet[s.support];
    m.feet[s.support]={point:s.supportPoint,yaw:old.yaw,lift:s.supportLift,pitch:s.supportPitch,heel:0};
    m.next=other(s.swing);m.lastSpeed=s.average*s.endSlope;m.lastVelocity=scale(s.heading,m.lastSpeed);
    m.lastTurn=s.angularSpeed*s.turnEnd;m.lastFlight=s.flight;m.lastEnergy=s.energy;m.step=null;
    if(s.settling){
      Object.assign(m,{walking:false,idleTime:0,idleShift:0,pace:0,lastSpeed:0,lastFlight:0,lastEnergy:0,lastTurn:0,lastVelocity:v()});
      view?.settled?.();
    }
  }
  return changed;
}
export function paceName(m,settings=walkDefaults){
  const s=m.step;return s?(s.settling||s.braking?"Stopping":s.turnOnly?"Turning":s.gait.name):m.walking?gaitAt(m.pace,settings).name:"Idle";
}

// Presentation samples an authoritative plan at a fractional elapsed time.
// It cannot change the room or a predicted state.
export function presentMotion(motion,dt,view,lookYaw=null,settings=walkDefaults){
  if(!motion.step){
    const fade=smooth(clamp(motion.idleTime/.8,0,1));
    motion.idleShift=.017*Math.sin(motion.idleTime*2*Math.PI/5.8)*fade;
    view.idle(dt,motion);return;
  }
  const t=clamp(motion.step.elapsed/motion.step.duration,0,1);
  view.step(t,dt,lookYaw,motion,sample(motion,t,settings));
}
