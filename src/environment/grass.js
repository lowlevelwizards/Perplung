import { densityKeep } from "./lod.js";
import { surfaceAt,terrainNormal } from "./terrain.js";
import { plantRenderer,grassBatchLimit } from "./plant-render.js";
import { randomStream } from "./generation.js";
import { setGloss } from "../materials.js";
import { attachWind } from "./wind.js";

const baseColor=[89/255,173/255,99/255];
const contact={reach:.44,widthReach:.65,bend:.90,drop:.37,frequency:16,recovery:10};
export function createGrassPatches(scene,groundY,contacts,grass,wind,resources,system,detail=0){
  const segments=detail===0?4:detail===1?2:1;
  const rootY=groundY-.028;
  const positions=[],normals=[],uvs=[],indices=[],colors=[],tufts=[],plantRoot=[],plantShape=[],windData=[];
  for(const t of grass.tufts){
    if(!densityKeep(t.x,t.z,detail))continue;
    const {x,z,width,height,bend,lean,cell,color,surfaceColor,surfaceNormal}=t,[left,top,right,bottom]=cell;
    const start=positions.length/3,y=t.rootY??surfaceAt(x,z).y-.038;
    const normal=t.surfaceNormal??(t.rootY==null?terrainNormal(x,z):[0,1,0]);
    tufts.push({...t,start,displayY:y,contactRadius:t.rootY==null&&!detail?width*contact.widthReach+contact.reach:0,
      contactFrequency:contact.frequency,contactRecoveryFrequency:contact.recovery});
    for (let row = 0; row <= segments; row++) {
      const t = row / segments;
      // Cool, occluded roots fade into warmer tips using the existing vertex colors.
      const light = t*t*(3-2*t);
      const [red,green,blue]=surfaceColor
        ? surfaceColor.map((c,i)=>c/baseColor[i])
        : [color[0]*(.62+light*.44),color[1]*(.74+light*.30),color[2]*(.91+light*.03)];
      // Shared vertices between the four strips: only the positions rotate with the camera.
      for (let side = 0; side < 2; side++) {
        positions.push(x + (side - 0.5) * width, y + height * t, z);
        plantRoot.push(x,z,height,(side-.5)*width);
        plantShape.push(tufts.length-1,t*t,bend,lean);
        windData.push(x,z,height*.52*t*t,detail>=2?0:height*.075*t*t);
        normals.push(...normal);
        uvs.push((side ? right : left) / 512, 1 - (bottom + (top - bottom) * t) / 512);
        colors.push(red, green, blue, 1);
      }
      if (row < segments) {
        const i = start + row * 2;
        indices.push(i, i+1, i+3, i, i+3, i+2);
      }
    }
  }
  if(!positions.length)return {mesh:null,react:()=>{}};
  if(!detail)contacts.push(...grass.contacts);

  const mesh = new BABYLON.Mesh("grass patches", scene);
  const data = new BABYLON.VertexData();
  Object.assign(data, {positions, normals, uvs, indices, colors});
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();

  // Conservative bounds cover every possible billboard angle and lean without per-frame scans.
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,maxHeight=0,minHeight=rootY;
  for (const t of tufts) {
    const pad=t.width/2+Math.abs(t.bend)+Math.abs(t.lean)+t.height*contact.bend*1.1;
    minX=Math.min(minX,t.x-pad);maxX=Math.max(maxX,t.x+pad);minZ=Math.min(minZ,t.z-pad);maxZ=Math.max(maxZ,t.z+pad);
    maxHeight = Math.max(maxHeight,t.displayY+t.height-groundY);minHeight=Math.min(minHeight,t.displayY-.10);
  }
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(
    new BABYLON.Vector3(minX, minHeight, minZ),
    new BABYLON.Vector3(maxX, groundY + maxHeight, maxZ)));

  const material=resources.get("grass",()=>{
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
    material.diffuseColor = new BABYLON.Color3(...baseColor);
    setGloss(material,.12);
    material.backFaceCulling = false;
    material.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
    material.alphaCutOff = 0.5;
    return material;
  });
  mesh.material = material;
  const react=plantRenderer(mesh,material,tufts,{plantRoot,plantShape},`
    vec2 delta=plantEye-plantRoot.xy;
    float distanceToEye=length(delta);
    vec2 facing=distanceToEye>.0001?delta/distanceToEye:vec2(0.0,1.0);
    vec3 push=plantMotionAt(plantShape.x);
    vec2 tangent=vec2(facing.y,-facing.x);
    positionUpdated.xz=plantRoot.xy+tangent*plantRoot.w+
      (facing*plantShape.z+tangent*plantShape.w+push.xy*plantRoot.z*${contact.bend.toFixed(2)})*plantShape.y;
    positionUpdated.y-=plantRoot.z*${contact.drop.toFixed(2)}*push.z*plantShape.y;
  `,true,system,grassBatchLimit(scene.getEngine()));
  attachWind(mesh,material,wind,windData);
  return {mesh,react};
}

// Bake broad, seamless warm/cool patches over the painted tile once at load,
// retaining one texture sample and no separate terrain overlay or render pass.
export function createGrassGroundTexture(scene, url) {
  const size = 512;
  const texture = new BABYLON.DynamicTexture("grass color variation", size, scene, true,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = texture.getContext();
  ctx.fillStyle = "#80DB72";
  ctx.fillRect(0, 0, size, size);
  texture.update();
  const image = new Image();
  image.onload = () => {
    if (scene.isDisposed) return;
    ctx.drawImage(image, 0, 0, size, size);
    const pixels = ctx.getImageData(0, 0, size, size);
    const fieldSize = 4, random = randomStream(7349);
    const field = Array.from({length: fieldSize * fieldSize}, () => random() * 2 - 1);
    // Interpolate a tiny periodic field; precompute the horizontal interpolation.
    const horizontal = new Float32Array(size * fieldSize);
    for (let row = 0; row < fieldSize; row++) for (let x = 0; x < size; x++) {
      const col = Math.floor(x / size * fieldSize);
      const u = x / size * fieldSize - col, a = u*u*(3-2*u);
      horizontal[row * size + x] = field[row * fieldSize + col] * (1-a)
        + field[row * fieldSize + (col+1) % fieldSize] * a;
    }
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / size * fieldSize);
      const v = y / size * fieldSize - row, b = v*v*(3-2*v);
      for (let x = 0; x < size; x++) {
        const hue = horizontal[row * size + x] * (1-b)
          + horizontal[((row+1) % fieldSize) * size + x] * b;
        const i = (y * size + x) * 4;
        const g=pixels.data[i+1];
        pixels.data[i] *= .83*(1 + hue * .16);
        pixels.data[i+1] *= .97*(1 + hue * .025);
        pixels.data[i+2] = (pixels.data[i+2]*1.27+g*.12)*(1-hue*.18);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    texture.update();
  };
  image.src = url;
  return texture;
}
