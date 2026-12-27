import {clamp,smooth,lerp} from "../math.js";
import {supportBelow} from "../game/collision.js";

// The actual authored mesh contacts; fixed length, no scaling to reach.
export const staffTip=[-.86,-.015*.72,.01*.72];
export const staffGrip=[-.28,-.035*.72,0];

// One calm, short stroke per pair of steps. Unlike the old foot-following
// target, the staff stays beside the body through turning, settling and
// changes of lead foot. The running gait carries it a little clear.
export function staffStroke(motion){
  const s=motion.step,ordinary=s&&!s.pivot&&!s.lowStep&&!s.turnOnly&&!s.braking&&!s.settling,
    t=ordinary?clamp(s.elapsed/Math.max(.001,s.duration),0,1):0,
    effort=ordinary?smooth((s.average??motion.lastSpeed??0)/.75):0,
    flight=ordinary?clamp(s.flight??0,0,1):0,
    swing=ordinary&&s.swing==="R",
    phase=ordinary?(swing?-1:1)*Math.cos(Math.PI*t):0;
  return {side:.41,fore:.125+phase*.105*effort,
    lift:(swing?Math.sin(Math.PI*t)*.053*effort:0)+flight*.045,
    run:ordinary?smooth(((s.average??motion.lastSpeed??0)-1.40)/1.05):0};
}

export function staffContact(motion,colliders,stroke=staffStroke(motion)){
  const {x:cx,y:base,z:cz}=motion.position,yaw=motion.yaw,
    x=cx-Math.cos(yaw)*stroke.side-Math.sin(yaw)*stroke.fore,
    z=cz+Math.sin(yaw)*stroke.side-Math.cos(yaw)*stroke.fore,
    ground=supportBelow(colliders,x,z,base+.19,false,.43),
    supported=!!ground&&ground.y>=base-.22;
  return {x,y:(supported?ground.y:base+.09)+stroke.lift+.002,z,planted:supported&&stroke.lift<.002};
}
// Walking cycle uses the existing motor's steps, but the staff's planted
// point is its own stable world contact. It is not tethered to either foot.
// A new forward placement is selected only at the beginning of the lift.
export function staffWalkContact(motion,colliders,stroke,prior,dt){
  const s=motion.step,position=motion.position,yaw=motion.yaw,
    ordinary=s?.start&&s?.end&&!s.pivot&&!s.lowStep&&!s.turnOnly&&!s.braking&&!s.settling&&stroke.run<.25,
    stance={side:stroke.side,fore:.15,lift:0},
    neutral=staffContact(motion,colliders,stance),
    t=ordinary?clamp(s.elapsed/Math.max(.001,s.duration),0,1):0,
    frameStep=ordinary?s.swing:null,
    same=prior?.side===frameStep&&(!ordinary||t>=prior.t-.08)&&
      (!ordinary||Math.hypot(s.start.x-prior.start.x,s.start.z-prior.start.z)<.07);
  let from=prior?.from,to=prior?.to,point;
  if(ordinary&&frameStep==="R"){
    if(!same||!from||!to){
      from=prior?.point??neutral;
      to=staffContact({position:{...s.end,y:position.y},yaw:s.yawEnd??yaw},colliders,stance);
    }
    const u=smooth(clamp((t-.04)/.92,0,1)),lift=.088*Math.sin(Math.PI*u)**2,
      x=lerp(from.x,to.x,u),z=lerp(from.z,to.z,u),
      floor=supportBelow(colliders,x,z,position.y+.19,false,.43);
    point={x,z,y:Math.max(lerp(from.y,to.y,u),floor&&floor.y>=position.y-.22?floor.y+.002:-Infinity)+lift,
      planted:lift<.001&&to.planted};
  }else if(ordinary){
    // Commit the last swing endpoint and keep it motionless until the
    // next lift. Starting on the left foot uses a neutral forward plant.
    if(!same||!to)to=prior?.side==="R"?prior.to:prior?.point??neutral;
    point={...to};
  }else{
    // While turning, braking or stopping, settle toward a new neutral
    // contact instead of holding an unreachable plant.
    const a=1-Math.exp(-clamp(dt,0,.075)/.075),p=prior?.point??neutral,
      x=lerp(p.x,neutral.x,a),z=lerp(p.z,neutral.z,a),
      floor=supportBelow(colliders,x,z,position.y+.19,false,.43);
    point={x,z,y:floor&&floor.y>=position.y-.22?floor.y+.002:neutral.y,planted:!!floor&&floor.y>=position.y-.22};
    from=to=point;
  }
  // Do not wrench the arm backwards on an interrupted turn or a narrow
  // elevated support. Only release if the existing contact leaves reach.
  const dx=point.x-position.x,dz=point.z-position.z,
    lateral=-dx*Math.cos(yaw)+dz*Math.sin(yaw),forward=-dx*Math.sin(yaw)-dz*Math.cos(yaw);
  if(Math.abs(lateral-stroke.side)>.23||Math.abs(forward)>.43||Math.abs(point.y-position.y)>.30){
    const a=1-Math.exp(-clamp(dt,0,.075)/.055);
    point={x:lerp(point.x,neutral.x,a),y:lerp(point.y,neutral.y,a),z:lerp(point.z,neutral.z,a),planted:false};
    from=to=point;
  }
  return {side:frameStep,t,start:ordinary?s.start:null,from,to,point};
}
// A constant-length shoulder arc with a soft thirty-degree elbow bend.
export function staffRunArc(swing,upper,forearm){
  const reach=Math.sqrt(upper*upper+forearm*forearm+2*upper*forearm*Math.cos(Math.PI/6)),
    pitch=.38-.40*clamp(swing,-1,1),side=.53,sagittal=Math.sqrt(1-side*side);
  return {reach,direction:[-side,-Math.cos(pitch)*sagittal,-Math.sin(pitch)*sagittal]};
}
// A heavier prop follows the arm with a little lag. This bounded
// response is driven by the same stride, not an independent oscillation.
export function staffFollowThrough(prior,phase,dt){
  const target=clamp(phase,-1,1)*.34;
  return lerp(prior??0,target,1-Math.exp(-clamp(dt,0,.075)/.24));
}
const presentation=new WeakMap();


// Layer a single staff pose on the existing character IK. No additional
// gameplay physics or independent gait clock.
export function poseStaffCarry(character,mesh,item,motion,colliders,dt=1/60){
  if(!mesh||item?.kind!=="branch"||!mesh.isEnabled())return;
  if(motion.traversal){presentation.delete(mesh);return;}
  const B=BABYLON,{Vector3:V,Quaternion:Q}=B,{root,rig,sockets}=character,{bones,ik}=rig;
  const socket=sockets.handR,stroke=staffStroke(motion);
  const previous=presentation.get(mesh),rock=staffFollowThrough(previous?.rock,stroke.run>0?(stroke.fore-.125)/.105:0,dt),alpha=1-Math.exp(-clamp(dt,0,.075)/lerp(.095,.155,previous?.run??stroke.run));
  if(previous){stroke.fore=lerp(previous.fore,stroke.fore,alpha);stroke.lift=lerp(previous.lift,stroke.lift,alpha);stroke.run=lerp(previous.run,stroke.run,1-Math.exp(-clamp(dt,0,.075)/.16));}
  const walkMotion={...motion,position:root.position,yaw:root.rotation.y},
    plant=staffWalkContact(walkMotion,colliders,stroke,previous?.plant,dt);
  root.computeWorldMatrix(true);character.meshes[0].computeWorldMatrix(true);rig.skeleton.computeAbsoluteMatrices();
  const world=root.getWorldMatrix(),inverse=world.clone().invert(),
    contact=plant.point,
    tip=V.TransformCoordinates(new V(contact.x,contact.y,contact.z),inverse),
    size=mesh.scaling,
    localTip=new V(staffTip[0]*size.x,staffTip[1]*size.y,staffTip[2]*size.z),
    localGrip=new V(staffGrip[0]*size.x,staffGrip[1]*size.y,staffGrip[2]*size.z),
    shaft=localGrip.subtract(localTip),length=shaft.length();
  if(length<.12)return;
  // During support the hand travels around the planted shaft, not
  // through it. Limit rake relative to the relaxed waist-level grip.
  const relaxed=new V(-.425,.55,-.135),
    walkDir=relaxed.subtract(tip),walkRake=walkDir.normalize(),
    walkTarget=new V(clamp(walkRake.x,-.26,.26),Math.max(.88,walkRake.y),clamp(walkRake.z,-.42,.42)).normalize(),
    walkAxis=previous?.walkAxis?V.Lerp(previous.walkAxis,walkTarget,1-Math.exp(-clamp(dt,0,.075)/.055)).normalize():walkTarget,
    walkingGrip=tip.add(walkAxis.scale(length)),
    // The right arm counter-swings against the right leg. The run carry
    // leans farther forward, with rotation following the smooth stride.
    swing=clamp((stroke.fore-.125)/.105,-1,1),
    runPitch=1.02-rock,
    runAxis=new V(-.035,Math.cos(runPitch),-Math.sin(runPitch)).normalize(),
    axis=V.Lerp(walkAxis,runAxis,stroke.run).normalize(),
    // Shoulder-centered arc: maintain a softly bent elbow throughout
    // the swing, rather than pulling a fixed point towards the torso.
    shoulder=ik.position("shoulderR"),chain=ik.chains.handR,
    arm=staffRunArc(swing,chain.a,chain.b),runDir=V.FromArray(arm.direction),
    runningWrist=shoulder.add(runDir.scale(arm.reach)),
    wristX=V.Lerp(new V(.12,.48,.87).normalize(),runDir.negate(),stroke.run).normalize(),
    wristZ=V.Cross(wristX,V.Up()).normalize(),wristY=V.Cross(wristZ,wristX).normalize(),wristQ=Q.RotationQuaternionFromAxis(wristX,wristY,wristZ),
    gripOffset=new V(-.077,-.024,0),shift=new V();
  presentation.set(mesh,{...stroke,plant,walkAxis,rock});
  gripOffset.rotateByQuaternionToRef(wristQ,shift);
  const grip=V.Lerp(walkingGrip,runningWrist.add(shift),stroke.run),
    desiredTip=grip.subtract(axis.scale(length));
  ik.solve("handR",grip.subtract(shift),null,new V(lerp(-.26,.10,stroke.run),-.85,.42));
  bones.wristR.setRotationQuaternion(wristQ,B.Space.WORLD);
  rig.skeleton.computeAbsoluteMatrices();rig.skeleton.prepare(true);
  socket.computeWorldMatrix(true);
  const socketWorld=socket.getWorldMatrix(),actual=V.TransformCoordinates(socketWorld.getTranslation(),inverse),
    actualAxis=actual.subtract(desiredTip).normalize();
  // If an uneven surface is out of reach, carry instead of stretching or
  // violently rotating the staff in an attempt to force a plant.
  const stableAxis=V.Lerp(axis,actualAxis,smooth((V.Dot(actualAxis,axis)-.94)/.04)*(1-stroke.run)).normalize();
  const frame=(v,up)=>{const z=V.Cross(v,up).normalize(),y=V.Cross(z,v).normalize();return Q.RotationQuaternionFromAxis(v,y,z);},
    localFrame=frame(shaft.normalize(),V.Forward()),desired=frame(stableAxis,V.Forward()).multiply(localFrame.conjugate());
  const worldQ=new Q(),parentQ=new Q();
  world.decompose(undefined,worldQ);socketWorld.decompose(undefined,parentQ);
  mesh.rotationQuaternion=parentQ.conjugate().multiply(worldQ.multiply(desired));
  localGrip.negateInPlace().rotateByQuaternionToRef(mesh.rotationQuaternion,mesh.position);
}
