import { clamp } from "../math.js";
import { createHeldModel, disposeHeldModel } from "./held.js";
// The same authored flight, tumble and short-path rotation for all clients.
export function poseTransferFlight(s,time){
  const B=BABYLON;
  const duration=s.transfer.flight;
  const t=clamp(time/duration,0,1);
  s.mesh.position.copyFrom(B.Vector3.Lerp(s.start,s.end,t));
  const arc=s.style==="place"?.025:s.style==="behind"?.52:s.style==="underhand"?.30:.65;
  s.mesh.position.y+=arc*4*t*(1-t);
  s.mesh.scaling.copyFrom(B.Vector3.Lerp(s.startScale,s.endScale,t));
  // One brief wobble, scaled by throw distance and mass; the shortest
  // quaternion path restores the real ground orientation without full spins.
  const profile={stick:.42,mushroom:.24,stone:.14,pot:0},amount=s.style==="place"?0:profile[s.item.kind]*Math.min(1,s.reach/2);
  const tumble=B.Quaternion.RotationAxis(B.Axis.Z,Math.sin(Math.PI*t)*amount);
  s.mesh.rotationQuaternion=B.Quaternion.Slerp(s.startQ,s.endQ,s.style==="place"?t:Math.min(1,t*.8+t*t*.2)).multiply(tumble);
  return t;
}
export function captureTransferFlight(mesh,placement){
  const B=BABYLON,world=mesh.computeWorldMatrix(true).clone();
  const startScale=new B.Vector3(),startQ=new B.Quaternion(),start=new B.Vector3();
  world.decompose(startScale,startQ,start);
  mesh.parent=null;mesh.position.copyFrom(start);mesh.rotationQuaternion=startQ.clone();mesh.scaling.copyFrom(startScale);
  const endQ=new B.Quaternion(),end=new B.Vector3(),endScale=new B.Vector3();
  placement.matrix.decompose(endScale,endQ,end);
  return {released:true,start,startQ,startScale,end,endQ,endScale};
}

// Shared local/remote bunch presentation. The accepted transfer owns the
// landing plan; every original model flies once, with one authored arm pose.
export function groundTransferPlacement(item,transfer){
  const p=transfer.landings?.find(l=>l.id===item.id);
  return p?item.record.prepareDrop(p.x,p.z,p.yaw,p.burial):item.record?.prepareDrop(transfer.point.x,transfer.point.z,transfer.yaw);
}
export function createTransferExtras(character,assets,transfer,itemView){
  if(transfer.pitId)return [];
  return (transfer.ids??[]).slice(1).flatMap((id,i)=>{
    const item=itemView(id);if(!item?.record)return [];
    const placement=groundTransferPlacement(item,transfer);
    const mesh=createHeldModel(character,assets,item,"R","bunch transfer:"+id);
    mesh.position.x+=(i%2?-.055:.055)*(1+Math.floor(i/2));mesh.position.y+=(i+1)*.035;
    return [{item,mesh,placement,transfer,style:transfer.style,reach:transfer.reach,released:false}];
  });
}
export function releaseTransferGroup(s){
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
