import { clamp, lerp, smooth, angleDelta } from "../math.js";
import { stanceDimensions, createMotion, advanceMotion, presentMotion, paceName as motionPace, walkDefaults, gaitAt, jumpSettings, airbornePose,slopeSlidePose,logSupport,sampleRopeMotion,ropeWallFoot,ropeBalanceFoot,ropeSpanHand,ropeSpanFoot } from "../game/motor.js";
export { walkDefaults, gaitAt, jumpSettings, airbornePose };
import { ropeContactAt } from "../game/rope.js";
import { supportOn } from "../game/collision.js";
import { terrainNormal } from "../environment/terrain.js";
import { handTraversalSample,isHandTraversal,mantlePose,mantleWrist,traversalStow } from "../game/mantle.js";
import { heldPoses } from "./held.js";

// A conservative smooth minimum avoids an abrupt kink at maximum leg reach.
const softMin=(a,b,k=.012)=>Math.min(a,b)-Math.max(0,k-Math.abs(a-b))**2/(4*k);
// World-space contacts remain authoritative through all paces. Only the
// active swing and a brief running toe-off may move an airborne foot.
export function createWalkController(character,onFootfall=null,ground=null,obstacles=null,onStepContact=null,onSlopeContact=null) {
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig;
  const {Vector3:V}=B;
  const {ankleY,hipY,width}=stanceDimensions;
  let motion=createMotion(),settings={...walkDefaults},resolvedFeet={},carrying=null,carryingLeft=null,carry=0,carryLeft=0;
  let vitality=null,restBlend=0,fatigue=0,balanceBlend=0;
  let authority=null,handEntry=null,handEntryId=null,slideFX=null,pivotFX=null;
  const armNames=["shoulderL","elbowL","wristL","shoulderR","elbowR","wristR"];
  const vec=p=>new V(p.x,p.y??0,p.z);
  const rightPose={...heldPoses.stone},leftPose={...heldPoses.torch};
  // Presentation follows the feet, but does not inherit their full frequency.
  // One time-based response per upper-body bone; no competing rig or animation.
  const visual={pelvisY:hipY,spineScale:1,headScale:1,spine:V.Zero(),chest:V.Zero(),head:V.Zero()};
  function resetVisual(){
    visual.pelvisY=hipY;visual.spineScale=visual.headScale=1;balanceBlend=0;
    for(const name of ["spine","chest","head"])visual[name].setAll(0);
  }
  const response=(dt,tau)=>1-Math.exp(-dt/tau);
  function updateBalance(target,dt,log=false){
    const desired=carrying==="pot"||restBlend>.12?0:target,rising=desired>balanceBlend;
    balanceBlend=lerp(balanceBlend,desired,response(dt,log?(rising?.20:.22):(rising?.20:.28)));return balanceBlend;
  }
  // Each pose differs in its authored targets, not its rotation owner.
  // Reuse the same per-rig scratch for all arms and volume transforms.
  const targetQ=new B.Quaternion(),priorQ=new B.Quaternion(),resultQ=new B.Quaternion(),poseVector=new V();
  function armRotation(name,x,y,z,alpha,entry=null){
    const bone=bones[name];B.Quaternion.RotationYawPitchRollToRef(y,x,z,targetQ);
    if(!entry)bone.getRotationQuaternionToRef(B.Space.LOCAL,null,priorQ);
    B.Quaternion.SlerpToRef(entry??priorQ,targetQ,alpha,resultQ);
    bone.setRotationQuaternion(resultQ,B.Space.LOCAL);
  }
  function smoothRotation(name,target,dt,tau,fade){
    const value=visual[name],alpha=response(dt,tau);
    value.set(lerp(value.x,target.x,alpha),lerp(value.y,target.y,alpha),lerp(value.z,target.z,alpha));
    value.scaleToRef(fade,poseVector);bones[name].setRotation(poseVector,B.Space.LOCAL);
  }
  function smoothVolume(name,target,dt,tau,fade){
    const key=name+"Scale",value=visual[key]=lerp(visual[key],target,response(dt,tau));
    const y=lerp(1,value,fade),radial=1/Math.sqrt(y);
    poseVector.set(radial,y,radial);bones[name].setScale(poseVector);
  }
  const horizontal=p=>new V(p.x,0,p.z);
  const rotate=(v,a)=>new V(v.x*Math.cos(a)+v.z*Math.sin(a),v.y,-v.x*Math.sin(a)+v.z*Math.cos(a));
  function setRootHeight(x,z){if(ground)root.position.y=motion.position.y??ground(x,z).y;}
  function footRotation(target){
    const q=B.Quaternion.RotationYawPitchRoll(angleDelta(motion.yaw,target.yaw),target.pitch,0);
    if(!ground)return q;
    const n=target.normal??supportOn(obstacles,target.supportId??motion.supportId,target.point.x,target.point.z)?.normal??terrainNormal(target.point.x,target.point.z),local=rotate(new V(...n),-motion.yaw),axis=new V(local.z,0,-local.x);
    return axis.lengthSquared()>1e-8?B.Quaternion.RotationAxis(axis,Math.acos(clamp(local.y,-1,1))).multiply(q):q;
  }
  const localFeet={L:new V(),R:new V()};
  function solveContacts(center,pelvis,targets,blend){
    const c=Math.cos(-motion.yaw),s=Math.sin(-motion.yaw);
    for(const side of ["L","R"]){
      const target=targets[side],local=localFeet[side],normal=ground&&target.ankleOnNormal?target.normal:null,
        x=target.point.x-center.x+(normal?.[0]??0)*ankleY,z=target.point.z-center.z+(normal?.[2]??0)*ankleY;
      // A steep sliding boot needs its ankle offset along the face normal,
      // not straight up. The ordinary flat-ground contact convention stays.
      local.set(x*c+z*s,ankleY*(normal?.[1]??1)+target.lift+(ground?(target.point.y??ground(target.point.x,target.point.z).y)-root.position.y:0),-x*s+z*c);
      const hipX=pelvis.x+(side==="L"?width:-width);
      const reach=ik.chains["foot"+side].a+ik.chains["foot"+side].b-.00008;
      const horizontalSquared=(local.x-hipX)**2+(local.z-pelvis.z)**2;
      pelvis.y=softMin(pelvis.y,local.y+Math.sqrt(Math.max(0,reach*reach-horizontalSquared)),Math.max(.00001,.012*blend));
    }
    bones.pelvis.setPosition(pelvis,B.Space.LOCAL);
    for(const side of ["L","R"]){
      const target=targets[side];
      ik.solve("foot"+side,localFeet[side],footRotation(target));
    }
    resolvedFeet=targets;
  }
  function reset(){
    if(!authority)motion=createMotion(root.position.x,root.position.z,root.rotation.y);
    else {motion=authority.motion();root.position.x=motion.position.x;root.position.z=motion.position.z;root.rotation.y=motion.yaw;}
    setRootHeight(root.position.x,root.position.z);
    resolvedFeet={L:{...motion.feet.L},R:{...motion.feet.R}};
    resetVisual();handEntry=null;handEntryId=null;slideFX=null;pivotFX=null;carry=heldPoses[carrying]?1:0;carryLeft=heldPoses[carryingLeft]?1:0;rig.setPose("relaxed");carryRest();
  }
  function configure(values){settings={...settings,...values};authority?.configure?.(values);}
  function renderLowStep(t,dt,m,targets){
    slideFX=null;pivotFX=null;handEntry=null;motion=m;updateBalance(0,dt);const s=m.step,sign=s.swing==="L"?1:-1,phase=Math.sin(Math.PI*t),
      cycle=Math.sin(Math.PI*2*t),rise=s.lowStep.kind==="up"?1:s.lowStep.kind==="down"?-.55:.7;
    root.position.x=m.position.x;root.position.z=m.position.z;root.rotation.y=m.yaw;
    setRootHeight(m.position.x,m.position.z);
    const pelvis=new V(-sign*.020*cycle,hipY-.033*phase,-.025*rise*phase);
    solveContacts(vec(m.position),pelvis,targets,1);visual.pelvisY=pelvis.y;
    smoothRotation("spine",new V(-.19*phase*(rise>0?rise:.6),.035*cycle,.038*sign*cycle),dt,.055,1);
    smoothRotation("chest",new V(-.075*phase,.025*cycle,-.023*sign*cycle),dt,.08,1);
    smoothRotation("head",new V(.07*phase,-.02*cycle,-.020*sign*cycle),dt,.08,1);
    smoothVolume("spine",1-.025*phase,dt,.075,1);smoothVolume("head",1,dt,.11,1);
    for(const side of ["L","R"]){
      const sideSign=side==="L"?1:-1,held=side==="R"?carry:carryLeft,carryPose=side==="R"?rightPose:leftPose,arm=sideSign*sign*.32*cycle;
      const alpha=response(dt,.055);
      armRotation("shoulder"+side,lerp(arm-.10*phase,carryPose.pitch+arm*.3,held),0,-sideSign*lerp(.98-.075*phase,carryPose.shoulder,held),alpha);
      armRotation("elbow"+side,0,sideSign*lerp(.14+.24*phase,carryPose.elbow,held),0,alpha);
      armRotation("wrist"+side,0,sideSign*carryPose.wrist*held,0,alpha);
    }
  }
  function renderPivot(t,dt,m,targets){
    motion=m;handEntry=null;slideFX=null;const s=m.step,p=s.pivot;
    root.position.set(m.position.x,ground?m.position.y:root.position.y,m.position.z);root.rotation.y=m.yaw;
    const turn=clamp((t-p.brake)/(1-p.brake),0,1),
      entry=smooth(t/.12),exit=1-smooth((t-.72)/.28),weight=entry*exit,
      twist=Math.sign(p.angle),skid=weight*(1-smooth((t-.40)/.28)),turnBeat=Math.sin(Math.PI*t)*weight,
      forwardBrake=(-Math.sin(m.yaw)*s.heading.x-Math.cos(m.yaw)*s.heading.z)*skid,
      sideBrake=(Math.cos(m.yaw)*s.heading.x-Math.sin(m.yaw)*s.heading.z)*skid;
    updateBalance(0,dt);
    const crouch=.12*weight+.025*turnBeat;
    visual.pelvisY=lerp(visual.pelvisY,hipY-crouch,response(dt,.035));
    const pelvis=new V((s.support==="L"?1:-1)*.018*turnBeat,visual.pelvisY,.034*forwardBrake-.025*smooth(turn)*weight);
    solveContacts(vec(m.position),pelvis,targets,1);
    smoothRotation("spine",new V(.23*forwardBrake+.10*turnBeat,twist*.13*weight,.22*sideBrake-twist*.06*turnBeat),dt,.05,1);
    smoothRotation("chest",new V(.09*forwardBrake+.045*turnBeat,twist*.10*weight,.08*sideBrake-twist*.035*turnBeat),dt,.06,1);
    smoothRotation("head",new V(.05*weight-.10*forwardBrake,twist*.22*weight,-.10*sideBrake),dt,.038,1);
    smoothVolume("spine",1-.045*weight,dt,.06,1);smoothVolume("head",1,dt,.09,1);
    // The bracing arm reaches out toward the skid while the other
    // winds back near the ribs. Both then sweep into the first running
    // arm drive, instead of remaining in a symmetrical balance pose.
    const brace=smooth(t/.16)*(1-smooth((t-.52)/.28)),drive=smooth((t-.50)/.43);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="R"?carry:carryLeft,pose=side==="R"?rightPose:leftPose,alpha=response(dt,.045);
      const lead=side===s.support,reach=lead?1:-1;
      const pitch=lerp((lead?.24+.26*forwardBrake:-.30)*brace,.43*reach,drive);
      const spread=lerp(lerp(.98,lead?.48:.83,brace),1.12,drive);
      const elbow=lerp(.28+(lead?.26:.72)*brace,.88,drive);
      const sweep=sign*(lead?.10:.32)*brace*(1-drive);
      armRotation("shoulder"+side,lerp(pitch,pose.pitch+pitch*.16,held),sweep*(1-held),-sign*lerp(spread,pose.shoulder,held),alpha);
      armRotation("elbow"+side,0,sign*lerp(elbow,pose.elbow,held),0,alpha);
      armRotation("wrist"+side,.06*reach*brace*(1-held),sign*pose.wrist*held,0,alpha);
    }
    // Stagger two finite contact bursts along the actual braking path.
    // A late remote sample may emit both, but never repeats either one.
    const fxKey=s.start.x+"|"+s.start.z+"|"+s.yawStart;
    if(!pivotFX||pivotFX.key!==fxKey)pivotFX={key:fxKey,phase:0};
    if(t>.16&&pivotFX.phase===0){
      pivotFX.phase=1;onSlopeContact?.(vec(targets[s.support].point),s.heading,p.speed,"pivot");
    }
    if(t>.34&&pivotFX.phase===1){
      pivotFX.phase=2;onSlopeContact?.(vec(targets[s.swing].point),s.heading,p.speed,"pivot");
    }
  }
  function renderStep(t,dt,lookYaw,m,targets){
    if(m.step.pivot){renderPivot(t,dt,m,targets);return;}
    slideFX=null;pivotFX=null;
    if(m.step.lowStep){renderLowStep(t,dt,m,targets);return;}
    handEntry=null;motion=m;const s=m.step,yaw=m.yaw,center=vec(m.position);
    const log=!!s.logBalance,balance=updateBalance(log?lerp(s.balanceStart??0,s.balance??0,smooth(t)):s.balance??0,dt,log);
    root.position.x=center.x;root.position.z=center.z;root.rotation.y=yaw;setRootHeight(center.x,center.z);
    const style=lerp(s.fromFlight,s.flight,smooth(t)),swingSign=s.swing==="L"?1:-1;
    const blend=s.settling?1-smooth(t):s.first?smooth(t):1;
    const phase=Math.PI*t,energy=lerp(s.fromEnergy,s.energy,smooth(t));
    // At high cadence, smaller vertical excursions preserve the sense of
    // travel rather than making the torso oscillate at the running foot rate.
    const elasticity=1-.65*style;
    const shift=-swingSign*.024*Math.sin(phase)*blend*(1-.55*style)*(log?.42:1)+(s.first?s.initialShift*(1-smooth(t)):0);
    const spring=Math.sin(phase)**2;
    const nominalY=hipY+(-.048-.013*style+(.030-.018*style)*spring)*blend;
    visual.pelvisY=lerp(visual.pelvisY,nominalY,response(dt,.045));
    const settlingFade=s.settling?1-smooth(clamp((t-.65)/.35,0,1)):1;
    const pelvis=new V(shift,lerp(hipY,visual.pelvisY,settlingFade),0);
    solveContacts(center,pelvis,targets,blend);
    // Layer motion at different phases. The arm swing follows the stride,
    // and the wrists and oversized head follow a little later.
    const cycle=swingSign*Math.cos(phase),armCycle=swingSign*Math.cos(phase-.22);
    const handCycle=swingSign*Math.cos(phase-.45),headCycle=swingSign*Math.cos(phase-.38);
    const turnRate=lerp(s.fromTurn,s.angularSpeed*s.turnEnd,smooth(t))+
      Math.sin(phase)*s.angularSpeed*(1-s.turnEnd);
    const bank=clamp(turnRate*.019,-.065,.065)*blend;
    // A run drives alternating shoulder rotation and restrained lateral
    // weight shifts, while slower follow-through softens the upper body.
    // Flight is already a continuous pace/turn blend from the motor.
    // Suppress the extra swing when balance takes over or a step settles.
    const runAccent=style*blend*(1-.80*balance);
    const strideRoll=-swingSign*Math.sin(phase)*.045*runAccent*energy;
    const bodyRoll=.045*shift/.024+bank+fatigue*.025*Math.sin(phase)*swingSign+balance*.025*Math.sin(phase)*swingSign+strideRoll;
    const chestRoll=bank*.28-swingSign*Math.sin(phase-.30)*.029*runAccent*energy;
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
    smoothRotation("spine",new V((.018-.15*style-.055*fatigue)*blend+inertia+balance*(log?.015:.07),(.055*elasticity+.115*runAccent)*cycle*energy+look*.11,bodyRoll),dt,.075+.018*runAccent,settlingFade);
    smoothRotation("chest",new V((.01-.08*style)*blend+.021*Math.sin(2*phase-.42)*blend*energy*elasticity,
      (.046*elasticity+.155*runAccent)*armCycle*energy+look*.18,chestRoll),dt,.095+.020*runAccent,settlingFade);
    smoothRotation("head",new V((.06*style+.025*Math.sin(2*phase-1)*elasticity)*blend*energy,
      -(.038*elasticity+.17*runAccent)*headCycle*energy+look*.70,-bodyRoll*.60-(chestRoll-bank*.28)*.78+.020*headCycle*energy*elasticity),dt,.065+.018*runAccent,settlingFade);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      const held=side==="R"?carry:carryLeft,carryPose=side==="R"?rightPose:leftPose;
      const carriedSwing=(.30+.04*style+.105*runAccent)*sign*armCycle*energy;
      const shoulderX=carriedSwing+(.235*sign*armCycle*energy+.035)*runAccent;
      const freeBalance=balance;
      // Balance opens both shoulders; carried objects retain their grip,
      // with a slightly bent elbow instead of pinning one arm down.
      const balancingRoll=-.13+.065*sign*armCycle;
      const normalRoll=-.98+(.07-.29*style)*blend+.025*armCycle*sign*energy;
      const relaxedDrive=runAccent*(1-held);
      const alpha=response(dt,.075+.050*relaxedDrive);
      armRotation("shoulder"+side,lerp(lerp(shoulderX,carryPose.pitch+carriedSwing*.43,held),.045*sign*armCycle,freeBalance),0,
        sign*lerp(lerp(normalRoll,-carryPose.shoulder,held),balancingRoll-.07*held,freeBalance),alpha);
      // Hold a more compact bend instead of rapidly hinging the forearm
      // with every footfall. Carried-item and balance poses still win.
      const normalElbow=.12+(.12+.62*style)*energy+.38*runAccent+(.09+.07*runAccent)*handCycle*sign*energy;
      armRotation("elbow"+side,0,sign*lerp(lerp(normalElbow,carryPose.elbow+.07*handCycle*sign*energy,held),.14+.20*held+.045*sign*armCycle,freeBalance),0,alpha);
      armRotation("wrist"+side,0,sign*(.065*handCycle*energy*(1-.5*style)*(1-held)*(1-freeBalance)+(carryPose.wrist+.04*handCycle*energy)*held),.02*cycle*energy*(1-.65*held),response(dt,.09+.035*relaxedDrive));
    }
  }
  function carryRest(dt=0,balancing=0){
    const alpha=dt>0?response(dt,.085):1;
    // The motor restores both arms, even following a two-handed action.
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="R"?carry:carryLeft,carryPose=side==="R"?rightPose:leftPose;
      armRotation("shoulder"+side,carryPose.pitch*held,0,-sign*lerp(lerp(.98,.18,balancing),carryPose.shoulder,held),alpha);
      armRotation("elbow"+side,0,sign*lerp(.12,carryPose.elbow,held),0,alpha);
      armRotation("wrist"+side,0,sign*carryPose.wrist*held,0,alpha);
    }
  }
  function idle(dt,m){
    slideFX=null;pivotFX=null;handEntry=null;motion=m;const {idleTime,idleShift,yaw,feet}=m;
    root.position.x=m.position.x;root.position.z=m.position.z;root.rotation.y=yaw;setRootHeight(m.position.x,m.position.z);
    const fade=smooth(clamp(idleTime/.8,0,1));
    const sway=Math.sin(idleTime*2*Math.PI/5.8),breath=Math.sin(idleTime*2*Math.PI/lerp(3.7,1.7,fatigue));
    const pelvis=new V(idleShift*(1-restBlend),hipY-(.013+(.0025+.014*fatigue)*breath)*fade-.23*restBlend,.075*restBlend);
    visual.pelvisY=pelvis.y;
    const center=horizontal(root.position);
    const targets={};
    for(const side of ["L","R"])targets[side]={point:feet[side].point,supportId:feet[side].supportId??m.supportId,lift:0,pitch:0,yaw,grounded:true};
    solveContacts(center,pelvis,targets,fade);
    const glancePhase=clamp(((idleTime%10)-5)/2.8,0,1);
    const glance=.18*Math.sin(Math.PI*glancePhase)**2*(Math.floor(idleTime/10)%2?1:-1)*fade;
    smoothVolume("spine",1+.008*breath*fade,dt,.12,1);
    smoothVolume("head",1,dt,.12,1);
    smoothRotation("spine",new V(.007*breath*fade-.19*restBlend-.06*fatigue,.018*sway*fade,.028*sway*fade),dt,.12,1);
    smoothRotation("chest",new V(.012*breath*fade+.055*restBlend,glance*.18,0),dt,.14,1);
    smoothRotation("head",new V(.008*breath*fade,glance,-.016*sway*fade),dt,.14,1);
    const log=logSupport(m,obstacles);carryRest(dt,updateBalance(0,dt,log));
    if(restBlend>.01)for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      ik.blendHand(side,new V(sign*.16,.29,-.15),restBlend,new V(sign*.75,-.55,.15));
    }
  }
  // Traversal is a pose sampled from the same authoritative motion, never
  // another position controller. Body leads; limbs follow in smooth arcs.
  function renderMantle(dt,m,a){
    motion=m;updateBalance(0,dt);const p=handTraversalSample(a),{stage,t}=p;
    if(handEntryId!==a.id||!handEntry){
      handEntryId=a.id;handEntry=Object.fromEntries(armNames.map(n=>[n,bones[n].getRotationQuaternion(B.Space.LOCAL).clone()]));
      handEntry.spine=visual.spine.clone();handEntry.chest=visual.chest.clone();
    }
    const entry=smooth(a.elapsed/.12),stow=traversalStow(a);
    root.position.set(m.position.x,m.position.y,m.position.z);root.rotation.y=m.yaw;
    const pelvis=vec(p.pelvis);
    solveContacts(vec(m.position),pelvis,p.feet,1);visual.pelvisY=pelvis.y;
    const arc=Math.sin(Math.PI*t);
    // Lean into the actual hand contacts, then straighten over planted boots.
    // The reserved curve already provides continuity; use its lean directly
    // so a lagging torso cannot pull the hands off the actual contacts.
    visual.spine.copyFrom(V.Lerp(handEntry.spine,new V(-p.lean*mantlePose.spineLean,0,0),entry));
    visual.chest.copyFrom(V.Lerp(handEntry.chest,new V(-p.lean*mantlePose.chestLean,0,0),entry));
    bones.spine.setRotation(visual.spine,B.Space.LOCAL);bones.chest.setRotation(visual.chest,B.Space.LOCAL);
    // The oversized head leans less than the trunk: keep it lifted away
    // from the ledge without shifting the established hand and foot contacts.
    smoothRotation("head",new V(Math.min(1.12,p.lean*1.03),0,0),dt,.045,1);
    smoothVolume("spine",1-.035*arc,dt,.060,1);smoothVolume("head",1,dt,.08,1);
    // Start from the free-hand resting gesture at each sample; a smooth
    // reach becomes an actual stationary two-hand IK contact, then releases.
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="L"&&carryingLeft==="torch"?carryLeft:(side==="R"?carry:carryLeft)*(1-stow),carryPose=side==="R"?rightPose:leftPose;
      // Carry the preparatory reach across the intermediate stance rather
      // than dropping both arms to idle and immediately raising them again.
      const seam=Math.max(stage.intermediate?smooth((t-.78)/.22):0,stage.fromLedge?1-smooth(t/.21):0);
      armRotation("shoulder"+side,lerp(-.34*arc-.27*seam,carryPose.pitch,held),0,-sign*lerp(.98,carryPose.shoulder,held),entry,handEntry["shoulder"+side]);
      armRotation("elbow"+side,0,sign*lerp(.12+.29*arc+.12*seam,carryPose.elbow,held),0,entry,handEntry["elbow"+side]);
      armRotation("wrist"+side,0,sign*carryPose.wrist*held,0,entry,handEntry["wrist"+side]);
      if(p.handWeight>0&&!(side==="L"&&carryingLeft==="torch")){
        const hand=stage.hands[side],target=rotate(vec(mantleWrist(hand,stage.dir)).subtract(vec(m.position)),-m.yaw);
        ik.blendHand(side,target,p.handWeight,new V(sign*.65,-.55,.85));
        const bone=bones["wrist"+side],y=rotate(new V(...(hand.normal??[0,1,0])),-m.yaw);
        const f=new V(0,0,-sign),x=f.subtract(y.scale(V.Dot(f,y))).normalize(),z=V.Cross(x,y).normalize();
        const q=B.Quaternion.RotationQuaternionFromAxis(x,y,z);
        bone.setRotationQuaternion(B.Quaternion.Slerp(bone.getRotationQuaternion(B.Space.WORLD),q,p.handWeight),B.Space.WORLD);
      }
    }
  }
  function renderSlopeSlide(dt,m,a){
    handEntry=null;motion=m;
    const p=slopeSlidePose(m,a),{weight,phase,feet,body}=p,wobble=Math.sin(phase)*.038*weight;
    updateBalance(weight,dt);
    root.position.set(m.position.x,m.position.y,m.position.z);root.rotation.y=m.yaw;
    // Knees are bent, the body sits back uphill and both arms counter
    // balance the staggered sliding contacts. No frantic running cycle.
    const targetY=hipY-body.crouch*weight;
    visual.pelvisY=lerp(visual.pelvisY,targetY,response(dt,.055));
    // On a cliff the body has to lean OUT from the face; only a
    // shallower scrape can lean uphill without the head intersecting it.
    const pelvis=new V(wobble*.22,visual.pelvisY,body.pelvisZ*weight);
    solveContacts(vec(m.position),pelvis,feet,1);visual.pelvisY=pelvis.y;
    smoothRotation("spine",new V(body.spine*weight,0,wobble),dt,.075,1);
    smoothRotation("chest",new V(body.chest*weight,.025*Math.sin(phase*.65)*weight,-wobble*.64),dt,.095,1);
    smoothRotation("head",new V(body.head*weight,0,-wobble*.55),dt,.095,1);
    smoothVolume("spine",1-.025*weight,dt,.075,1);smoothVolume("head",1,dt,.10,1);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="R"?carry:carryLeft,carryPose=side==="R"?rightPose:leftPose;
      const sway=Math.sin(phase+sign*.8),alpha=response(dt,.09);
      armRotation("shoulder"+side,lerp(.15+.10*sign*sway,carryPose.pitch+.04*sway,held),0,
        -sign*lerp(.86,.18+.10*sign*sway+.10*held,weight),alpha);
      armRotation("elbow"+side,0,sign*lerp(.23+.14*weight,carryPose.elbow,held),0,alpha);
      armRotation("wrist"+side,0,sign*carryPose.wrist*held,.05*sway*weight,alpha);
    }
    // Distance, not render FPS, owns the small boot scrapes. This same
    // presenter drives the local actor and interpolated remote actors.
    if(onSlopeContact){
      const pos=m.position;
      if(!slideFX||slideFX.id!==a.id)slideFX={id:a.id,x:pos.x,z:pos.z,travel:0,side:a.slopeSlide.lead};
      const traveled=Math.hypot(pos.x-slideFX.x,pos.z-slideFX.z);
      slideFX.x=pos.x;slideFX.z=pos.z;
      if(traveled>.65)slideFX.travel=0;else slideFX.travel+=traveled;
      if(slideFX.travel>=.13&&weight>.55&&feet[slideFX.side].lift<.05){
        slideFX.travel%=.13;
        const foot=feet[slideFX.side];slideFX.side=slideFX.side==="L"?"R":"L";
        onSlopeContact(foot.point,p.heading,p.speed);
      }
    }
  }
  // Ground travel uses the same planted stride and upper-body motion as
  // ordinary walking. Only the hand holding the cable gets an overlay.
  function renderRopeGround(dt,m,a){
    const ordinary={...m,traversal:null};
    presentMotion(ordinary,dt,view,null,settings,obstacles);
    motion=m;
    const edge=a.phase==="edge"?a.edgeWeight??0:0,grab=smooth(a.elapsed/.24),primary=a.gripSide??"L";
    for(const [side,sign] of [["L",1],["R",-1]]){
      if(side!==primary&&edge<.008)continue;
      const shoulder=ik.position("shoulder"+side),
        down=new V(sign*.32,shoulder.y-.17,shoulder.z-.19),
        two=new V(sign*.045,shoulder.y-.045+(side==="L"?.045:-.045),shoulder.z-.22),
        target=V.Lerp(down,two,edge),weight=side===primary?grab:edge*grab;
      ik.blendHand(side,target,weight,new V(sign*.60,-.40,.15));
    }
  }
  // Suspended poses share the same rig, cable sample, planted-foot
  // solver and pose response used by the wall and ground traversals.
  function renderRopeSpan(dt,m,a){
    const sample=sampleRopeMotion(a),balance=a.plan.type==="balance",zip=a.plan.type==="zipline",
      weight=sample.air*sample.mount,pace=clamp(Math.abs(a.velocity??0)/.95,0,1),
      phase=a.travel*10,
      // Weight transfers through the soles when approaching the cliff,
      // and through the palms once the body is suspended.
      brace=zip?sample.wall*sample.mount:0,
      grounded=zip?Math.max(1-weight,brace):0,
      loaded=zip?weight*(1-brace):0,
      sliding=a.sliding?(zip?smooth((loaded-.40)/.45):1):0,climb=1-sliding,
      balanceWeight=balance?Math.max(weight,sample.mount*smooth(a.progress/.65)*smooth((a.plan.length-a.progress)/.65)):weight,
      primary=a.gripSide??"L";
    motion=m;root.position.set(m.position.x,m.position.y,m.position.z);root.rotation.y=m.yaw;
    const feet={},dir={x:-Math.sin(m.yaw),z:-Math.cos(m.yaw)};
    for(const [side,sign] of [["L",1],["R",-1]]){
      if(balance){feet[side]=ropeBalanceFoot(a,m,side);continue;}
      const cycle=Math.sin(phase+sign*Math.PI/2),
        z=zip?lerp(.02+cycle*.075*pace,.12+sign*.045,loaded*sliding):lerp(.025+cycle*.10*pace,-.04-sign*.065-.12*sliding,weight),
        x=lerp(.106,zip?.105:.082,weight)*sign,
        y=m.position.y+lerp(.07+.09*sliding+.07*cycle*climb*pace,-.06+.045*sign+.035*cycle*climb*pace,loaded)*weight,
        point={x:m.position.x-dir.z*x+dir.x*z,y,z:m.position.z+dir.x*x+dir.z*z};
      let foot={point,yaw:m.yaw,lift:(1-weight)*Math.max(0,cycle)*pace*.07,pitch:zip?.15*loaded:-.10*weight,normal:[0,1,0],supportId:"ground"};
      if(zip&&ground&&grounded>.001){
        const planted=ropeSpanFoot(a,m,side,ground),p=planted.point,
          // A foot that cannot yet reach the wall stays airborne until
          // the motor brings the body within reach; never teleports.
          contact=grounded*(1-smooth((Math.abs(p.y-m.position.y)-.30)/.28));
        foot.point={x:lerp(point.x,p.x,contact),y:lerp(point.y,p.y,contact),z:lerp(point.z,p.z,contact)};
        foot.normal=planted.normal;foot.ankleOnNormal=planted.ankleOnNormal&&contact>.5;
        foot.pitch*=1-contact;foot.lift*=1-contact;
      }
      if(!a.airCatch&&a.mountFeet?.[side]&&sample.mount<1){
        const p=a.mountFeet[side].point,t=sample.mount;
        foot.point={x:lerp(p.x,foot.point.x,t),y:lerp(p.y,foot.point.y,t),z:lerp(p.z,foot.point.z,t)};
      }
      feet[side]=foot;
    }
    const pelvis=new V(0,lerp(visual.pelvisY,hipY-(balance?.015:zip?.095:.025)*weight-.055*brace,response(dt,.09)),zip?-.025*loaded:0);
    solveContacts(vec(m.position),pelvis,feet,1);visual.pelvisY=pelvis.y;
    const swing=a.swing?.angle??0,reachBeat=zip&&!sliding?Math.sin(phase*.66)*pace*loaded:0;
    smoothRotation("spine",new V(balance?-.03*pace:zip?-.10*(1-weight)+.10*loaded+.36*brace:.22*weight,zip?.13*reachBeat:0,balance?.11*Math.sin(phase*.55)*pace:zip?.10*reachBeat:-swing*.32),dt,.09,1);
    smoothRotation("chest",new V(balance?0:zip?.045*loaded:.05*weight,zip?.13*reachBeat:0,balance?.045*Math.sin(phase*.55)*pace:0),dt,.10,1);
    smoothRotation("head",new V(balance?.045:zip?.46*loaded-.10*brace:-.11*weight,zip?-.10*reachBeat:0,balance?-.055*Math.sin(phase*.55)*pace:0),dt,.10,1);
    smoothVolume("spine",1,dt,.10,1);smoothVolume("head",1,dt,.10,1);
    for(const [side,sign] of [["L",1],["R",-1]]){
      const cycle=Math.sin(phase+sign*Math.PI/2),alpha=response(dt,.10);
      armRotation("shoulder"+side,-cycle*.20*pace,0,-sign*lerp(.98,balance?lerp(.32,.065,pace)+sign*.09*Math.sin(phase*.55)*pace:.78,balanceWeight),alpha);
      armRotation("elbow"+side,0,sign*.25,0,alpha);
      armRotation("wrist"+side,0,0,0,alpha);
    }
    if(balance)return;
    rig.skeleton.computeAbsoluteMatrices();
    for(const [side,sign] of [["L",1],["R",-1]]){
      if(zip){
        const shoulder=ik.position("shoulder"+side),
          before=ropeContactAt(a.plan,Math.max(0,a.progress-.22)).grip,
          after=ropeContactAt(a.plan,Math.min(a.plan.length,a.progress+.22)).grip,
          cable=rotate(vec(after).subtract(vec(before)),-m.yaw).normalize(),
          hand=ropeSpanHand(a,side,false),centre=rotate(vec(sample.grip).subtract(vec(m.position)),-m.yaw),
          // While sliding, both grips are ahead/above the chest. While
          // climbing, the planted hand stays at an exact cable coordinate
          // and the other follows one continuous reach arc.
          raw=V.Lerp(rotate(vec(hand.point).subtract(vec(m.position)),-m.yaw),centre.add(cable.scale((cable.x<0?-1:1)*sign*.125)),sliding),
          low=new V(sign*.29,shoulder.y-.19,shoulder.z-.17),
          high=raw.add(new V(0,-hand.lift*loaded*climb,.055*(hand.swing?1:0)*loaded*climb)),
          grip=V.Lerp(low,high,smooth(weight+.50*brace)),
          grab=smooth(a.elapsed/.20),
          second=smooth((weight+.65*brace-.08)/.55),
          influence=grab*(side===primary?1:second),
          handDirection=grip.subtract(shoulder).normalize(),
          wrist=grip.subtract(handDirection.scale(.065));
        if(influence<.001)continue;
        ik.blendHand(side,wrist,influence,new V(sign*.48,-.72,.26));
        rig.skeleton.computeAbsoluteMatrices();
        const bone=bones["wrist"+side],actual=ik.position("wrist"+side),delta=grip.subtract(actual);
        if(delta.lengthSquared()>1e-6){
          const x=delta.normalize().scale(sign),z=V.Cross(x,V.Up()).normalize(),y=V.Cross(z,x).normalize();
          if(z.lengthSquared()>.001)bone.setRotationQuaternion(B.Quaternion.Slerp(bone.getRotationQuaternion(B.Space.WORLD),B.Quaternion.RotationQuaternionFromAxis(x,y,z),influence),B.Space.WORLD);
        }
        continue;
      }
      const f=((a.progress/.42+(side==="L"?0:.5))%1+1)%1,
        cycle=f<.64?lerp(.09,-.065,f/.64):lerp(-.065,.09,smooth((f-.64)/.36)),
        shoulder=ik.position("shoulder"+side),
        target=new V(sign*.115,lerp(shoulder.y-.16,shoulder.y+.15+cycle*climb*pace,weight),shoulder.z-lerp(.10,.28,weight));
      ik.blendHand(side,target,side===primary?Math.max(weight,smooth(a.elapsed/.24)):weight,new V(sign*.54,-.46,.05));
    }
  }
  function renderRope(dt,m,a){
    if(a.phase==="span"){renderRopeSpan(dt,m,a);return;}
    if(a.phase==="ground"||a.phase==="edge"){renderRopeGround(dt,m,a);return;}
    const sample=sampleRopeMotion(a),plan=a.plan,balance=plan.type==="balance",climbing=plan.type==="climb",
      wall=climbing?Math.max(sample.wall*sample.mount,a.phase==="wall"&&a.edgeWeight?(1-smooth((a.wallElapsed??0)/.65))*.75:0):0,rappel=climbing?(a.rappel??0)*wall:0,
      pace=clamp(Math.abs(a.velocity??0)/.80,0,1),phase=a.travel*lerp(12,8.4,wall);
    motion=m;root.position.set(m.position.x,m.position.y,m.position.z);root.rotation.y=m.yaw;
    const feet={},dir={x:-Math.sin(m.yaw),z:-Math.cos(m.yaw)};
    for(const [side,sign] of [["L",1],["R",-1]]){
      const cycle=Math.sin(phase+sign*Math.PI/2),width=balance?.035:.12,
        walkForward=cycle*.10*pace*(1-wall),
        x=m.position.x-dir.z*width*sign+dir.x*walkForward,
        z=m.position.z+dir.x*width*sign+dir.z*walkForward,
        y=balance?m.position.y:ground?ground(x,z).y:m.position.y;
      const foot={point:{x,y,z},yaw:m.yaw,lift:pace*Math.max(0,cycle)*.065*(1-wall),
        pitch:0,normal:balance?[0,1,0]:[...terrainNormal(x,z)],ankleOnNormal:false,supportId:"ground"};
      if(wall>.015&&ground){
        const planted=ropeWallFoot(a,m,side,pace,ground),p=planted.point;
        foot.point={x:lerp(x,p.x,wall),y:lerp(y,p.y,wall),z:lerp(z,p.z,wall)};
        foot.normal=planted.normal;foot.ankleOnNormal=wall>.25;
      }
      feet[side]=foot;
    }
    // Narrow hand-over-hand stance, then a lower, seated counterweight
    // in rappel. On flat approach travel, restore an ordinary walking pose.
    const desiredPelvis=hipY-lerp(.055,.085,rappel)*wall;
    visual.pelvisY=lerp(visual.pelvisY,desiredPelvis,response(dt,.12));
    const pelvis=new V(.012*Math.sin(phase)*pace*(1-wall),visual.pelvisY,.015*wall);
    solveContacts(vec(m.position),pelvis,feet,1);visual.pelvisY=pelvis.y;
    smoothRotation("spine",new V(lerp(-.055*pace,lerp(.66,.78,rappel),wall),.035*Math.sin(phase)*pace*(1-wall),balance?.05*Math.sin(phase):.018*Math.sin(phase)*pace*(1-wall)),dt,.10,1);
    smoothRotation("chest",new V(lerp(0,lerp(.025,.045,rappel),wall),0,0),dt,.10,1);
    smoothRotation("head",new V(lerp(0,lerp(-.24,-.32,rappel),wall),0,0),dt,.105,1);
    smoothVolume("spine",1,dt,.10,1);smoothVolume("head",1,dt,.10,1);
    // Establish the ordinary arm movement first, then solve each hand
    // onto an actually reachable grip of the paid-out rope. Shoulders
    // and elbows follow one IK owner, with stable side/downward poles.
    for(const [side,sign] of [["L",1],["R",-1]]){
      const cycle=Math.sin(phase+sign*Math.PI/2),alpha=response(dt,.085);
      armRotation("shoulder"+side,lerp(-.24*cycle*pace,-.19,wall),0,-sign*(balance?.23:lerp(.98,.73,wall)),alpha);
      armRotation("elbow"+side,0,sign*lerp(.25,.65,wall),0,alpha);
      armRotation("wrist"+side,0,0,0,alpha);
    }
    rig.skeleton.computeAbsoluteMatrices();
    for(const [side,sign] of [["L",1],["R",-1]]){
      if(wall<.015)continue;
      const shoulder=ik.position("shoulder"+side),
        // Both directions take weight through the boots. Keep the two
        // wrist targets in front of the chest rather than chasing the
        // nearest point of a strand that may turn underneath the actor.
        f=((a.travel/.48+(side==="L"?0:.5))%1+1)%1,
        swing=f>.62,u=swing?smooth((f-.62)/.38):f/.62,
        offset=swing?lerp(-.085,.12,u):lerp(.12,-.085,u),
        y=lerp(offset,side==="L"?.075:-.10,rappel);
      const grip=new V(sign*.075,shoulder.y+y,shoulder.z-.285);
      ik.blendHand(side,grip,wall,new V(sign*.56,-.55,-.12));
    }
  }
  function renderTraversal(dt,m,a){
    if(a.kind==="rope"){renderRope(dt,m,a);return;}
    if(a.slopeSlide){renderSlopeSlide(dt,m,a);return;}
    slideFX=null;
    if(isHandTraversal(a)){renderMantle(dt,m,a);return;}
    handEntry=null;motion=m;updateBalance(0,dt);root.position.set(m.position.x,m.position.y,m.position.z);root.rotation.y=m.yaw;
    const air=a.kind==="air",sample=air?airbornePose(m,a):null,
      t=air?sample.t:clamp(a.elapsed/(a.duration??jumpSettings.landingTime),0,1),
      take=sample?.take??1,reach=sample?.reach??0,arc=sample?.arc??Math.sin(Math.PI*t),
      tuck=sample?.tuck??0,impact=air?0:clamp(a.impact/4,.25,1),
      crouch=air?0:(a.hop||a.bound?.032:.045+.095*(a.severity??0))*Math.sin(Math.PI*t)**.85*impact;
    const speed=clamp(a.launchSpeed/2.6,0,1);
    const exit=a.slideExit?1-smooth(t):0;
    const targetY=hipY+(air?.022*arc-.024*(1-take):-crouch)-.115*exit;
    const pelvis=new V(0,a.slideExit?lerp(visual.pelvisY,targetY,response(dt,.07)):targetY,air?-.028*speed*arc:lerp(-.035*speed*Math.sin(Math.PI*t),-.045,exit));
    if(air){
      bones.pelvis.setPosition(pelvis,B.Space.LOCAL);
      for(const side of ["L","R"]){
        const f=sample.feet[side],boot=new V(f.x,ankleY+f.y,f.z);
        ik.solve("foot"+side,boot,B.Quaternion.RotationYawPitchRoll(0,.18*tuck-.13*reach,0));
      }
    }else{
      const targets={};
      for(const side of ["L","R"])targets[side]={point:m.feet[side].point,supportId:m.supportId,lift:a.bound?m.feet[side].lift:a.hop&&side!==a.lead?.075*(1-smooth(t)):0,pitch:0,yaw:m.yaw,grounded:!(a.hop||a.bound)||side===a.lead};
      solveContacts(horizontal(root.position),pelvis,targets,1);
    }
    visual.pelvisY=pelvis.y;
    const bend=air?(.12+.11*speed)*tuck:.30*Math.sin(Math.PI*t)*impact;
    smoothRotation("spine",new V(-bend-.16*exit,0,.022*speed*tuck),dt,.055,1);
    smoothRotation("chest",new V(-bend*.60-.06*exit,0,-.016*speed*tuck),dt,.073,1);
    smoothRotation("head",new V(bend*.58+.09*exit,0,0),dt,.085,1);
    smoothVolume("spine",1+(air?.018*arc:-.045*Math.sin(Math.PI*t)*impact),dt,.06,1);
    smoothVolume("head",1+(air?.009*arc:-.018*Math.sin(Math.PI*t)*impact),dt,.085,1);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1,held=side==="R"?carry:carryLeft,carryPose=side==="R"?rightPose:leftPose;
      const swing=air?((a.hop||a.bound)?(side===(a.hop?.lead??a.lead)?.48:-.55)*arc:-.85*arc-.17*speed*tuck):a.bound?(side===a.lead?.28:-.32)*Math.sin(Math.PI*t):.24*Math.sin(Math.PI*t);
      const alpha=response(dt,.045);
      armRotation("shoulder"+side,lerp(swing,carryPose.pitch+swing*.23,held),0,-sign*lerp(lerp(.98-.20*tuck,carryPose.shoulder,held),.20+.10*held,exit),alpha);
      armRotation("elbow"+side,0,sign*lerp(.16+.48*tuck+.18*crouch,carryPose.elbow,held),0,alpha);
      armRotation("wrist"+side,0,sign*carryPose.wrist*held,0,alpha);
    }
  }
  const view={step:renderStep,idle,traverse:renderTraversal,footfall:(point,heading,speed,supportId,landing)=>onFootfall?.(vec(point),vec(heading),speed,supportId,landing),
    stepContact:onStepContact,
    settled(){handEntry=null;handEntryId=null;}};
  function updateCarry(dt){
    restBlend=lerp(restBlend,vitality?.resting?1:0,response(dt,.16));
    fatigue=lerp(fatigue,vitality?Math.max(0,1-vitality.current/Math.max(1,vitality.cap*.45)):0,response(dt,.35));
    carry=lerp(carry,heldPoses[carrying]?1:0,response(dt,.10));
    carryLeft=lerp(carryLeft,heldPoses[carryingLeft]?1:0,response(dt,.10));
    for(const [pose,kind] of [[rightPose,carrying],[leftPose,carryingLeft]])if(heldPoses[kind])for(const key of ["pitch","shoulder","elbow","wrist"])pose[key]=lerp(pose[key],heldPoses[kind][key],response(dt,.10));
  }
  function update(dt,direction,faceOnly=false,jumpId=0){
    updateCarry(dt);
    return authority?authority.move(dt,direction,faceOnly,view,jumpId):advanceMotion(motion,dt,direction,faceOnly,carrying,settings,view,ground?obstacles:null,jumpId);
  }
  function present(next,dt,lookYaw){
    motion=next;updateCarry(dt);presentMotion(motion,dt,view,lookYaw,settings,obstacles);
  }
  function posePelvis(pelvis){
    solveContacts(horizontal(root.position),pelvis,resolvedFeet,1);
  }
  function contacts(){return {feet:motion.feet,step:motion.step,walking:motion.walking,resolvedFeet};}
  function paceName(){return motionPace(motion,authority?.settings?.()??settings);}
  function bindAuthority(next){if(authority===next)return;authority=next;reset();}
  reset();
  return {update,present,reset,configure,setVitality:value=>{vitality=value;},contacts,posePelvis,paceName,bindAuthority,setTerrain:next=>{ground=next;setRootHeight(root.position.x,root.position.z);},setCarrying:kind=>{carrying=heldPoses[kind]||kind==="pot"?kind:null;},setLeftCarrying:kind=>{carryingLeft=heldPoses[kind]?kind:null;}};
}
