import { clamp } from "../math.js";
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
