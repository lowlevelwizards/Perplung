import { shadingVariants } from "../geometry.js";

export function createStone(scene) {
  // Authored stone: three offset rings form broad planar sides.
  const stoneOutline = [
    [-0.46, -0.06], [-0.32, -0.29], [0.07, -0.34],
    [0.40, -0.18], [0.44, 0.10], [0.15, 0.31], [-0.29, 0.25]
  ];
  const stoneRings = [
    [-0.23, 0.73, -0.015, 0.015],
    [-0.025, 1, 0, 0],
    [0.23, 0.68, 0.055, -0.035]
  ];
  const stonePositions = stoneRings.flatMap(([y, scale, dx, dz]) =>
    stoneOutline.flatMap(([x, z]) => [x * scale + dx, y, z * scale + dz])
  );
  const stoneIndices = [];
  const sides = stoneOutline.length;
  for (let ring = 0; ring < stoneRings.length - 1; ring++) {
    for (let j = 0; j < sides; j++) {
      const a = ring * sides + j;
      const b = ring * sides + (j + 1) % sides;
      const c = b + sides, d = a + sides;
      stoneIndices.push(a, b, c, a, c, d);
    }
  }
  for (let j = 1; j < sides - 1; j++) {
    stoneIndices.push(0, j + 1, j, 2 * sides, 2 * sides + j, 2 * sides + j + 1);
  }
  const stone = new BABYLON.Mesh("stone", scene);
  const stoneData = new BABYLON.VertexData();
  stoneData.positions = stonePositions;
  stoneData.indices = stoneIndices;
  stoneData.normals = [];
  BABYLON.VertexData.ComputeNormals(stonePositions, stoneIndices, stoneData.normals);
  stoneData.applyToMesh(stone);
  const shadeStone = shadingVariants(stone, stoneIndices, stoneData.normals);

  const stoneMaterial = new BABYLON.StandardMaterial("stone", scene);
  stoneMaterial.diffuseColor = BABYLON.Color3.FromHexString("#999999");
  stoneMaterial.specularColor = BABYLON.Color3.Black();
  stone.material = stoneMaterial;
  return { mesh: stone, shade: shadeStone };
}
