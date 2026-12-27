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
  return {x,y:(supported?ground.y:base+.09)+stroke.lift+.009,z,planted:supported&&stroke.lift<.002};
}
const presentation=new WeakMap();

// A relaxed bent elbow and a nearly upright staff. Smooth only the small
// body-relative stroke, not the root or the gait clock. No hard resets at
// a footfall and no wrist twisting to track a moving shoulder.
export function poseStaffCarry(character,mesh,item,motion,colliders,dt=1/60){
  if(!mesh||item?.kind!=="branch"||!mesh.isEnabled())return;
  if(motion.traversal){presentation.delete(mesh);return;}
  const B=BABYLON,{Vector3:V,Quaternion:Q}=B,{root,rig,sockets}=character,{bones,ik}=rig;
  const socket=sockets.handR,stroke=staffStroke(motion);
  const previous=presentation.get(mesh),alpha=1-Math.exp(-clamp(dt,0,.075)/.095);
  if(previous){stroke.fore=lerp(previous.fore,stroke.fore,alpha);stroke.lift=lerp(previous.lift,stroke.lift,alpha);stroke.run=lerp(previous.run,stroke.run,1-Math.exp(-clamp(dt,0,.075)/.16));}
  presentation.set(mesh,stroke);
  root.computeWorldMatrix(true);character.meshes[0].computeWorldMatrix(true);rig.skeleton.computeAbsoluteMatrices();
  const world=root.getWorldMatrix(),inverse=world.clone().invert(),
    contact=staffContact({position:root.position,yaw:root.rotation.y},colliders,stroke),
    tip=V.TransformCoordinates(new V(contact.x,contact.y,contact.z),inverse),
    size=mesh.scaling,
    localTip=new V(staffTip[0]*size.x,staffTip[1]*size.y,staffTip[2]*size.z),
    localGrip=new V(staffGrip[0]*size.x,staffGrip[1]*size.y,staffGrip[2]*size.z),
    shaft=localGrip.subtract(localTip),length=shaft.length();
  if(length<.12)return;
  // At walking speed the tip meets the ground. At running speed the
  // hand reaches forward and out, with the elbow hanging beneath the
  // shoulder instead of folding sideways. The hand leads the carry rather
  // than forcing the lower end
  // to chase the ground; the released tip trails safely behind.
  const walkAxis=new V(-.035,.995,-.085+(stroke.fore-.125)*.25).normalize(),
    pitch=lerp(Math.atan2(-walkAxis.z,walkAxis.y),.72,stroke.run),
    axis=new V(-.035,Math.cos(pitch),-Math.sin(pitch)).normalize(),
    walkingGrip=tip.add(walkAxis.scale(length)),
    runningGrip=new V(-.51,.61,-.265-(stroke.fore-.125)*.45),
    grip=V.Lerp(walkingGrip,runningGrip,stroke.run),
    desiredTip=grip.subtract(axis.scale(length)),
    wristX=new V(lerp(.12,.40,stroke.run),lerp(.48,.57,stroke.run),lerp(.87,.72,stroke.run)).normalize(),wristZ=V.Cross(wristX,V.Up()).normalize(),
    wristY=V.Cross(wristZ,wristX).normalize(),wristQ=Q.RotationQuaternionFromAxis(wristX,wristY,wristZ),
    gripOffset=new V(-.077,-.024,0),shift=new V();
  gripOffset.rotateByQuaternionToRef(wristQ,shift);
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
