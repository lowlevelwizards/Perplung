// Atlas pixel bounds include a small transparent margin; the lower edge anchors each tuft.
const cells = [
  [29, 41, 222, 222], [283, 35, 475, 222],
  [32, 286, 219, 476], [281, 305, 483, 476]
];

export function createGrassPatches(scene, groundY) {
  const positions = [], normals = [], uvs = [], indices = [];
  let seed = 1739;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function tuft(x, z, height, angle, cell) {
    const [left, top, right, bottom] = cell;
    const width = height * (right - left) / (bottom - top);
    const y = groundY - 0.005;
    for (let plane = 0; plane < 2; plane++) {
      const a = angle + plane * Math.PI / 2;
      const dx = Math.cos(a) * width / 2, dz = Math.sin(a) * width / 2;
      const start = positions.length / 3;
      positions.push(x-dx,y,z-dz, x+dx,y,z+dz, x+dx,y+height,z+dz, x-dx,y+height,z-dz);
      normals.push(0,1,0, 0,1,0, 0,1,0, 0,1,0);
      uvs.push(left/512,1-bottom/512, right/512,1-bottom/512,
        right/512,1-top/512, left/512,1-top/512);
      indices.push(start,start+1,start+2, start,start+2,start+3);
    }
  }

  // Sparse, repeatable clusters around the study; leave a buffer beyond the dirt clearing.
  for (let ring = 0; ring < 3; ring++) {
    const patches = 6 + ring * 2;
    for (let p = 0; p < patches; p++) {
      const angle = (p + random() * 0.75) / patches * Math.PI * 2;
      const radius = 3.1 + ring * 2.4 + random() * 0.85;
      const cx = Math.cos(angle) * radius, cz = Math.sin(angle) * radius;
      const count = 3 + Math.floor(random() * 3);
      for (let i = 0; i < count; i++) {
        const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 0.65;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const height = 0.30 + random() * 0.20;
        // Include the maximum half-width so no blade overhangs the clearing.
        if (Math.hypot(x,z) < 2.4 + height * 0.6) continue;
        tuft(x, z, height, random() * Math.PI, cells[Math.floor(random() * cells.length)]);
      }
    }
  }

  const mesh = new BABYLON.Mesh("grass patches", scene);
  const data = new BABYLON.VertexData();
  Object.assign(data, {positions, normals, uvs, indices});
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();

  const url = new URL("../../assets/textures/grass-tufts.png", import.meta.url);
  const fresh = new URL(import.meta.url).searchParams.get("_fresh");
  if (fresh) url.searchParams.set("_fresh", fresh);
  const atlas = new BABYLON.Texture(url.href, scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  atlas.hasAlpha = true;
  atlas.wrapU = atlas.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  const material = new BABYLON.StandardMaterial("grass tufts", scene);
  // The atlas supplies only coverage; its transparent RGB must not tint the edges.
  material.opacityTexture = atlas;
  material.opacityTexture.getAlphaFromRGB = false;
  material.diffuseColor = BABYLON.Color3.FromHexString("#69AD42");
  material.specularColor = BABYLON.Color3.Black();
  material.backFaceCulling = false;
  material.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
  material.alphaCutOff = 0.5;
  mesh.material = material;
  return mesh;
}
