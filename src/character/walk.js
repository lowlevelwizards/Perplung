import { joints } from "./rig.js";

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>t*t*(3-2*t);
const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const other=side=>side==="L"?"R":"L";
export const walkDefaults={speed:.62,stride:.21,height:.07};

// Foot contacts live in world space. A step commits one swing target while
// the other foot stays planted; only the shared rig resolves its pose.
export function createWalkController(character) {
  const B=BABYLON,{root,rig}=character,{bones,ik,skeleton}=rig;
  const {Vector3:V}=B;
  const ankleY=joints.ankleL[1][1],hipY=joints.hipL[1][1],width=joints.hipL[1][0];
  let feet={},step=null,next="L",yaw=0,walking=false,settings={...walkDefaults};
  const forward=a=>new V(-Math.sin(a),0,-Math.cos(a));
  const lateral=(a,side)=>new V(Math.cos(a)*width*(side==="L"?1:-1),0,-Math.sin(a)*width*(side==="L"?1:-1));
  const horizontal=p=>new V(p.x,0,p.z);
  const rotate=(v,a)=>new V(v.x*Math.cos(a)+v.z*Math.sin(a),v.y,-v.x*Math.sin(a)+v.z*Math.cos(a));
  const absoluteFoot=(center,a,side)=>center.add(lateral(a,side));
  function reset(){
    step=null;next="L";walking=false;yaw=root.rotation.y;
    const center=horizontal(root.position);
    for(const side of ["L","R"]) feet[side]={point:absoluteFoot(center,yaw,side),yaw};
    rig.setPose("relaxed");
  }
  function configure(values){settings={...settings,...values};}
  function begin(direction,strength){
    const turning=strength>0;
    const start=horizontal(root.position);
    let end,yawEnd=yaw,goal,settling=!turning,first=!walking,stepDistance=0;
    const swing=next,support=other(swing);
    if(settling){
      if(!walking) return;
      yawEnd=feet[support].yaw;
      // Move over the still-planted support and bring the other foot beside it.
      end=feet[support].point.subtract(lateral(yawEnd,support));
      goal=absoluteFoot(end,yawEnd,swing);
    }else{
      const desired=Math.atan2(-direction.x,-direction.z),change=angleDelta(yaw,desired);
      yawEnd=yaw+clamp(change,-Math.PI/4,Math.PI/4);
      // Large turns are successive stance steps, not a pivot on sliding feet.
      const turnOnly=Math.abs(change)>Math.PI/4;
      stepDistance=turnOnly?0:settings.stride*clamp(strength,.22,1)*(first?.5:1)*(1-Math.abs(change)*.45);
      end=start.add(forward(yawEnd).scale(stepDistance));
      goal=absoluteFoot(end,yawEnd,swing).add(forward(yawEnd).scale(turnOnly?0:stepDistance*.5));
    }
    const duration=settling?.36:stepDistance===0?.28:clamp(settings.stride/settings.speed,.27,.58);
    step={start,end,yawStart:yaw,yawEnd,swing,support,from:feet[swing].point.clone(),fromYaw:feet[swing].yaw,
      goal,elapsed:0,duration,first,settling,turnOnly:stepDistance===0};
    walking=true;
  }
  function renderStep(t){
    const s=step;
    const travel=s.settling?1-(1-t)*(1-t):s.first?t*t*(2-t):t;
    const center=V.Lerp(s.start,s.end,travel);
    root.position.x=center.x;root.position.z=center.z;
    yaw=s.yawStart+angleDelta(s.yawStart,s.yawEnd)*smooth(t);
    root.rotation.y=yaw;
    const swingT=clamp((t-.12)/.78,0,1),swingBlend=smooth(swingT);
    const swingPoint=V.Lerp(s.from,s.goal,swingBlend);
    const lift=settings.height*Math.sin(Math.PI*swingT)**2*(s.settling?.65:1);
    const pitch=.20*Math.sin(Math.PI*2*swingT)*Math.sin(Math.PI*swingT);
    const swingYaw=s.fromYaw+angleDelta(s.fromYaw,s.yawEnd)*swingBlend;
    const blend=s.settling?1-smooth(t):s.first?smooth(t):1;
    const shift=(s.support==="L"?1:-1)*.018*Math.sin(Math.PI*t)*blend;
    const pelvis=new V(shift,hipY+(-.047+.011*Math.sin(Math.PI*t)**2)*blend,0);
    const targets={};
    // Lower the pelvis just enough for both feet to be physically reachable.
    for(const side of ["L","R"]){
      const swing=side===s.swing,foot=swing?swingPoint:feet[side].point;
      const local=rotate(foot.subtract(center),-yaw);
      local.y=ankleY+(swing?lift:0);
      const hipX=pelvis.x+(side==="L"?width:-width);
      const reach=ik.chains["foot"+side].a+ik.chains["foot"+side].b-.00008;
      const horizontalSquared=(local.x-hipX)**2+local.z**2;
      pelvis.y=Math.min(pelvis.y,local.y+Math.sqrt(Math.max(0,reach*reach-horizontalSquared)));
      targets[side]={local,rotation:B.Quaternion.RotationYawPitchRoll(angleDelta(yaw,swing?swingYaw:feet[side].yaw),swing?pitch:0,0)};
    }
    bones.pelvis.setPosition(pelvis,B.Space.LOCAL);
    const swingSign=s.swing==="L"?1:-1,cycle=swingSign*Math.cos(Math.PI*t);
    const energy=blend*(s.turnOnly?.45:1);
    bones.spine.setRotation(new V(.035*blend,.045*cycle*energy,.03*shift/.018),B.Space.LOCAL);
    bones.chest.setRotation(new V(.025*blend,.045*cycle*energy,0),B.Space.LOCAL);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      bones["shoulder"+side].setRotation(new V(.25*sign*cycle*energy,0,sign*(-.98+.07*blend)),B.Space.LOCAL);
      bones["elbow"+side].setRotation(new V(0,sign*(.12+.12*energy+.06*cycle*sign*energy),0),B.Space.LOCAL);
      const target=targets[side];
      ik.solve("foot"+side,target.local,target.rotation);
    }
  }
  function update(dt,direction){
    const strength=clamp(Math.hypot(direction.x,direction.z),0,1);
    if(!step) begin(direction,strength>.06?strength:0);
    if(!step) return false;
    step.elapsed+=dt;
    const t=clamp(step.elapsed/step.duration,0,1);
    renderStep(t);
    if(t===1){
      feet[step.swing]={point:step.goal,yaw:step.yawEnd};
      next=other(step.swing);
      const done=step.settling;step=null;
      if(done){walking=false;rig.setPose("relaxed");}
    }
    return true;
  }
  // Expose contacts for the existing workbench and focused verification.
  function contacts(){return {feet,step,walking};}
  reset();
  return {update,reset,configure,contacts};
}
