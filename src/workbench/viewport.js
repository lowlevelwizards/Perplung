import { createGrassPatches, createGrassGroundTexture } from "../environment/grass.js";

export function createViewport(canvas) {
  const engine = new BABYLON.Engine(canvas, true);
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.2, 0.2, 0.2, 1);

  const camera = new BABYLON.ArcRotateCamera(
    "inspection", -Math.PI / 3, Math.PI / 3, 5,
    BABYLON.Vector3.Zero(), scene
  );
  camera.lowerRadiusLimit = 1.5;
  camera.upperRadiusLimit = 12;
  camera.panningSensibility = 0;
  camera.useNaturalPinchZoom = true;
  camera.attachControl(canvas, true);

  const fill = new BABYLON.HemisphericLight("fill", BABYLON.Vector3.Up(), scene);
  fill.intensity = 0.65;
  const key = new BABYLON.DirectionalLight(
    "key", new BABYLON.Vector3(-1, -2, -1), scene
  );
  key.intensity = 0.7;
  // A minimal outdoor backdrop for the existing campfire composition.
  const studioColor = scene.clearColor.clone();
  function terrainTexture(name, repeat) {
    const url = new URL("../../assets/textures/" + name + ".webp", import.meta.url);
    const fresh = new URL(import.meta.url).searchParams.get("_fresh");
    if (fresh) url.searchParams.set("_fresh", fresh);
    const texture = name === "grass"
      ? createGrassGroundTexture(scene, url.href)
      : new BABYLON.Texture(url.href, scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    texture.uScale = texture.vScale = repeat;
    texture.anisotropicFilteringLevel = 4;
    return texture;
  }
  // Default controls leave the painted colors intact; other values tint relative to them.
  function terrainTint(value, baseline) {
    const color = BABYLON.Color3.FromHexString(value);
    const base = BABYLON.Color3.FromHexString(baseline);
    return new BABYLON.Color3(color.r / base.r, color.g / base.g, color.b / base.b);
  }
  const ground = BABYLON.MeshBuilder.CreateGround("study ground", {width: 200, height: 200}, scene);
  ground.position.y = -0.225;
  ground.isPickable = false;
  const grass = new BABYLON.StandardMaterial("study grass", scene);
  grass.specularColor = BABYLON.Color3.Black();
  const tile = terrainTexture("grass", 12.5);
  grass.diffuseTexture = tile;
  ground.material = grass;
  const grassPatches = createGrassPatches(scene, ground.position.y);
  const tuftColor = grassPatches.material.diffuseColor.clone();
  // One painted clearing overlay, with a soft irregular alpha boundary.
  const clearing = BABYLON.MeshBuilder.CreateGround("bare earth clearing", {width: 4.4, height: 4.4}, scene);
  clearing.position.y = ground.position.y + 0.001;
  clearing.isPickable = false;
  const dirt = new BABYLON.StandardMaterial("study dirt", scene);
  dirt.specularColor = BABYLON.Color3.Black();
  const dirtSize = 256;
  const dirtTile = terrainTexture("dirt", 0.25);
  const mask = new Uint8Array(dirtSize*dirtSize*4);
  for(let y=0;y<dirtSize;y++) for(let x=0;x<dirtSize;x++) {
    const nx=(x+0.5-dirtSize/2)/(dirtSize/2), ny=(y+0.5-dirtSize/2)/(dirtSize/2);
    const angle=Math.atan2(ny,nx);
    const edge=0.84+0.045*Math.sin(angle*3+0.7)+0.025*Math.cos(angle*7);
    const t=Math.max(0,Math.min(1,(edge-Math.hypot(nx,ny))/0.17));
    const i=(y*dirtSize+x)*4;
    mask.set([255,255,255,Math.round(255*t*t*(3-2*t))],i);
  }
  const dirtMask = BABYLON.RawTexture.CreateRGBATexture(mask,dirtSize,dirtSize,scene,true,false,BABYLON.Texture.BILINEAR_SAMPLINGMODE);
  dirtMask.hasAlpha=true;
  dirtMask.wrapU=dirtMask.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  dirt.diffuseTexture=dirtTile;
  dirt.opacityTexture=dirtMask;
  dirt.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
  clearing.material=dirt;
  clearing.alphaIndex=0;
  const shadow = BABYLON.MeshBuilder.CreateGround("campfire contact shadow", {width: 2.8, height: 2.8}, scene);
  shadow.position.y = ground.position.y + 0.002;
  shadow.isPickable = false;
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5 - size / 2) / (size / 2), (y + 0.5 - size / 2) / (size / 2));
    pixels[(y * size + x) * 4 + 3] = Math.round(90 * Math.pow(Math.max(0, 1 - r * r), 2));
  }
  const texture = BABYLON.RawTexture.CreateRGBATexture(pixels, size, size, scene, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const shade = new BABYLON.StandardMaterial("contact shade", scene);
  shade.disableLighting = true;
  shade.diffuseColor = BABYLON.Color3.Black();
  shade.opacityTexture = texture;
  shade.opacityTexture.getAlphaFromRGB = false;
  shade.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
  shadow.material = shade;
  shadow.alphaIndex = 1;
  function setEnvironment(active, groundColor, skyColor, dirtColor = "#D4BA8E") {
    clearing.setEnabled(active);
    dirt.diffuseColor = terrainTint(dirtColor, "#D4BA8E");
    ground.setEnabled(active);
    grassPatches.setEnabled(active);
    shadow.setEnabled(active);
    grass.diffuseColor = terrainTint(groundColor, "#AAED71");
    grassPatches.material.diffuseColor = tuftColor.multiply(grass.diffuseColor);
    const sky = BABYLON.Color3.FromHexString(skyColor);
    scene.clearColor = active ? new BABYLON.Color4(sky.r, sky.g, sky.b, 1) : studioColor.clone();
    camera.upperBetaLimit = active ? Math.PI / 2 - 0.025 : null;
    if (active) camera.beta = Math.min(camera.beta, camera.upperBetaLimit);
  }
  setEnvironment(false, "#AAED71", "#7FD4E9");
  return { engine, scene, camera, setEnvironment };
}
