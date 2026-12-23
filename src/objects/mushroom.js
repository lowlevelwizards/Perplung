import { shadingVariants } from "../geometry.js";

export function createMushroom(scene) {
  // Authored mushroom: a stocky stem supporting a broad, offset cap.
  const mushroomOutline = [
    [1, 0], [0.85, 0.59], [0.31, 0.94], [-0.34, 0.98], [-0.83, 0.57],
    [-0.98, -0.04], [-0.79, -0.62], [-0.29, -0.96], [0.35, -0.91], [0.81, -0.56]
  ];
  const mushroomRings = [
    [-0.43, 0.17, -0.025, 0.00],
    [-0.34, 0.205, -0.025, 0.00],
    [-0.065, 0.16, -0.01, 0.015],
    [0.005, 0.43, 0.025, 0.015],
    [0.085, 0.50, 0.035, 0.015],
    [0.275, 0.40, 0.045, 0.01],
    [0.39, 0.19, 0.055, 0.005]
  ];
  const mushroomPositions = mushroomRings.flatMap(([y, radius, dx, dz]) =>
    mushroomOutline.flatMap(([x, z]) => [x * radius + dx, y, z * radius + dz])
  );
  const mushroomSides = mushroomOutline.length;
  const bottom = mushroomPositions.length / 3;
  mushroomPositions.push(-0.025, -0.43, 0, 0.06, 0.425, 0.005);
  const top = bottom + 1;
  const mushroomIndices = [], mushroomFaceColors = [];
  const [stemColor, undersideColor, capColor] =
    ["#DCC4A0", "#BA9574", "#B56A39"].map(hex => BABYLON.Color3.FromHexString(hex));
  const ringColors = [stemColor, stemColor, undersideColor, capColor, capColor, capColor];
  function mushroomTriangle(a, b, c, color) {
    mushroomIndices.push(a, b, c);
    mushroomFaceColors.push(color);
  }
  for (let ring = 0; ring < mushroomRings.length - 1; ring++) {
    for (let j = 0; j < mushroomSides; j++) {
      const a = ring * mushroomSides + j;
      const b = ring * mushroomSides + (j + 1) % mushroomSides;
      const c = b + mushroomSides, d = a + mushroomSides;
      mushroomTriangle(a, b, c, ringColors[ring]);
      mushroomTriangle(a, c, d, ringColors[ring]);
    }
  }
  const lastRing = (mushroomRings.length - 1) * mushroomSides;
  for (let j = 0; j < mushroomSides; j++) {
    const next = (j + 1) % mushroomSides;
    mushroomTriangle(bottom, next, j, stemColor);
    mushroomTriangle(top, lastRing + j, lastRing + next, capColor);
  }

  const mushroom = new BABYLON.Mesh("mushroom", scene);
  const mushroomData = new BABYLON.VertexData();
  mushroomData.positions = mushroomPositions;
  mushroomData.indices = mushroomIndices;
  mushroomData.normals = [];
  BABYLON.VertexData.ComputeNormals(mushroomPositions, mushroomIndices, mushroomData.normals);
  mushroomData.applyToMesh(mushroom);
  const shadeMushroom = shadingVariants(mushroom, mushroomIndices, mushroomData.normals);

  const mushroomFaces = mushroom.getIndices();
  const mushroomColors = new Float32Array(mushroom.getTotalVertices() * 4);
  for (let i = 0; i < mushroomFaces.length; i++) {
    const color = mushroomFaceColors[Math.floor(i / 3)];
    mushroomColors.set([color.r, color.g, color.b, 1], mushroomFaces[i] * 4);
  }
  mushroom.setVerticesData(BABYLON.VertexBuffer.ColorKind, mushroomColors);

  const mushroomMaterial = new BABYLON.StandardMaterial("mushroom", scene);
  mushroomMaterial.diffuseColor = BABYLON.Color3.White();
  mushroomMaterial.specularColor = BABYLON.Color3.Black();
  mushroom.material = mushroomMaterial;
  return { mesh: mushroom, material: mushroomMaterial, shade: shadeMushroom };
}
