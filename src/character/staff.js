import {clamp,smooth,lerp,angleDelta} from "../math.js";
import {supportBelow} from "../game/collision.js";

// The shaft's real end and grip, defined once in authored mesh coordinates.
// Keep the fixed length: a contact never stretches or shrinks a prop.
export const staffTip=[-.86,-.015,.01];
export const staffGrip=[-.28,-.035,0];

// Same stride/foot data on the local actor and interpolated remote actors.
// The staff plants next to the right foot; it does not slide with the torso.
// During the right-foot swing it lifts, arcs forward, and lands at the next
// exact contact. No independent timer can drift against the gait.
export function staffContact(motion,colliders){
  const foot=motion.feet?.R,step=motion.step,
    moving=step&&!step.pivot&&!step.lowStep&&step.swing==="R"&&step.from&&step.goal,
    t=moving?clamp(step.elapsed/Math.max(.001,step.duration),0,1):0,
    u=moving?smooth(clamp((t-.07)/.86,0,1)):0,
    from=moving?step.from:foot?.point??motion.position,
    to=moving?step.goal:from,
    startYaw=moving?step.fromYaw??motion.yaw:foot?.yaw??motion.yaw,
    endYaw=moving?step.yawEnd:startYaw,
    yaw=startYaw+angleDelta(startYaw,endYaw)*u;
  const side=.245,forward=.14,
    x=lerp(from.x,to.x,u)-Math.cos(yaw)*side-Math.sin(yaw)*forward,
    z=lerp(from.z,to.z,u)+Math.sin(yaw)*side-Math.cos(yaw)*forward,
    lift=moving?Math.sin(Math.PI*u)*(.075+.055*clamp(step.flight??0,0,1)):0;
  const base=motion.position.y,ground=supportBelow(colliders,x,z,base+.22,false,.43);
  // A narrow log, high rock or missing bank may have no staff-sized
  // nearby support. Keep a real carried height rather than stretching.
  const supported=!!ground&&ground.y>=base-.27;
  return {x,y:(supported?ground.y:base+.105)+lift+.005,z,planted:supported&&lift<.002};
}

// Reuse the existing arm IK. The staff is still attached to the hand
// socket (including pickup/drop animations); its orientation is derived
// from the planted tip rather than letting the forearm swing a rigid pole
// through the ground. No additional simulation or network state.
export function poseStaffCarry(character,mesh,item,motion,colliders){
  if(!mesh||item?.kind!=="branch"||motion.traversal||!mesh.isEnabled())return;
  const B=BABYLON,{Vector3:V,Quaternion:Q}=B,{root,rig,sockets}=character,{bones,ik}=rig;
  const socket=sockets.handR;
  root.computeWorldMatrix(true);character.meshes[0].computeWorldMatrix(true);rig.skeleton.computeAbsoluteMatrices();
  const world=root.getWorldMatrix(),inverse=world.clone().invert(),contact=staffContact(motion,colliders),
    tip=V.TransformCoordinates(new V(contact.x,contact.y,contact.z),inverse),
    size=mesh.scaling,
    localTip=new V(staffTip[0]*size.x,staffTip[1]*size.y,staffTip[2]*size.z),
    localGrip=new V(staffGrip[0]*size.x,staffGrip[1]*size.y,staffGrip[2]*size.z),
    shaft=localGrip.subtract(localTip),length=shaft.length();
  if(length<.12)return;
  const shoulder=ik.position("shoulderR"),
    // The elbow stays soft and slightly outboard, while the hand travels
    // fore/aft only as far as a full-length, planted shaft needs.
    ideal=new V(-.38,.57,-.105),
    axis=ideal.subtract(tip).normalize(),
    grip=tip.add(axis.scale(length)),
    arm=grip.subtract(shoulder).normalize(),
    x=arm.scale(-1),z=V.Cross(x,V.Up()).normalize(),
    y=V.Cross(z,x).normalize(),wristQ=Q.RotationQuaternionFromAxis(x,y,z);
  // Hand bone plus the authored equipment socket offset, in wrist axes.
  const gripOffset=new V(-.077,-.024,0),shift=new V();
  gripOffset.rotateByQuaternionToRef(wristQ,shift);
  ik.solve("handR",grip.subtract(shift),null,new V(-.62,-.55,.25));
  bones.wristR.setRotationQuaternion(wristQ,B.Space.WORLD);
  rig.skeleton.computeAbsoluteMatrices();
  // The attached socket reads the final skin matrix, which otherwise
  // may refer to the previous render even after an IK bone solve.
  rig.skeleton.prepare(true);
  socket.computeWorldMatrix(true);
  const socketWorld=socket.getWorldMatrix(),actual=V.TransformCoordinates(socketWorld.getTranslation(),inverse),
    actualAxis=actual.subtract(tip).normalize();
  // Align the exact grip-to-tip vector, including the branch's slight
  // crooked cross section. Keep the nub on its original outward side.
  const frame=(v,up)=>{const z=V.Cross(v,up).normalize(),y=V.Cross(z,v).normalize();return Q.RotationQuaternionFromAxis(v,y,z);},
    localFrame=frame(shaft.normalize(),V.Forward()),desired=frame(actualAxis,V.Forward()).multiply(localFrame.conjugate());
  // Compose in root space and transform to the existing socket. Locally
  // the grip remains exactly at its socket origin through all gestures.
  const worldQ=new Q(),parentQ=new Q();
  world.decompose(undefined,worldQ);socketWorld.decompose(undefined,parentQ);
  mesh.rotationQuaternion=parentQ.conjugate().multiply(worldQ.multiply(desired));
  localGrip.negateInPlace().rotateByQuaternionToRef(mesh.rotationQuaternion,mesh.position);
}
