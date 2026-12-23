import { potFloorY } from "../objects/pot.js";

export function createCampfire(scene, stick, stone, material, pot) {
  // First composition: shared meshes, individually authored placements.
  const campfire = new BABYLON.TransformNode("campfire", scene);
  campfire.position.y = -0.22;
  function placeCampfirePart(source, name, position, rotation, scale) {
    const part = source.clone(name, campfire, true);
    part.position.set(...position);
    part.rotation.set(...rotation);
    part.scaling.set(...scale);
    return part;
  }

  // Stones face around the ring rather than repeating in the same orientation.
  const ringStones = [
    [0.75, 0.01, 1.53, 0.66, 0.56, 0.62],
    [0.53, 0.54, 0.81, 0.67, 0.61, 0.60],
    [0.01, 0.76, 0.04, 0.65, 0.52, 0.65],
    [-0.54, 0.53, -0.86, 0.68, 0.63, 0.62],
    [-0.76, -0.01, -1.51, 0.65, 0.59, 0.61],
    [-0.53, -0.54, 0.80, 0.68, 0.54, 0.64],
    [0.00, -0.75, -0.05, 0.65, 0.57, 0.60],
    [0.54, -0.53, -0.75, 0.67, 0.60, 0.65]
  ];
  const groundContacts = [[0, 0, 1.4, 1.4, 0.28]];
  ringStones.forEach(([x, z, yaw, sx, sy, sz], i) => {
    placeCampfirePart(stone, "ring stone " + i,
      [x, 0.23 * sy, z], [0, yaw, 0], [sx, sy, sz]);
    groundContacts.push([x, z, 0.50 * sx + 0.09, 0.40 * sz + 0.09, 0.31, yaw]);
  });

  // A squat irregular mound reuses the stone silhouette, but not its material.
  const ash = placeCampfirePart(stone, "ash mound",
    [0, 0.039, 0], [0, 0.10, 0], [1.30, 0.17, 1.72]);
  const ashMaterial = new BABYLON.StandardMaterial("ash", scene);
  ashMaterial.diffuseColor = BABYLON.Color3.FromHexString("#57534F");
  ashMaterial.specularColor = BABYLON.Color3.Black();
  ash.material = ashMaterial;

  const stack = [
    [[-0.035, 0.215, -0.145], [0.85, 0.13, 0.025], [0.67, 0.67, 0.67]],
    [[0.035, 0.215, 0.145], [-0.80, -0.10, -0.03], [0.65, 0.65, 0.65]],
    [[-0.13, 0.40, 0.025], [0.65, 1.40, -0.07], [0.64, 0.64, 0.64]],
    [[0.13, 0.405, -0.02], [-0.48, 1.72, 0.08], [0.62, 0.62, 0.62]]
  ];
  const firewood = stack.map(([position, rotation, scale], i) =>
    placeCampfirePart(stick, "firewood " + i, position, rotation, scale));
  const cooking = pot.createCookingVariant();
  const cookingPot = cooking.mesh;
  cookingPot.parent = campfire;
  cookingPot.position.y = 0.76;
  cookingPot.scaling.setAll(1.12);

  // Cooking-only wood clipping plane, just below the interior floor.
  const cookingWoodMaterial = material.clone("cooking wood");
  const floorY = campfire.position.y + cookingPot.position.y + potFloorY * cookingPot.scaling.y;
  cookingWoodMaterial.clipPlane = new BABYLON.Plane(0, 1, 0, -(floorY - 0.015));

  function setCookingWood(potOn) {
    firewood.forEach(part => { part.material = potOn ? cookingWoodMaterial : material; });
  }
  return { root: campfire, cooking, groundContacts, setCookingWood };
}
