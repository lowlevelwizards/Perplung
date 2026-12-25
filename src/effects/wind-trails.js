import { smooth } from "../math.js";
import { randomStream } from "../environment/generation.js";
import { terrainHeight } from "../environment/terrain.js";

// A tiny fixed pool of hand-drawn-looking air strokes. They are cosmetic
// only, visible during stronger gusts, and share the same wind field as
// the leaves. One mesh; no mesh, material or particle allocation at birth.
export function createWindTrails(scene,wind,seed=0){
  const B=BABYLON,capacity=3,segments=12,stride=(segments+1)*2;
  const positions=new Float32Array(capacity*stride*3),colors=new Float32Array(capacity*stride*4),indices=[];
  const trails=Array.from({length:capacity},()=>({age:0,life:0,x:0,z:0,length:0,phase:0}));
  const random=randomStream((seed^0x3b9d19)>>>0),range=(a,b)=>a+(b-a)*random(),flow={};
  for(let p=0;p<capacity;p++)for(let k=0;k<segments;k++){
    const i=p*stride+k*2;indices.push(i,i+1,i+3,i,i+3,i+2);
  }
  const mesh=new B.Mesh("ambient gust strokes",scene),data=new B.VertexData();
  Object.assign(data,{positions,colors,indices});data.applyToMesh(mesh,true);
  const material=new B.StandardMaterial("air strokes",scene);
  material.disableLighting=true;material.emissiveColor=B.Color3.FromHexString("#E5F7DB");
  material.diffuseColor=B.Color3.White();material.specularColor=B.Color3.Black();
  material.backFaceCulling=false;material.disableDepthWrite=true;
  material.transparencyMode=B.Material.MATERIAL_ALPHABLEND;
  mesh.material=material;mesh.hasVertexAlpha=true;mesh.isPickable=false;
  mesh.renderingGroupId=1;mesh.alphaIndex=2;mesh.setEnabled(false);
  let cooldown=.8,visible=false;
  function clear(){
    if(!visible)return;
    for(const p of trails)p.life=0;
    visible=false;mesh.setEnabled(false);cooldown=.7;
  }
  function update(dt,origin,active){
    if(!active||!origin){clear();return;}
    const gust=wind.sample(origin.x,origin.z,flow);
    cooldown-=dt;
    if(cooldown<=0&&wind.frame.strength>.55&&gust.pressure>.38){
      const p=trails.find(p=>p.life<=0);
      if(p){
        const side=range(-3.0,3.0),distance=range(1.9,3.8),dir=wind.frame;
        p.x=origin.x-dir.x*distance-dir.z*side;p.z=origin.z-dir.z*distance+dir.x*side;
        p.life=range(1.4,2.1);p.age=0;p.length=range(1.3,2.3);p.phase=range(0,Math.PI*2);
        cooldown=range(1.7,3.5);
      }
    }
    let living=0;
    for(let slot=0;slot<capacity;slot++){
      const p=trails[slot],offset=slot*stride;
      if(p.life>0){p.age+=dt;if(p.age>=p.life)p.life=0;}
      if(p.life<=0){
        for(let k=0;k<stride;k++)colors[(offset+k)*4+3]=0;
        continue;
      }
      living++;
      wind.sample(p.x,p.z,flow);
      p.x+=flow.x*dt*2.35;p.z+=flow.z*dt*2.35;
      const age=p.age/p.life,fade=smooth(age/.2)*smooth((1-age)/.35),dir=wind.frame;
      const length=p.length*(.75+.25*Math.sin(age*Math.PI)),lift=.42+.20*age;
      for(let k=0;k<=segments;k++){
        const t=k/segments,along=(t-.5)*length,bend=.19*Math.sin(t*4.1+p.phase+age*1.4)*Math.sin(t*Math.PI);
        const x=p.x+dir.x*along-dir.z*bend,z=p.z+dir.z*along+dir.x*bend;
        const y=terrainHeight(x,z)+lift+.10*Math.sin(t*Math.PI*1.4+age);
        const taper=Math.sin(Math.PI*t)**.7,half=.035*taper;
        for(let j=0;j<2;j++){
          const i=offset+k*2+j,sign=j?1:-1;
          positions[i*3]=x-dir.z*half*.56*sign;
          positions[i*3+1]=y+half*.83*sign;
          positions[i*3+2]=z+dir.x*half*.56*sign;
          colors[i*4]=colors[i*4+1]=colors[i*4+2]=1;
          colors[i*4+3]=.38*taper*fade;
        }
      }
    }
    if(!living){if(visible){visible=false;mesh.setEnabled(false);}return;}
    if(!visible){visible=true;mesh.setEnabled(true);}
    mesh.updateVerticesData(B.VertexBuffer.PositionKind,positions,true);
    mesh.updateVerticesData(B.VertexBuffer.ColorKind,colors);
  }
  return {update,clear};
}
