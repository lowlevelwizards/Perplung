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
  return { engine, scene, camera };
}
