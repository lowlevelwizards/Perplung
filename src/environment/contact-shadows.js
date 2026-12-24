// A static batch of soft ground contacts, shared by vegetation and placed props.
// Each footprint is [x, z, halfWidth, halfDepth, strength, optional yaw].
export function createContactShadows(scene, surfaceY, contacts, sharedMaterial = null) {
  const positions = [], normals = [], uvs = [], indices = [], colors = [];
  for (const [x, z, rx, rz, strength, yaw = 0] of contacts) {
    const start = positions.length / 3;
    const cosine = Math.cos(yaw), sine = Math.sin(yaw);
    for (const [u, v] of [[0,0], [0,1], [1,1], [1,0]]) {
      const dx = (2*u-1)*rx, dz = (2*v-1)*rz;
      positions.push(x + dx*cosine + dz*sine, surfaceY + 0.002, z - dx*sine + dz*cosine);
      normals.push(0,1,0);
      uvs.push(u,v);
      colors.push(1,1,1,strength);
    }
    indices.push(start,start+1,start+2,start,start+2,start+3);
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
    if(positionDirty)mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind,positions,true);
    if(colorDirty)mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind,colors);
    colorDirty=positionDirty=false;
  };
  // Remove one collected object's contact without rebuilding the shared batch.
  mesh.hideContact=contact=>{
    const i=contactIndices.get(contact);
    if(i===undefined)return;
    for(let v=0;v<4;v++)colors[(i*4+v)*4+3]=0;
    colorDirty=true;
  };
  mesh.moveContact=(contact,next)=>{
    const i=contactIndices.get(contact);if(i===undefined)return;
    const [x,z,rx,rz,strength,yaw=0]=next;
    const cosine=Math.cos(yaw),sine=Math.sin(yaw);
    [[0,0],[0,1],[1,1],[1,0]].forEach(([u,v],j)=>{
      const dx=(2*u-1)*rx,dz=(2*v-1)*rz,k=i*4+j;
      positions[k*3]=x+dx*cosine+dz*sine;
      positions[k*3+2]=z-dx*sine+dz*cosine;
      colors[k*4+3]=strength;
    });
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
