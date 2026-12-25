import { throwArc } from "../game/actions.js";
import { clamp } from "../math.js";
import { createHeldModel, disposeHeldModel } from "./held.js";
import { createPickupAction } from "./pickup.js";
import { createThrowAction } from "./throw.js";
const tumbleByItem={stick:.42,mushroom:.24,stone:.14,pot:0};
// The same authored flight, tumble and short-path rotation for all clients.
export function poseTransferFlight(s,time){
  const B=BABYLON;
  const duration=s.transfer.flight;
  const t=clamp(time/duration,0,1);
  B.Vector3.LerpToRef(s.start,s.end,t,s.mesh.position);
  const arc=throwArc[s.style]??.65;
  s.mesh.position.y+=arc*4*t*(1-t);
  B.Vector3.LerpToRef(s.startScale,s.endScale,t,s.mesh.scaling);
  // One brief wobble, scaled by throw distance and mass; the shortest
  // quaternion path restores the real ground orientation without full spins.
  const amount=s.style==="place"?0:tumbleByItem[s.item.kind]*Math.min(1,s.reach/2);
  B.Quaternion.RotationAxisToRef(B.Axis.Z,Math.sin(Math.PI*t)*amount,s.tumble);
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
function createTransferExtras(character,assets,transfer,itemView){
  if(transfer.pitId)return [];
  return (transfer.ids??[]).slice(1).flatMap((id,i)=>{
    const item=itemView(id);if(!item?.record)return [];
    const placement=groundTransferPlacement(item,transfer);
    const mesh=createHeldModel(character,assets,item,"R","bunch transfer:"+id);
    mesh.position.x+=(i%2?-.055:.055)*(1+Math.floor(i/2));mesh.position.y+=(i+1)*.035;
    return [{item,mesh,placement,transfer,style:transfer.style,reach:transfer.reach,released:false}];
  });
}
// One descriptor and action constructor; controllers choose the playback
// clock and supply the existing hand model when there is one.
export function createTransferView(character,assets,item,transfer,campfire,itemView,acquireMesh){
  const placement=transfer.pitId?campfire.nextDrop(item,transfer):groundTransferPlacement(item,transfer);
  if(!placement)return null;
  const mesh=acquireMesh(),point=new BABYLON.Vector3(transfer.point.x,transfer.point.surfaceY??0,transfer.point.z);
  return {item,mesh,placement,extras:createTransferExtras(character,assets,transfer,itemView),
    transfer,style:transfer.style,reach:transfer.reach,point,released:false,intoPit:!!transfer.pitId,pot:item.kind==="pot"};
}
export function createTransferAction(character,s,release){
  const end=s.placement.matrix.getTranslation();
  return s.style==="place"?createPickupAction(character,{kind:s.item.kind,x:s.point.x,y:end.y+.04,z:s.point.z},release,"R"):
    createThrowAction(character,s.style,release,s.point);
}
export function releaseTransferGroup(s,character,campfire){
  if(s.pot&&s.intoPit)s.placement=campfire.nextPot(s.transfer.yaw)||s.placement;
  character.rig.skeleton.computeAbsoluteMatrices();
  Object.assign(s,captureTransferFlight(s.mesh,s.placement));
  for(const extra of s.extras??[])Object.assign(extra,captureTransferFlight(extra.mesh,extra.placement));
}
export function poseTransferGroup(s,time){
  for(const extra of s.extras??[])poseTransferFlight(extra,time);
  return poseTransferFlight(s,time);
}
export function disposeTransferGroup(s){
  disposeHeldModel(s.mesh);
  for(const extra of s.extras??[])disposeHeldModel(extra.mesh);
}
