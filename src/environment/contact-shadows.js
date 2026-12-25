import { countBufferUpload } from "../performance-metrics.js";
// A static batch of soft ground contacts, shared by vegetation and placed props.
// Each footprint is [x, z, halfWidth, halfDepth, strength, optional yaw, optional support ID and height].
export function createContactShadows(scene, surfaceY, contacts, sharedMaterial = null) {
  const positions=[],normals=[],uvs=[],indices=[],colors=[];
  const conform=typeof surfaceY==="function",subdivisions=conform?3:1,stride=subdivisions+1,verts=stride*stride;
  function writeContact(i,contact,opacity=true){
    const [x,z,rx,rz,strength,yaw=0]=contact,c=Math.cos(yaw),s=Math.sin(yaw);
    for(let row=0;row<stride;row++)for(let col=0;col<stride;col++){
      const u=col/subdivisions,v=row/subdivisions,dx=(2*u-1)*rx,dz=(2*v-1)*rz,
        wx=x+dx*c+dz*s,wz=z-dx*s+dz*c,k=i*verts+row*stride+col;
      const receiver=conform?surfaceY(wx,wz,contact):{y:surfaceY};
      positions[k*3]=wx;positions[k*3+1]=(receiver?.y??contact[7]??0)+(conform?.018:.002);positions[k*3+2]=wz;
      if(opacity)colors[k*4+3]=receiver?strength:0;
    }
  }
  for(let i=0;i<contacts.length;i++){
    const start=i*verts;
    for(let row=0;row<stride;row++)for(let col=0;col<stride;col++){
      normals.push(0,1,0);uvs.push(col/subdivisions,row/subdivisions);colors.push(1,1,1,1);
      if(row<subdivisions&&col<subdivisions){const a=start+row*stride+col,b=a+1,c=a+stride,d=c+1;indices.push(a,c,d,a,d,b);}
    }
    writeContact(i,contacts[i]);
  }

  const mesh = new BABYLON.Mesh("ground contact shadows", scene);
  const data = new BABYLON.VertexData();
  Object.assign(data, {positions, normals, uvs, indices, colors});
  data.applyToMesh(mesh);
  if(!sharedMaterial){
    mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind,colors,true);
    mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind,positions,true);
  }
  const contactIndices=new Map(contacts.map((contact,i)=>[contact,i]));
  let colorDirty=false,positionDirty=false;
  mesh.flushContacts=()=>{
    if(positionDirty){mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind,positions,true);countBufferUpload();}
    if(colorDirty){mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind,colors);countBufferUpload();}
    colorDirty=positionDirty=false;
  };
  // Remove one collected object's contact without rebuilding the shared batch.
  mesh.hideContact=contact=>{
    const i=contactIndices.get(contact);
    if(i===undefined)return;
    for(let v=0;v<verts;v++)colors[(i*verts+v)*4+3]=0;
    colorDirty=true;
  };
  mesh.moveContact=(contact,next)=>{
    const i=contactIndices.get(contact);if(i===undefined)return;
    writeContact(i,next);
    contact.splice(0,contact.length,...next);
    colorDirty=positionDirty=true;
  };
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  mesh.alphaIndex = 1;
  mesh.freezeWorldMatrix();

  if (sharedMaterial) {
    mesh.material = sharedMaterial;
    return mesh;
  }
  // One tiny, reusable radial alpha mask. Vertex alpha supplies each object's strength.
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5 - size/2)/(size/2), (y + 0.5 - size/2)/(size/2));
    pixels[(y*size+x)*4+3] = Math.round(255 * Math.pow(Math.max(0, 1-r*r), 2));
  }
  const texture = BABYLON.RawTexture.CreateRGBATexture(pixels, size, size, scene, true, false,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const material = new BABYLON.StandardMaterial("contact shade", scene);
  material.disableLighting = true;
  material.diffuseColor = BABYLON.Color3.Black();
  material.emissiveColor = BABYLON.Color3.FromHexString("#23372F");
  material.opacityTexture = texture;
  material.opacityTexture.getAlphaFromRGB = false;
  material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  return mesh;
}
