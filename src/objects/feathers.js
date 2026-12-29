import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {featherStyles} from "../game/catalog.js";

// A satin, slightly arched vane with a broad highlight along the shaft.
// Closed low-poly sections make the silhouette legible from either side;
// the little stepped edge is authored, not a dense collection of barbs.
export function featherGeometry(style){
  const positions=[],indices=[],pigments=[];
  const sections=[[-.63,.034],[-.46,.045],[-.34,.45],[-.18,.78],[.04,1],[.15,.72],[.22,.84],[.41,.68],[.60,.08]];
  for(const [x,r] of sections){
    const u=(x+.63)/1.23,c=style.curve*Math.sin(u*Math.PI),w=r*style.width,
      base=.024+.035*r,stem=Math.min(w*.75,.027),rise=.044*r;
    const ring=[[base+rise,-stem],[base+rise,stem],[.008,w*.91],[0,w],[ -.012,w*.87],[-.027,0],[-.012,-w],[0,-w],[.008,-w*.90]];
    for(let j=0;j<ring.length;j++){
      const [y,z]=ring[j];positions.push(x,y+c*.40,z+c);
      pigments.push(x<-.40?style.shaft:u>.66?style.tip:j>=6?style.side:style.base);
    }
  }
  const n=9;
  for(let i=0;i<sections.length-1;i++)for(let j=0;j<n;j++){
    const a=i*n+j,b=i*n+(j+1)%n;
    indices.push(a,b+n,b,a,a+n,b+n);
  }
  const end=(sections.length-1)*n;
  for(let j=1;j<n-1;j++)indices.push(0,j,j+1,end,end+j+1,end+j);
  return {positions,indices,pigments};
}
export function createFeatherAssets(scene){
  const B=BABYLON,material=setGloss(new B.StandardMaterial("feather pigment",scene),.08);
  material.diffuseColor=B.Color3.White();
  return Object.fromEntries(Object.entries(featherStyles).map(([kind,style])=>{
    const {positions,indices,pigments}=featherGeometry(style),{mesh,shade}=createShadedMesh(scene,kind,positions,indices);
    const colors=new Float32Array(indices.length*4);
    for(let i=0;i<indices.length;i+=3){
      const face=indices.slice(i,i+3),shaft=face.every(k=>k%9===0||k%9===1)&&face.some(k=>positions[k*3]<.41);
      for(let j=0;j<3;j++){const c=B.Color3.FromHexString(shaft?style.shaft:pigments[face[j]]);colors.set([c.r,c.g,c.b,1],(i+j)*4);}
    }
    mesh.setVerticesData(B.VertexBuffer.ColorKind,colors);mesh.material=material;shade("smooth");mesh.setEnabled(false);
    return [kind,{mesh,shade,material}];
  }));
}
