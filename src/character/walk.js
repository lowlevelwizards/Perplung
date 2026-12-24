import { clamp, lerp, smooth, angleDelta } from "../math.js";
import { joints } from "./rig.js";
import { heldPoses } from "./held.js";

// A conservative smooth minimum avoids an abrupt kink at maximum leg reach.
const softMin=(a,b,k=.012)=>Math.min(a,b)-Math.max(0,k-Math.abs(a-b))**2/(4*k);
const cubic=(t,a,b)=>t*t*(3-2*t)+t*(1-t)**2*a-t*t*(1-t)*b;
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
export function createWalkController(character,onFootfall=null) {
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig;
  const {Vector3:V}=B;
  const ankleY=joints.ankleL[1][1],hipY=joints.hipL[1][1],width=joints.hipL[1][0];
  let feet={},step=null,next="L",yaw=0,walking=false,settings={...walkDefaults};
  let pace=0,lastSpeed=0,lastFlight=0,lastEnergy=0,lastTurn=0,lastVelocity=V.Zero();
  let idleTime=0,idleShift=0,resolvedFeet={},carrying=null,carry=0;
  const carryPose={...heldPoses.stone};
  // Presentation follows the feet, but does not inherit their full frequency.
  // One time-based response per upper-body bone; no competing rig or animation.
  const visual={pelvisY:hipY,spineScale:1,headScale:1,spine:V.Zero(),chest:V.Zero(),head:V.Zero()};
  function resetVisual(){
    visual.pelvisY=hipY;visual.spineScale=visual.headScale=1;
    for(const name of ["spine","chest","head"])visual[name].setAll(0);
  }
  const response=(dt,tau)=>1-Math.exp(-dt/tau);
  function smoothRotation(name,target,dt,tau,fade){
    const value=visual[name],alpha=response(dt,tau);
    value.set(lerp(value.x,target.x,alpha),lerp(value.y,target.y,alpha),lerp(value.z,target.z,alpha));
    bones[name].setRotation(value.scale(fade),B.Space.LOCAL);
  }
  function smoothVolume(name,target,dt,tau,fade){
    const key=name+"Scale",value=visual[key]=lerp(visual[key],target,response(dt,tau));
    const y=lerp(1,value,fade),radial=1/Math.sqrt(y);
    bones[name].setScale(new V(radial,y,radial));
  }
  const forward=a=>new V(-Math.sin(a),0,-Math.cos(a));
  const lateral=(a,side)=>new V(Math.cos(a)*width*(side==="L"?1:-1),0,-Math.sin(a)*width*(side==="L"?1:-1));
  const horizontal=p=>new V(p.x,0,p.z);
  const rotate=(v,a)=>new V(v.x*Math.cos(a)+v.z*Math.sin(a),v.y,-v.x*Math.sin(a)+v.z*Math.cos(a));
  const absoluteFoot=(center,a,side)=>center.add(lateral(a,side));
  // The sole in the bind mesh extends .193 forward and .081 behind the ankle.
  // Rotating around either ground contact moves the ankle rather than sliding the sole.
  function footPivot(anchor,a,pitch){
    const z=pitch>=0?.081:-.193;
    const lift=-ankleY*(1-Math.cos(pitch))+z*Math.sin(pitch);
    const dz=z*(1-Math.cos(pitch))+ankleY*Math.sin(pitch);
    return {point:anchor.add(rotate(new V(0,0,dz),a)),lift,pitch,yaw:a};
  }
  function solveContacts(center,pelvis,targets,blend){
    for(const side of ["L","R"]){
      const target=targets[side],local=rotate(target.point.subtract(center),-yaw);
      local.y=ankleY+target.lift;
      const hipX=pelvis.x+(side==="L"?width:-width);
      const reach=ik.chains["foot"+side].a+ik.chains["foot"+side].b-.00008;
      const horizontalSquared=(local.x-hipX)**2+local.z**2;
      pelvis.y=softMin(pelvis.y,local.y+Math.sqrt(Math.max(0,reach*reach-horizontalSquared)),Math.max(.00001,.012*blend));
      target.local=local;
    }
    bones.pelvis.setPosition(pelvis,B.Space.LOCAL);
    for(const side of ["L","R"]){
      const target=targets[side];
      ik.solve("foot"+side,target.local,B.Quaternion.RotationYawPitchRoll(angleDelta(yaw,target.yaw),target.pitch,0));
    }
    resolvedFeet=targets;
  }
  function reset(){
    step=null;next="L";walking=false;yaw=root.rotation.y;
    pace=0;lastSpeed=0;lastFlight=0;lastEnergy=0;lastTurn=0;lastVelocity.setAll(0);
    idleTime=0;idleShift=0;
    const center=horizontal(root.position);
    for(const side of ["L","R"]) feet[side]={point:absoluteFoot(center,yaw,side),yaw,lift:0,pitch:0,heel:0,grounded:true};
    resolvedFeet={L:{...feet.L},R:{...feet.R}};
    resetVisual();rig.setPose("relaxed");carryRest();
  }
  function configure(values){settings={...settings,...values};}
  function begin(direction,strength,faceOnly=false){
    const targetYaw=strength===0?yaw:Math.atan2(-direction.x,-direction.z);
    const stopping=strength===0||(faceOnly&&Math.abs(angleDelta(yaw,targetYaw))<.075),first=!walking,start=horizontal(root.position);
    if(stopping&&!walking)return;
    const desired=stopping?yaw:Math.atan2(-direction.x,-direction.z),change=angleDelta(yaw,desired);
    // Carry momentum through a real braking step when running or reversing.
    const braking=lastSpeed>1.65&&(stopping||Math.abs(change)>Math.PI/4);
    const settling=stopping&&!braking;
    const swing=next,support=other(swing),gait=gaitAt(Math.max(.06,strength),settings);
    let end,yawEnd=yaw,goal,stepDistance=0,turnOnly=false,flight=gait.flight,energy=gait.energy;
    if(settling){
      yawEnd=feet[support].yaw;
      end=feet[support].point.subtract(lateral(yawEnd,support));
      goal=absoluteFoot(end,yawEnd,swing);
      flight=0;energy=0;
    }else{
      const limit=braking?Math.PI/6:Math.PI/3;
      yawEnd=yaw+clamp(change,-limit,limit);
      // At speed, brake into a turn; sharp changes still use real steps.
      turnOnly=faceOnly||Math.abs(change)>Math.PI/3;
      const turnScale=clamp(1-Math.abs(change)*1.4,0,1);
      flight*=turnScale;
      energy*=turnOnly?.22:1;
      if(braking){flight=0;energy=.65;}
      stepDistance=braking?clamp(lastSpeed*.115,.12,.30):turnOnly?0:gait.stride*(first?.5:1)*(1-Math.abs(change)*.45);
      const heading=braking?yaw:yawEnd;
      end=start.add(forward(heading).scale(stepDistance));
      // A sharp turn can leave the old support behind the new heading.
      // Shift the body over that contact instead of forcing a deep squat.
      const supportOffset=end.add(lateral(yawEnd,support)).subtract(feet[support].point);
      const supportRange=.22+.025*flight+.055*flight*flight,length=supportOffset.length();
      if(length>supportRange)end.subtractInPlace(supportOffset.scale(1-supportRange/length));
      goal=absoluteFoot(end,yawEnd,swing).add(forward(yawEnd).scale(braking?.045:turnOnly?0:Math.min(stepDistance,V.Distance(start,end))*(.5-.08*flight)));
    }
    const duration=settling?(faceOnly?.20:.28):braking?clamp(2*V.Distance(start,end)/lastSpeed,.18,.30):turnOnly?.19:clamp(gait.stride/gait.speed,.16,.58);
    const move=end.subtract(start),distance=move.length(),average=distance/duration;
    const heading=distance>1e-6?move.scale(1/distance):V.Zero();
    const along=V.Dot(lastVelocity,heading);
    // Carry lateral momentum into a small arc instead of an angular corner.
    const curve=distance>1e-6?lastVelocity.subtract(heading.scale(along)).scale(duration):V.Zero();
    const curveLength=curve.length();if(curveLength>.09)curve.scaleInPlace(.09/curveLength);
    const startSlope=average>1e-6?clamp(along/average,0,2):0;
    const endSlope=settling||braking?0:1;
    const turnAngle=angleDelta(yaw,yawEnd),angularSpeed=turnAngle/duration;
    const turnStart=Math.abs(angularSpeed)>1e-5?clamp(lastTurn/angularSpeed,0,1.7):0;
    const turnEnd=turnOnly&&Math.abs(change)>(braking?Math.PI/6:Math.PI/3)+.01?1:0;
    const heelPitch=settling?0:turnOnly?.025:.13*(1-.62*flight);
    const landing=footPivot(goal,yawEnd,heelPitch);
    step={start,end,yawStart:yaw,yawEnd,swing,support,from:feet[swing].point.clone(),
      fromYaw:feet[swing].yaw,fromLift:feet[swing].lift,fromPitch:feet[swing].pitch,
      goal,landing,heelPitch,elapsed:0,duration,first,settling,braking,turnOnly,flight,energy,initialShift:idleShift,acceleration:(average*endSlope-lastSpeed)/duration,
      fromFlight:lastFlight,fromEnergy:lastEnergy,gait,average,startSlope,endSlope,heading,curve,turnAngle,angularSpeed,turnStart,turnEnd,fromTurn:lastTurn};
    walking=true;idleTime=0;
  }
  function renderStep(t,dt,lookYaw){
    const s=step;
    const travel=clamp(cubic(t,s.startSlope,s.endSlope),0,1);
    const center=V.Lerp(s.start,s.end,travel).addInPlace(s.curve.scale(t*(1-t)**2));
    root.position.x=center.x;root.position.z=center.z;
    yaw=s.yawStart+s.turnAngle*cubic(t,s.turnStart,s.turnEnd);
    root.rotation.y=yaw;

    const flight=s.flight,style=lerp(s.fromFlight,flight,smooth(t));
    const delay=.08*(1-flight),land=.90+.10*Math.sqrt(flight);
    const swingT=clamp((t-delay)/(land-delay),0,1),swingBlend=smooth(swingT);
    const swingSign=s.swing==="L"?1:-1;
    const arc=Math.sin(Math.PI*swingT)**2;
    // A little outward sweep and an earlier lift give the foot an arc,
    // while its contact endpoints remain exactly where the step planner put them.
    const swingPoint=V.Lerp(s.from,s.landing.point,swingBlend)
      .addInPlace(lateral(yaw,s.swing).scale((.012+.013*style)*arc/width));
    const liftArc=Math.sin(Math.PI*swingT**(.94-.08*style))**2;
    const pitch=lerp(s.fromPitch,s.heelPitch,swingBlend)-.16*Math.sin(Math.PI*2*swingT)*Math.sin(Math.PI*swingT);
    const minimumLift=footPivot(V.Zero(),0,pitch).lift;
    const lift=Math.max(minimumLift,lerp(s.fromLift,s.landing.lift,swingBlend)+
      (s.settling?settings.height*.45:s.turnOnly?.032:s.gait.height)*liftArc);
    const swingYaw=s.fromYaw+angleDelta(s.fromYaw,s.yawEnd)*swingBlend;
    const foot=feet[s.support];
    const heelPitch=foot.heel*(1-smooth(clamp(t/(.22-.10*flight),0,1)));
    const toeRoll=s.settling?0:smooth(clamp((t-(.82-.18*flight))/(.18+.18*flight),0,1));
    const supportPitch=heelPitch-(.12+.08*flight)*toeRoll;
    const supportPose=footPivot(foot.point,foot.yaw,supportPitch);
    const release=s.settling?0:smooth(clamp((t-(.88-.18*flight))/(.12+.18*flight),0,1))*flight;
    const supportLift=supportPose.lift+.025*release;
    const supportPoint=supportPose.point.add(forward(foot.yaw).scale(.038*release*release));
    const blend=s.settling?1-smooth(t):s.first?smooth(t):1;
    const phase=Math.PI*t,energy=lerp(s.fromEnergy,s.energy,smooth(t));
    // At high cadence, smaller vertical excursions preserve the sense of
    // travel rather than making the torso oscillate at the running foot rate.
    const elasticity=1-.65*style;
    const shift=-swingSign*.024*Math.sin(phase)*blend*(1-.55*style)+(s.first?s.initialShift*(1-smooth(t)):0);
    const spring=Math.sin(phase)**2;
    const nominalY=hipY+(-.048-.013*style+(.030-.018*style)*spring)*blend;
    visual.pelvisY=lerp(visual.pelvisY,nominalY,response(dt,.045));
    const settlingFade=s.settling?1-smooth(clamp((t-.65)/.35,0,1)):1;
    const pelvis=new V(shift,lerp(hipY,visual.pelvisY,settlingFade),0);
    const targets={
      [s.swing]:{point:swingPoint,lift,pitch,yaw:swingYaw,grounded:swingT===1},
      [s.support]:{point:supportPoint,lift:supportLift,pitch:supportPitch,yaw:foot.yaw,grounded:release<1e-5}
    };
    solveContacts(center,pelvis,targets,blend);
    // Layer motion at different phases. The arm swing follows the stride,
    // and the wrists and oversized head follow a little later.
    const cycle=swingSign*Math.cos(phase),armCycle=swingSign*Math.cos(phase-.22);
    const handCycle=swingSign*Math.cos(phase-.45),headCycle=swingSign*Math.cos(phase-.38);
    const turnRate=lerp(s.fromTurn,s.angularSpeed*s.turnEnd,smooth(t))+
      Math.sin(phase)*s.angularSpeed*(1-s.turnEnd);
    const bank=clamp(turnRate*.019,-.065,.065)*blend;
    const bodyRoll=.045*shift/.024+bank;
    const impact=Math.cos(2*phase-.42);
    // Tiny volume-preserving deformation follows a continuous time response.
    // At a run, it is deliberately quieter than at a walk.
    const squash=(.020-.011*style)*blend*energy;
    smoothVolume("spine",1-squash*impact,dt,.075,settlingFade);
    smoothVolume("head",1-(.014-.007*style)*blend*energy*Math.cos(2*phase-.85),dt,.115,settlingFade);
    let lookDelta=lookYaw===null?0:angleDelta(yaw,lookYaw);
    // Hold the chosen side near a 180-degree reversal, rather than flipping
    // the gaze when the thumbstick crosses the angle wrap.
    if(Math.abs(lookDelta)>Math.PI-.12&&Math.abs(s.turnAngle)>.01)
      lookDelta=Math.sign(s.turnAngle)*Math.abs(lookDelta);
    const look=clamp(lookDelta,-.64,.64);
    const inertia=clamp(-s.acceleration*.012,-.075,.075)*Math.sin(phase);
    smoothRotation("spine",new V((.018-.15*style)*blend+inertia,.055*cycle*energy*elasticity+look*.11,bodyRoll),dt,.075,settlingFade);
    smoothRotation("chest",new V((.01-.08*style)*blend+.021*Math.sin(2*phase-.42)*blend*energy*elasticity,
      .046*armCycle*energy*elasticity+look*.18,bank*.28),dt,.095,settlingFade);
    smoothRotation("head",new V((.06*style+.025*Math.sin(2*phase-1)*elasticity)*blend*energy,
      -.038*headCycle*energy*elasticity+look*.70,-bodyRoll*.60+.020*headCycle*energy*elasticity),dt,.065,settlingFade);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      const held=side==="R"?carry:0;
      const shoulderX=(.30+.04*style)*sign*armCycle*energy;
      bones["shoulder"+side].setRotation(new V(lerp(shoulderX,carryPose.pitch+shoulderX*.43,held),0,
        sign*lerp(-.98+(.07-.29*style)*blend+.025*armCycle*sign*energy,-carryPose.shoulder,held)),B.Space.LOCAL);
      bones["elbow"+side].setRotation(new V(0,sign*lerp(.12+(.12+.62*style)*energy+
        .09*handCycle*sign*energy,carryPose.elbow+.07*handCycle*sign*energy,held),0),B.Space.LOCAL);
      bones["wrist"+side].setRotation(new V(0,sign*(.065*handCycle*energy*(1-.5*style)*(1-held)+(carryPose.wrist+.04*handCycle*energy)*held),.02*cycle*energy*(1-.65*held)),B.Space.LOCAL);
    }
    s.supportPoint=supportPoint;s.supportLift=supportLift;s.supportPitch=supportPitch;
    s.swingPoint=swingPoint;s.swingLift=lift;
  }
  function carryRest(dt=0){
    const alpha=dt>0?response(dt,.085):1;
    // The motor restores both arms, even following a two-handed action.
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="R"?carry:0;
      for(const [name,target] of [
        ["shoulder",new V(carryPose.pitch*held,0,-sign*lerp(.98,carryPose.shoulder,held))],
        ["elbow",new V(0,sign*lerp(.12,carryPose.elbow,held),0)],
        ["wrist",new V(0,sign*carryPose.wrist*held,0)]
      ]){
        const bone=bones[name+side],q=B.Quaternion.RotationYawPitchRoll(target.y,target.x,target.z);
        bone.setRotationQuaternion(B.Quaternion.Slerp(bone.getRotationQuaternion(B.Space.LOCAL),q,alpha),B.Space.LOCAL);
      }
    }
  }
  function idle(dt){
    idleTime+=dt;
    const fade=smooth(clamp(idleTime/.8,0,1));
    const sway=Math.sin(idleTime*2*Math.PI/5.8),breath=Math.sin(idleTime*2*Math.PI/3.7);
    idleShift=.017*sway*fade;
    const pelvis=new V(idleShift,hipY-(.013+.0025*breath)*fade,0);
    visual.pelvisY=pelvis.y;
    const center=horizontal(root.position);
    const targets={};
    for(const side of ["L","R"])targets[side]={point:feet[side].point,lift:0,pitch:0,yaw,grounded:true};
    solveContacts(center,pelvis,targets,fade);
    const glancePhase=clamp(((idleTime%10)-5)/2.8,0,1);
    const glance=.18*Math.sin(Math.PI*glancePhase)**2*(Math.floor(idleTime/10)%2?1:-1)*fade;
    smoothVolume("spine",1+.008*breath*fade,dt,.12,1);
    smoothVolume("head",1,dt,.12,1);
    smoothRotation("spine",new V(.007*breath*fade,.018*sway*fade,.028*sway*fade),dt,.12,1);
    smoothRotation("chest",new V(.012*breath*fade,glance*.18,0),dt,.14,1);
    smoothRotation("head",new V(.008*breath*fade,glance,-.016*sway*fade),dt,.14,1);
    carryRest(dt);
  }
  function update(dt,direction,faceOnly=false){
    const strength=clamp(Math.hypot(direction.x,direction.z),0,carrying==="pot"?.48:1);
    carry=lerp(carry,heldPoses[carrying]?1:0,response(dt,.10));
    if(heldPoses[carrying])for(const key of ["pitch","shoulder","elbow","wrist"])carryPose[key]=lerp(carryPose[key],heldPoses[carrying][key],response(dt,.10));
    pace=lerp(pace,strength,1-Math.exp(-dt/.16));
    const lookYaw=strength>.06?Math.atan2(-direction.x,-direction.z):null;
    let changed=false,remaining=dt;
    while(remaining>1e-7){
      if(!step)begin(direction,strength>.06?Math.max(.06,pace,!walking?Math.min(strength,.44):0):0,faceOnly);
      if(!step){idle(remaining);changed=true;break;}
      const advance=Math.min(remaining,Math.max(0,step.duration-step.elapsed));
      step.elapsed+=advance;remaining-=advance;
      const done=step.duration-step.elapsed<1e-7;
      renderStep(done?1:step.elapsed/step.duration,advance,lookYaw);
      changed=true;
      if(!done)break;
      if(onFootfall&&!step.turnOnly&&!step.settling&&!step.braking&&step.flight>.25&&step.average>1.45)
        onFootfall(step.goal,step.heading,step.average);
      feet[step.swing]={point:step.goal,yaw:step.yawEnd,lift:0,pitch:0,heel:step.heelPitch};
      const old=feet[step.support];
      feet[step.support]={point:step.supportPoint,yaw:old.yaw,lift:step.supportLift,pitch:step.supportPitch,heel:0};
      next=other(step.swing);
      lastSpeed=step.average*step.endSlope;lastVelocity=step.heading.scale(lastSpeed);
      lastTurn=step.angularSpeed*step.turnEnd;lastFlight=step.flight;lastEnergy=step.energy;
      const settled=step.settling;step=null;
      if(settled){walking=false;idleTime=0;idleShift=0;pace=0;lastSpeed=0;lastFlight=0;lastEnergy=0;lastTurn=0;lastVelocity.setAll(0);resetVisual();rig.setPose("relaxed");carryRest();}
    }
    return changed;
  }
  function posePelvis(pelvis){
    solveContacts(horizontal(root.position),pelvis,resolvedFeet,1);
  }
  function contacts(){return {feet,step,walking,resolvedFeet};}
  function paceName(){return step?((step.settling||step.braking)?"Stopping":step.turnOnly?"Turning":step.gait.name):walking?gaitAt(pace,settings).name:"Idle";}
  reset();
  return {update,reset,configure,contacts,posePelvis,paceName,setCarrying:kind=>{carrying=heldPoses[kind]||kind==="pot"?kind:null;}};
}
