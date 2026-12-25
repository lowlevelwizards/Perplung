import { setGloss } from "../materials.js";
// Tiny shared meshes, no per-object materials or animation.
export function createBerry(scene){
  const B=BABYLON,parts=[];
  for(const [x,y,z,s] of [[-.21,-.15,0,.59],[.20,-.12,.04,.64],[0,.05,-.22,.63],[.02,.28,.10,.65]]){
    const m=B.MeshBuilder.CreateSphere("berry lobe",{diameter:s,segments:5},scene);
    m.position.set(x,y,z);parts.push(m);
  }
  const mesh=B.Mesh.MergeMeshes(parts,true,true);
  const material=new B.StandardMaterial("berry",scene);material.diffuseColor=B.Color3.FromHexString("#98516c");setGloss(material);mesh.material=material;mesh.setEnabled(false);
  return {mesh,material,shade(){}};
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
