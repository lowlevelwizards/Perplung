import { berryShape } from "../game/catalog.js";
import { setGloss } from "../materials.js";
// Tiny shared meshes, no per-object materials or animation.
export function createBerry(scene){
  const B=BABYLON,material=new B.StandardMaterial("blackberry",scene);
  material.diffuseColor=B.Color3.White();setGloss(material,.20);
  const colorMesh=(mesh,hex)=>{
    const c=B.Color3.FromHexString(hex),colors=[];
    for(let i=0;i<mesh.getTotalVertices();i++)colors.push(c.r,c.g,c.b,1);
    mesh.setVerticesData(B.VertexBuffer.ColorKind,colors);return mesh;
  };
  function model(red){
    const parts=[],lobes=[];
    for(const [count,rad,y,d,phase] of [[5,.25,.24,.46,.35],[5,.26,-.025,.46,.95],[3,.15,-.29,.43,.50]]){
      for(let i=0;i<count;i++){const a=phase+i*2*Math.PI/count;lobes.push([Math.cos(a)*rad,y,Math.sin(a)*rad,d]);}
    }
    lobes.push([0,.37,0,.36]);
    for(const [i,[x,y,z,d]] of lobes.entries()){
      const m=B.MeshBuilder.CreateSphere("berry lobe",{diameter:d,segments:5},scene);
      m.position.set(x,y,z);m.scaling.y=1.08;
      parts.push(colorMesh(m,i===0||i===3||i===7?(red?"#CD6A64":"#865883"):(red?"#B25957":"#69466F")));
    }
    // Oversized five-leaved calyx, bigger again than the approved model.
    for(let j=0;j<5;j++){
      const a=j*Math.PI*2/5,leaf=B.MeshBuilder.CreateSphere("berry calyx",{diameter:1,segments:4},scene);
      leaf.scaling.set(.49,.16,.29);leaf.rotation.y=-a;leaf.position.set(Math.cos(a)*.20,.49,Math.sin(a)*.20);
      parts.push(colorMesh(leaf,"#A4C65E"));
    }
    const stalk=B.MeshBuilder.CreateTube("upright berry stem",{path:[new B.Vector3(0,.49,0),new B.Vector3(0,berryShape.stemY,0)],radiusFunction:i=>i===0?.16:.135,tessellation:6,cap:B.Mesh.CAP_ALL},scene);
    parts.push(colorMesh(stalk,"#809641"));
    const mesh=B.Mesh.MergeMeshes(parts,true,true);mesh.material=material;mesh.setEnabled(false);return mesh;
  }
  return {mesh:model(false),unripe:model(true),material,shade(){}};
}
export function createBrambles(scene){
  const B=BABYLON,positions=[],indices=[],colors=[];
  // Crossed stubby thorny stems with a few shorter spurs; not a dense bush.
  for(let i=0;i<11;i++){
    const a=i*2.399963,rad=i<3?.07:.15+(i%3)*.035,x=Math.cos(a)*rad,z=Math.sin(a)*rad;
    const length=.15+(i%4)*.035,dx=Math.cos(a)*length,dz=Math.sin(a)*length;
    const p=[new B.Vector3(x-dx,.015,z-dz),new B.Vector3(x+dx,.48+(i%3)*.085,z+dz)];
    const c=B.Color3.FromHexString(i%2?"#976c6c":"#795564");
    const append=stem=>{
      const copy=stem.getVerticesData(B.VertexBuffer.PositionKind),ix=stem.getIndices(),offset=positions.length/3;
      positions.push(...copy);indices.push(...ix.map(n=>n+offset));for(let j=0;j<copy.length/3;j++)colors.push(c.r,c.g,c.b,1);stem.dispose();
    };
    append(B.MeshBuilder.CreateTube("thorn stem",{path:p,radius:.024,tessellation:5,cap:B.Mesh.CAP_ALL},scene));
    // Short upward fork on every other stem, kept inside the patch radius.
    if(i%2===0){
      const base=B.Vector3.Lerp(p[0],p[1],.55),tip=base.add(new B.Vector3(-Math.sin(a)*.105,.13,Math.cos(a)*.105));
      append(B.MeshBuilder.CreateTube("thorn spur",{path:[base,tip],radiusFunction:n=>n?.007:.022,tessellation:4,cap:B.Mesh.CAP_ALL},scene));
    }
  }
  const mesh=new B.Mesh("bramble patch",scene),normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  const data=new B.VertexData();Object.assign(data,{positions,indices,normals,colors});data.applyToMesh(mesh);
  const material=new B.StandardMaterial("bramble wood",scene);material.diffuseColor=B.Color3.White();setGloss(material,.05);mesh.material=material;mesh.setEnabled(false);
  return {mesh,material,shade(){}};
}
