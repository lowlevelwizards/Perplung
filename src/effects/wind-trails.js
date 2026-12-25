import { countBufferUpload } from "../performance-metrics.js";
import { smooth } from "../math.js";
import { randomStream } from "../environment/generation.js";
import { terrainHeight } from "../environment/terrain.js";

// One smooth stroke in the wind plane. A few strokes briefly develop
// a full cycloid-like loop, then straighten as they disperse. The ordinary
// stroke stays a simple flowing swoosh, not a repeating corkscrew.
export function windStrokeAt(t,age,length,phase,curl,out={}){
  const bend=.19*Math.sin(t*4.1+phase+age*1.4)*Math.sin(t*Math.PI);
  const u=Math.max(0,Math.min(1,(t-.25)/.52)),theta=2*Math.PI*smooth(u);
  const loop=curl*length*.20*smooth(age/.25)*smooth((1-age)/.24);
  out.along=(t-.5)*length+loop*Math.sin(theta);
  out.across=bend+loop*(1-Math.cos(theta));
  return out;
}
// A tiny fixed pool of hand-drawn-looking air strokes. They are cosmetic
// only, visible during stronger gusts, and share the same wind field as
// the leaves. One mesh; no mesh, material or particle allocation at birth.
export function createWindTrails(scene,wind,seed=0,lighting=null){
  const B=BABYLON,capacity=3,segments=40,stride=(segments+1)*2;
  const positions=new Float32Array(capacity*stride*3),colors=new Float32Array(capacity*stride*4),indices=[];
  const trails=Array.from({length:capacity},()=>({age:0,life:0,x:0,z:0,length:0,phase:0,curl:0,bank:1}));
  const random=randomStream((seed^0x3b9d19)>>>0),range=(a,b)=>a+(b-a)*random(),flow={},point={};
  const alongs=new Float32Array(segments+1),crosses=new Float32Array(segments+1);
  // Fixed ribbon geometry factors never depend on time or gust strength.
  const halfWidths=Array.from({length:segments+1},(_,k)=>{
    const t=k/segments;return .041*smooth(t/.11)*smooth((1-t)/.15);
  });
  const edgeFade=Array.from({length:segments+1},(_,k)=>{
    const t=k/segments;return smooth(t/.075)*smooth((1-t)/.085);
  });
  for(let i=0;i<capacity*stride;i++)colors[i*4]=colors[i*4+1]=colors[i*4+2]=1;
  for(let p=0;p<capacity;p++)for(let k=0;k<segments;k++){
    const i=p*stride+k*2;indices.push(i,i+1,i+3,i,i+3,i+2);
  }
  const mesh=new B.Mesh("ambient gust strokes",scene),data=new B.VertexData();
  Object.assign(data,{positions,colors,indices});data.applyToMesh(mesh,true);
  const material=new B.StandardMaterial("air strokes",scene);
  material.disableLighting=true;material.emissiveColor=B.Color3.FromHexString("#E5F7DB");
  const basePigment=material.emissiveColor.clone();
  material.diffuseColor=B.Color3.White();material.specularColor=B.Color3.Black();
  material.backFaceCulling=false;material.disableDepthWrite=true;
  material.transparencyMode=B.Material.MATERIAL_ALPHABLEND;
  mesh.material=material;mesh.hasVertexAlpha=true;mesh.isPickable=false;
  mesh.renderingGroupId=1;mesh.alphaIndex=2;mesh.setEnabled(false);
  let cooldown=.8,visible=false;
  function clear(){
    if(!visible)return;
    for(const p of trails)p.life=0;
    for(let i=0;i<capacity*stride;i++)colors[i*4+3]=0;
    visible=false;mesh.setEnabled(false);cooldown=.7;
  }
  function update(dt,origin,active){
    if(!active||!origin){clear();return;}
    cooldown-=dt;let born=false;
    if(cooldown<=0&&wind.frame.strength>.55&&wind.sample(origin.x,origin.z,flow).pressure>.38){
      const p=trails.find(p=>p.life<=0);
      if(p){
        const side=range(-3.0,3.0),distance=range(1.9,3.8),dir=wind.frame;
        p.x=origin.x-dir.x*distance-dir.z*side;p.z=origin.z-dir.z*distance+dir.x*side;
        p.life=range(1.4,2.1);p.age=0;p.length=range(1.3,2.3);p.phase=range(0,Math.PI*2);
        p.curl=random()<.35?range(.80,1.10):0;p.bank=random()<.5?-1:1;
        if(p.curl)p.life+=.30;
        cooldown=range(1.7,3.5);born=true;
      }
    }
    // No field sample, buffer writes, or tint changes while waiting for
    // the next eligible gust. Dead vertices are cleared once at death.
    if(!visible&&!born)return;
    let living=0;
    for(let slot=0;slot<capacity;slot++){
      const p=trails[slot],offset=slot*stride;
      if(p.life<=0)continue;
      p.age+=dt;
      if(p.age>=p.life){
        p.life=0;for(let k=0;k<stride;k++)colors[(offset+k)*4+3]=0;
        continue;
      }
      living++;
      wind.sample(p.x,p.z,flow);
      p.x+=flow.x*dt*2.35;p.z+=flow.z*dt*2.35;
      const age=p.age/p.life,fade=smooth(age/.2)*smooth((1-age)/.35),dir=wind.frame;
      const length=p.length*(.75+.25*Math.sin(age*Math.PI)),lift=.42+.20*age;
      for(let k=0;k<=segments;k++){
        windStrokeAt(k/segments,age,length,p.phase,p.curl,point);
        alongs[k]=point.along;crosses[k]=point.across;
      }
      for(let k=0;k<=segments;k++){
        const t=k/segments,along=alongs[k],across=crosses[k],bank=p.bank;
        const x=p.x+dir.x*along-dir.z*across*.68*bank,z=p.z+dir.z*along+dir.x*across*.68*bank;
        const y=terrainHeight(x,z)+lift+across*.73+.07*Math.sin(t*Math.PI*1.4+age);
        // Keep an even, definite stroke along most of the curve. Only
        // the ends taper/fade; the whole ribbon still dissolves in time.
        const half=halfWidths[k],edge=edgeFade[k];
        // Build a proper ribbon perpendicular to its local tangent, even
        // on the backward part of a loop. No pinched or folded triangles.
        const prev=Math.max(0,k-1),next=Math.min(segments,k+1);
        const da=alongs[next]-alongs[prev],dc=crosses[next]-crosses[prev],mag=Math.hypot(da,dc)||1;
        const na=-dc/mag*half,nc=da/mag*half;
        for(let j=0;j<2;j++){
          const i=offset+k*2+j,sign=j?1:-1;
          positions[i*3]=x+(dir.x*na-dir.z*nc*.68*bank)*sign;
          positions[i*3+1]=y+nc*.73*sign;
          positions[i*3+2]=z+(dir.z*na+dir.x*nc*.68*bank)*sign;
          colors[i*4+3]=.47*edge*fade;
        }
      }
    }
    if(!living){if(visible){visible=false;mesh.setEnabled(false);}return;}
    if(!visible){visible=true;mesh.setEnabled(true);}
    if(lighting){
      const c=lighting.effectTint,r=basePigment.r*c.r,g=basePigment.g*c.g,b=basePigment.b*c.b,old=material.emissiveColor;
      if(old.r!==r||old.g!==g||old.b!==b)old.set(r,g,b);
    }
    mesh.updateVerticesData(B.VertexBuffer.PositionKind,positions,true);countBufferUpload();
    mesh.updateVerticesData(B.VertexBuffer.ColorKind,colors);countBufferUpload();
  }
  return {update,clear};
}
