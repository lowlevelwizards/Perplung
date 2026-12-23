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
  const ground = BABYLON.MeshBuilder.CreateGround("study ground", {width: 200, height: 200}, scene);
  ground.position.y = -0.225;
  ground.isPickable = false;
  const grass = new BABYLON.StandardMaterial("study grass", scene);
  grass.diffuseColor = BABYLON.Color3.FromHexString("#82945B");
  grass.specularColor = BABYLON.Color3.Black();
  ground.material = grass;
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
  function setEnvironment(active, groundColor, skyColor) {
    ground.setEnabled(active);
    shadow.setEnabled(active);
    grass.diffuseColor = BABYLON.Color3.FromHexString(groundColor);
    const sky = BABYLON.Color3.FromHexString(skyColor);
    scene.clearColor = active ? new BABYLON.Color4(sky.r, sky.g, sky.b, 1) : studioColor.clone();
    camera.upperBetaLimit = active ? Math.PI / 2 - 0.025 : null;
    if (active) camera.beta = Math.min(camera.beta, camera.upperBetaLimit);
  }
  setEnvironment(false, "#82945B", "#9BBBC4");
  return { engine, scene, camera, setEnvironment };
}
