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

  // Intentionally mix tall, squat, broad and narrow stones instead of repeating a perfect ring.
  // Position, rotation (all axes), non-uniform scale and shared mineral color.
  const ringStones = [
    [0.75, 0.01, [0.10, 1.44, -0.12], [0.73, 0.54, 0.65], "slate"],
    [0.53, 0.54, [-0.18, 0.90, 0.10], [0.58, 0.65, 0.67], "dustyTan"],
    [0.01, 0.76, [0.06, 0.04, 0.13], [0.77, 0.45, 0.64], "chalk"],
    [-0.54, 0.53, [0.16, -0.91, -0.11], [0.60, 0.67, 0.54], "olive"],
    [-0.76, -0.01, [-0.08, -1.42, 0.16], [0.72, 0.50, 0.56], "rose"],
    [-0.53, -0.54, [0.14, 0.74, -0.08], [0.63, 0.58, 0.72], "slate"],
    [0.00, -0.75, [-0.13, -0.14, 0.05], [0.68, 0.42, 0.64], "dustyTan"],
    [0.54, -0.53, [0.11, -0.79, -0.17], [0.68, 0.72, 0.58], "chalk"]
  ];
  const groundContacts = [[0, 0, 1.4, 1.4, 0.28]];
  const vertex = new BABYLON.Vector3();
  ringStones.forEach(([x, z, rotation, scale, color], i) => {
    const part = placeCampfirePart(stone.mesh, "ring stone " + i,
      [x, 0, z], rotation, scale);
    part.material = stone.materialFor(color);
    // Seat the lowest real vertex, not the rotated bounding-box corner.
    const matrix = part.computeWorldMatrix(true);
    const positions = part.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    let minY = Infinity;
    for (let j = 0; j < positions.length; j += 3) {
      BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(positions[j], positions[j+1], positions[j+2], matrix, vertex);
      minY = Math.min(minY, vertex.y);
    }
    part.position.y += campfire.position.y - 0.010 - minY;
    const [sx,,sz] = scale;
    groundContacts.push([x, z, 0.50 * sx + 0.09, 0.40 * sz + 0.09, 0.31, rotation[1]]);
  });

  // A squat irregular mound reuses the stone silhouette, but not its material.
  const ash = placeCampfirePart(stone.mesh, "ash mound",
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
