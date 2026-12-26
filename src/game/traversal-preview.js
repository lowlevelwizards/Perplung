// A workbench clip is a recording of the normal motor on actual generated
// geometry. No dummy obstacle height, alternate rig, or gameplay mutations.
import {createMotion,advanceMotion,isTraversing} from "./motor.js";
import {planHandTraversal} from "./mantle.js";
import {planLowStep} from "./low-step.js";
import {landforms,reliefWorld} from "../environment/terrain-relief.js";
import {bodyRadius,hullContains} from "./collision.js";
const dt=1/60,zero={x:0,z:0};
function startFor(kind,hulls,spot){
  if(kind==="slide"){
    const ravine=landforms.find(f=>f.kind==="ravine"),dir={x:-ravine.c,z:ravine.s};
    for(const v of [0,1.2,-1.2,2.4,-2.4]){
      const p=reliefWorld(ravine,3.7,v),m=createMotion(p.x,p.z,Math.atan2(-dir.x,-dir.z));
      if(hulls.some(h=>hullContains(h,p.x,p.z,bodyRadius)))continue;
      const trial=structuredClone(m);
      for(let i=0;i<140;i++){advanceMotion(trial,dt,dir,false,null,undefined,null,hulls,0,true,true,true);if(trial.traversal?.slopeSlide)return {m,dir};}
    }
    return null;
  }
  if(kind==="jump")return {m:createMotion(spot.x,spot.z,0),dir:zero};
  // Search actual authored approaches once when the preset is selected.
  const preferred=kind==="climb"?"rock-3":kind==="mantle"?"rock-5":"rock-1";
  const sorted=[...hulls].sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
  for(const h of sorted)for(let i=0;i<16;i++){
    const a=i*Math.PI/8,dx=Math.cos(a),dz=Math.sin(a);let r=Infinity;
    for(const e of h.edges){const v=e.nx*dx+e.nz*dz;if(v>1e-8)r=Math.min(r,(e.offset+bodyRadius-e.nx*h.x-e.nz*h.z)/v);}
    if(!Number.isFinite(r))continue;
    const m=createMotion(h.x+dx*(r+.025),h.z+dz*(r+.025),Math.atan2(dx,dz)),dir={x:-dx*.44,z:-dz*.44};
    if(hulls.some(k=>hullContains(k,m.position.x,m.position.z,bodyRadius)))continue;
    if(kind==="step"){
      const goal={x:m.position.x-dx*.16,z:m.position.z-dz*.16};
      if(planLowStep(m,m.yaw,goal,hulls,1.15,null))return {m,dir};
    }else if(planHandTraversal(m,dir,hulls)?.kind===kind)return {m,dir};
  }
  return null;
}
export function traversalPreview(kind,hulls,spot){
  const start=startFor(kind,hulls,spot);if(!start)return [];
  const {m,dir}=start,frames=[],record=()=>frames.push(structuredClone(m));
  for(let i=0;i<8;i++){advanceMotion(m,dt,zero,false,null,undefined,null,hulls);record();}
  let seen=false,after=0;
  for(let i=0;i<180;i++){
    const input=seen?zero:dir;
    advanceMotion(m,dt,input,false,null,undefined,null,hulls,kind==="step"||kind==="slide"?0:1,true,true,kind==="slide");
    record();
    if(isTraversing(m))seen=true;
    if(seen&&!isTraversing(m)&&++after>=15)break;
  }
  return seen?frames:[];
}
