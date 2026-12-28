import {ropeFlightPoint} from "../game/rope.js";
import { throwArc,flingSample } from "../game/actions.js";
import { clamp } from "../math.js";
import { tickRate } from "../game/day-clock.js";
import { createHeldModel, disposeHeldModel, posePotCarry,handSide } from "./held.js";
import { createPickupAction } from "./pickup.js";
import { createThrowAction } from "./throw.js";

// The same authored flight, tumble and short-path rotation for all clients.
export function poseTransferFlight(s,time){
  const B=BABYLON;
  const duration=s.transfer.flight;
  const t=clamp(time/duration,0,1);
  if(s.transfer.ropeFlight){
    const p=ropeFlightPoint(s.transfer.ropeFlight,t);
    s.mesh.position.set(p.x,p.y,p.z);
    // Consume coil as the real end travels, not as an unrelated second
    // full-size coil flying to a fixed destination.
    const a=s.item.rope?.a?.point,d=a?Math.hypot(p.x-a.x,p.y-a.y,p.z-a.z):0;
    const factor=.12+.88*Math.sqrt(Math.max(0,1-d/12));
    B.Vector3.LerpToRef(s.startScale,s.endScale,t,s.mesh.scaling);s.mesh.scaling.scaleInPlace(factor);
    return t;
  }
  const sample=flingSample(t,s.item.kind,"throw",throwArc[s.style]??.65);
  B.Vector3.LerpToRef(s.start,s.end,sample.travel,s.mesh.position);
  s.mesh.position.y+=sample.lift;
  B.Vector3.LerpToRef(s.startScale,s.endScale,t,s.mesh.scaling);
  // One brief wobble, scaled by throw distance and mass; the shortest
  // quaternion path restores the real ground orientation without full spins.
  const amount=s.style==="place"||s.item.kind==="pot"?0:sample.tumble*Math.min(1,s.reach/2);
  B.Quaternion.RotationAxisToRef(B.Axis.Z,amount,s.tumble);
  B.Quaternion.SlerpToRef(s.startQ,s.endQ,s.style==="place"?t:Math.min(1,t*.8+t*t*.2),s.rotation);
  s.rotation.multiplyToRef(s.tumble,s.mesh.rotationQuaternion);
  return t;
}
export function captureTransferFlight(mesh,placement){
  const B=BABYLON,world=mesh.computeWorldMatrix(true).clone();
  const startScale=new B.Vector3(),startQ=new B.Quaternion(),start=new B.Vector3();
  world.decompose(startScale,startQ,start);
  mesh.parent=null;mesh.position.copyFrom(start);mesh.rotationQuaternion=startQ.clone();mesh.scaling.copyFrom(startScale);
  const endQ=new B.Quaternion(),end=new B.Vector3(),endScale=new B.Vector3();
  placement.matrix.decompose(endScale,endQ,end);
  return {released:true,start,startQ,startScale,end,endQ,endScale,tumble:new B.Quaternion(),rotation:new B.Quaternion()};
}

// Shared local/remote bunch presentation. The accepted transfer owns the
// landing plan; every original model flies once, with one authored arm pose.
function groundTransferPlacement(item,transfer){
  const p=transfer.landings?.find(l=>l.id===item.id);
  return p?item.record.prepareDrop(p.x,p.z,p.yaw,p.burial,p):item.record?.prepareDrop(transfer.point.x,transfer.point.z,transfer.yaw,.025,transfer.point);
}
function transferPlacement(item,transfer,campfire){
  if(transfer.pitId)return campfire.nextDrop(item,transfer);
  if(transfer.groundBounce){
    const q=transfer.groundBounce,p=item.record.prepareDrop(q.x,q.z,transfer.yaw,.025,q),v=p.matrix.getTranslation();
    // Ground placement resolves terrain, so lift the first contact to
    // the top of the struck object without creating a second support.
    p.matrix.setTranslationFromFloats(v.x,v.y+(q.lift??.12),v.z);return p;
  }
  return groundTransferPlacement(item,transfer);
}
function descriptor(item,mesh,placement,transfer){
  const rebound=transfer.pitId||transfer.groundBounce?groundTransferPlacement(item,transfer):null;
  return {item,mesh,placement,rebound,transfer,style:transfer.style,reach:transfer.reach,released:false};
}
function createTransferExtras(character,assets,transfer,itemView,campfire){
  return (transfer.ids??[]).slice(1).flatMap((id,i)=>{
    const item=itemView(id);if(!item?.record)return [];
    const placement=transferPlacement(item,transfer,campfire);if(!placement)return [];
    const mesh=createHeldModel(character,assets,item,transfer.hand??"R","bunch transfer:"+id);
    mesh.position.x+=(i%2?-.055:.055)*(1+Math.floor(i/2));mesh.position.y+=(i+1)*.035;
    return [descriptor(item,mesh,placement,transfer)];
  });
}
// One descriptor and action constructor; controllers choose the playback
// clock and supply the existing hand model when there is one.
export function createTransferView(character,assets,item,transfer,campfire,itemView,acquireMesh){
  const placement=transferPlacement(item,transfer,campfire);
  if(!placement)return null;
  const mesh=acquireMesh(),point=new BABYLON.Vector3(transfer.point.x,transfer.point.surfaceY??0,transfer.point.z);
  return {...descriptor(item,mesh,placement,transfer),extras:createTransferExtras(character,assets,transfer,itemView,campfire),
    point,intoPit:!!transfer.pitId,pot:item.kind==="pot"};
}
export function createTransferAction(character,s,release){
  const end=s.placement.matrix.getTranslation();
  return s.style==="place"?createPickupAction(character,{kind:s.item.kind,x:s.point.x,y:end.y+.04,z:s.point.z},release,(s.transfer.hand??handSide(s.item))):
    createThrowAction(character,s.style,release,s.point,(s.transfer.hand??handSide(s.item)));
}
function releaseOne(s){
  Object.assign(s,captureTransferFlight(s.mesh,s.placement));
  if(s.rebound){
    const B=BABYLON;
    s.bounceEnd=new B.Vector3();s.bounceQ=new B.Quaternion();s.bounceScale=new B.Vector3();
    s.rebound.matrix.decompose(s.bounceScale,s.bounceQ,s.bounceEnd);
  }
}
export function releaseTransferGroup(s,character,campfire){
  if(s.released)return;
  if(s.pot&&s.intoPit)s.placement=campfire.nextDrop(s.item,s.transfer)||s.placement;
  character.rig.skeleton.computeAbsoluteMatrices();
  releaseOne(s);
  for(const extra of s.extras??[])releaseOne(extra);
}
function poseBounce(s,time,duration){
  const B=BABYLON,t=clamp(time/duration,0,1);
  // A short outward hop from the actual contact point. The destination
  // comes from the same authority-owned ground support as the world item.
  const sample=flingSample(t,s.item.kind);
  B.Vector3.LerpToRef(s.end,s.bounceEnd,sample.travel,s.mesh.position);
  s.mesh.position.y+=sample.lift;
  B.Vector3.LerpToRef(s.endScale,s.bounceScale,t,s.mesh.scaling);
  B.Quaternion.SlerpToRef(s.endQ,s.bounceQ,t,s.rotation);
  B.Quaternion.RotationAxisToRef(B.Axis.Z,sample.tumble,s.tumble);
  s.rotation.multiplyToRef(s.tumble,s.mesh.rotationQuaternion);
  return t;
}
function poseOne(s,time,current,tick){
  if(current?.groundBounce&&tick>=current.impactTick&&s.bounceEnd)return poseBounce(s,Math.max(0,(tick-current.impactTick)/tickRate),current.bounceFlight);
  if(current?.pitId&&current.impacted&&tick>=current.impactTick){
    const entry=current.pitItems?.find(e=>e.id===s.item.id);
    if(entry?.destination!=="bounce"){s.mesh.setEnabled(false);return 1;}
    if(s.bounceEnd)return poseBounce(s,Math.max(0,(tick-current.impactTick)/tickRate),current.bounceFlight);
  }
  return poseTransferFlight(s,time);
}
export function poseTransferGroup(s,time,current=s.transfer,tick=-Infinity){
  for(const extra of s.extras??[])poseOne(extra,time,current,tick);
  return poseOne(s,time,current,tick);
}
// One advance path for both live hand presentation and delayed room
// playout. Local release follows the responsive authored gesture as before;
// remote release also has its authoritative playout tick as a deadline.
// No item ownership or accepted transaction timing is changed here.
export const sameTransferView=(view,transfer)=>!!view&&!!transfer&&view.transfer.id===transfer.id&&view.transfer.startTick===transfer.startTick;
export function updateTransferView(s,character,walk,campfire,current,tick,dt,traversing,timeline=false){
  if(!s.release)s.release=(preparePot=!timeline)=>{
    if(s.released)return;
    if(preparePot&&s.pot)posePotCarry(character,s.mesh,walk);
    releaseTransferGroup(s,character,campfire);if((s.transfer.hand??handSide(s.item))==="L")walk.setLeftCarrying(null);else walk.setCarrying(false);
  };
  if(!timeline&&traversing&&!s.released){
    if(tick<s.transfer.releaseTick)return;
    s.release(false);s.actionDone=true;
  }
  if(timeline&&!s.released&&s.pot)posePotCarry(character,s.mesh,walk);
  if(!s.action&&!s.actionDone)s.action=createTransferAction(character,s,()=>s.release());
  if(!s.actionDone&&!traversing&&(!timeline||tick>=s.transfer.startTick)){
    s.actionDone=s.action.update(dt,walk);
    if(!timeline&&s.actionDone&&!s.released)s.release();
  }
  if(timeline&&tick>=s.transfer.releaseTick&&!s.released)s.release();
  if(!s.released){
    if(!timeline&&s.pot)posePotCarry(character,s.mesh,walk);
    return;
  }
  s.time=(s.time??0)+dt;
  return poseTransferGroup(s,timeline?Math.max(0,(tick-s.transfer.releaseTick)/tickRate):s.time,current,tick);
}
export function disposeTransferGroup(s){
  disposeHeldModel(s.mesh);
  for(const extra of s.extras??[])disposeHeldModel(extra.mesh);
}
