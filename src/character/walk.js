import { joints } from "./rig.js";

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>t*t*(3-2*t);
const lerp=(a,b,t)=>a+(b-a)*t;
const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const other=side=>side==="L"?"R":"L";
export const walkDefaults={speed:1.15,stride:.30,height:.07};

// One continuous gait curve, not four separate animation systems.
// Each row is input, speed, step length, clearance, flight, arm energy.
const gaitCurve=[
  [.06,.23,.10,.025,0,.50],
  [.20,.55,.18,.040,0,.70],
  [.44,1.15,.30,.070,0,1],
  [.73,1.90,.40,.105,.54,1.12],
  [1,2.60,.46,.145,1,1.22]
];
export function gaitAt(input,settings=walkDefaults){
  const strength=clamp(input,.06,1);
  let i=1;while(i<gaitCurve.length-1&&strength>gaitCurve[i][0])i++;
  const a=gaitCurve[i-1],b=gaitCurve[i],t=(strength-a[0])/(b[0]-a[0]);
  const [,speed,stride,height,flight,energy]=a.map((n,k)=>lerp(n,b[k],t));
  return {speed:speed*settings.speed/walkDefaults.speed,
    stride:Math.min(.48,stride*settings.stride/walkDefaults.stride),
    height:Math.min(.16,height*settings.height/walkDefaults.height),flight,energy,
    name:strength<.32?"Relaxed walk":strength<.60?"Steady walk":strength<.86?"Jog":"Run"};
}

// World-space contacts remain authoritative through all paces. Only the
// active swing and a brief running toe-off may move an airborne foot.
export function createWalkController(character) {
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig;
  const {Vector3:V}=B;
  const ankleY=joints.ankleL[1][1],hipY=joints.hipL[1][1],width=joints.hipL[1][0];
  let feet={},step=null,next="L",yaw=0,walking=false,settings={...walkDefaults};
  let pace=0,lastSpeed=0,lastFlight=0,lastEnergy=0;
  const forward=a=>new V(-Math.sin(a),0,-Math.cos(a));
  const lateral=(a,side)=>new V(Math.cos(a)*width*(side==="L"?1:-1),0,-Math.sin(a)*width*(side==="L"?1:-1));
  const horizontal=p=>new V(p.x,0,p.z);
  const rotate=(v,a)=>new V(v.x*Math.cos(a)+v.z*Math.sin(a),v.y,-v.x*Math.sin(a)+v.z*Math.cos(a));
  const absoluteFoot=(center,a,side)=>center.add(lateral(a,side));
  function reset(){
    step=null;next="L";walking=false;yaw=root.rotation.y;
    pace=0;lastSpeed=0;lastFlight=0;lastEnergy=0;
    const center=horizontal(root.position);
    for(const side of ["L","R"]) feet[side]={point:absoluteFoot(center,yaw,side),yaw,lift:0,pitch:0};
    rig.setPose("relaxed");
  }
  function configure(values){settings={...settings,...values};}
  function begin(direction,strength){
    const settling=strength===0,first=!walking,start=horizontal(root.position);
    const swing=next,support=other(swing),gait=gaitAt(Math.max(.06,strength),settings);
    let end,yawEnd=yaw,goal,stepDistance=0,turnOnly=false,flight=gait.flight,energy=gait.energy;
    if(settling){
      if(!walking)return;
      yawEnd=feet[support].yaw;
      end=feet[support].point.subtract(lateral(yawEnd,support));
      goal=absoluteFoot(end,yawEnd,swing);
      flight=0;energy=0;
    }else{
      const desired=Math.atan2(-direction.x,-direction.z),change=angleDelta(yaw,desired);
      yawEnd=yaw+clamp(change,-Math.PI/4,Math.PI/4);
      // At speed, brake into a turn; sharp changes still use real steps.
      turnOnly=Math.abs(change)>Math.PI/4;
      const turnScale=clamp(1-Math.abs(change)*1.4,0,1);
      flight*=turnScale;
      energy*=turnOnly?.45:1;
      const braking=turnOnly&&lastSpeed>1.65;
      stepDistance=turnOnly?(braking?.10:0):gait.stride*(first?.5:1)*(1-Math.abs(change)*.45);
      const heading=braking?yaw:yawEnd;
      end=start.add(forward(heading).scale(stepDistance));
      // A sharp turn can leave the old support behind the new heading.
      // Shift the body over that contact instead of forcing a deep squat.
      const supportOffset=end.add(lateral(yawEnd,support)).subtract(feet[support].point);
      const supportRange=.22+.025*flight,length=supportOffset.length();
      if(length>supportRange)end.subtractInPlace(supportOffset.scale(1-supportRange/length));
      goal=absoluteFoot(end,yawEnd,swing).add(forward(yawEnd).scale(turnOnly?0:Math.min(stepDistance,V.Distance(start,end))*.5));
    }
    const duration=settling?.36:turnOnly?.28:clamp(gait.stride/gait.speed,.16,.58);
    const distance=V.Distance(start,end),average=distance/duration;
    // A bounded cubic changes speed between consecutive planted steps without
    // easing to a stop on every footfall.
    const startSlope=average>1e-6?clamp(lastSpeed/average,0,2):0;
    const endSlope=settling?0:1;
    step={start,end,yawStart:yaw,yawEnd,swing,support,from:feet[swing].point.clone(),
      fromYaw:feet[swing].yaw,fromLift:feet[swing].lift,fromPitch:feet[swing].pitch,
      goal,elapsed:0,duration,first,settling,turnOnly,flight,energy,
      fromFlight:lastFlight,fromEnergy:lastEnergy,gait,average,startSlope,endSlope};
    walking=true;
  }
  function renderStep(t){
    const s=step,t2=t*t,t3=t2*t;
    const travel=clamp(-2*t3+3*t2+(t3-2*t2+t)*s.startSlope+(t3-t2)*s.endSlope,0,1);
    const center=V.Lerp(s.start,s.end,travel);
    root.position.x=center.x;root.position.z=center.z;
    yaw=s.yawStart+angleDelta(s.yawStart,s.yawEnd)*smooth(t);
    root.rotation.y=yaw;

    const flight=s.flight,style=lerp(s.fromFlight,flight,smooth(t));
    const delay=s.fromLift>0?0:.12*(1-flight),land=.90+.10*Math.sqrt(flight);
    const swingT=clamp((t-delay)/(land-delay),0,1),swingBlend=smooth(swingT);
    const swingPoint=V.Lerp(s.from,s.goal,swingBlend);
    const arc=Math.sin(Math.PI*swingT)**2;
    const lift=s.fromLift*(1-swingBlend)+(s.settling?settings.height*.55:s.gait.height)*arc;
    const pitch=s.fromPitch*(1-swingBlend)+.20*Math.sin(Math.PI*2*swingT)*Math.sin(Math.PI*swingT);
    const swingYaw=s.fromYaw+angleDelta(s.fromYaw,s.yawEnd)*swingBlend;
    const toeOff=smooth(clamp((t-(1-(.14+.20*flight)))/(.14+.20*flight),0,1))*flight;
    const supportLift=.050*toeOff,supportPitch=-.17*toeOff;
    const supportPoint=feet[s.support].point.add(forward(feet[s.support].yaw).scale(.060*toeOff*toeOff));
    const blend=s.settling?1-smooth(t):s.first?smooth(t):1;
    const shift=(s.support==="L"?1:-1)*.018*Math.sin(Math.PI*t)*blend*(1-.35*style);
    const pelvis=new V(shift,hipY+(-.047+(.011+.012*style)*Math.sin(Math.PI*t)**2+.022*toeOff)*blend,0);
    const targets={};
    // Both endpoints must be reachable even with longer, faster strides.
    for(const side of ["L","R"]){
      const swing=side===s.swing,foot=swing?swingPoint:supportPoint;
      const local=rotate(foot.subtract(center),-yaw);
      local.y=ankleY+(swing?lift:supportLift);
      const hipX=pelvis.x+(side==="L"?width:-width);
      const reach=ik.chains["foot"+side].a+ik.chains["foot"+side].b-.00008;
      const horizontalSquared=(local.x-hipX)**2+local.z**2;
      pelvis.y=Math.min(pelvis.y,local.y+Math.sqrt(Math.max(0,reach*reach-horizontalSquared)));
      targets[side]={local,rotation:B.Quaternion.RotationYawPitchRoll(angleDelta(yaw,swing?swingYaw:feet[side].yaw),swing?pitch:supportPitch,0)};
    }
    bones.pelvis.setPosition(pelvis,B.Space.LOCAL);
    const swingSign=s.swing==="L"?1:-1,cycle=swingSign*Math.cos(Math.PI*t);
    const energy=lerp(s.fromEnergy,s.energy,smooth(t));
    bones.spine.setRotation(new V((.035-.14*style)*blend,(.045+.025*style)*cycle*energy,.03*shift/.018),B.Space.LOCAL);
    bones.chest.setRotation(new V((.025-.09*style)*blend,(.045+.025*style)*cycle*energy,0),B.Space.LOCAL);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      bones["shoulder"+side].setRotation(new V((.25+.10*style)*sign*cycle*energy,0,sign*(-.98+(.07-.29*style)*blend)),B.Space.LOCAL);
      bones["elbow"+side].setRotation(new V(0,sign*(.12+(.12+.62*style)*energy+.06*cycle*sign*energy),0),B.Space.LOCAL);
      const target=targets[side];
      ik.solve("foot"+side,target.local,target.rotation);
    }
    s.supportPoint=supportPoint;s.supportLift=supportLift;s.supportPitch=supportPitch;
    s.swingPoint=swingPoint;s.swingLift=lift;
  }
  function update(dt,direction){
    const strength=clamp(Math.hypot(direction.x,direction.z),0,1);
    pace=lerp(pace,strength,1-Math.exp(-dt/.16));
    let changed=false,remaining=dt;
    while(remaining>1e-7){
      if(!step)begin(direction,strength>.06?Math.max(.06,pace,!walking?Math.min(strength,.44):0):0);
      if(!step)break;
      const advance=Math.min(remaining,Math.max(0,step.duration-step.elapsed));
      step.elapsed+=advance;remaining-=advance;
      const done=step.duration-step.elapsed<1e-7;
      renderStep(done?1:step.elapsed/step.duration);
      changed=true;
      if(!done)break;
      feet[step.swing]={point:step.goal,yaw:step.yawEnd,lift:0,pitch:0};
      const old=feet[step.support];
      feet[step.support]={point:step.supportPoint,yaw:old.yaw,lift:step.supportLift,pitch:step.supportPitch};
      next=other(step.swing);
      lastSpeed=step.average*step.endSlope;lastFlight=step.flight;lastEnergy=step.energy;
      const settled=step.settling;step=null;
      if(settled){walking=false;pace=0;lastSpeed=0;lastFlight=0;lastEnergy=0;rig.setPose("relaxed");}
    }
    return changed;
  }
  function contacts(){return {feet,step,walking};}
  function paceName(){return step?(step.settling?"Stopping":step.turnOnly?"Turning":step.gait.name):walking?gaitAt(pace,settings).name:"Idle";}
  reset();
  return {update,reset,configure,contacts,paceName};
}
