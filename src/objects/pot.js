import { setGloss } from "../materials.js";
import { createShadedMesh } from "../geometry.js";

// Authored iron pot: continuous profile from flat base through the thick rim to the inner floor.
const outerProfile = [
  [-0.28, 0.35], [-0.22, 0.47], [-0.035, 0.56],
  [0.15, 0.50], [0.17, 0.56], [0.27, 0.55]
];
export const innerProfile = [
  [0.27, 0.43], [0.15, 0.43], [-0.06, 0.465], [-0.20, 0.38]
];
const potProfile = [...outerProfile, ...innerProfile];
import { potSize } from "../game/catalog.js";
export { potSize };
export const potBaseY=outerProfile[0][0];
export const potFloorY = innerProfile[innerProfile.length - 1][0];
export const potSides = 12;

export function createPot(scene) {
  const potPositions = [], potIndices = [], potNormals = [];
  // Profile normals are rotationally symmetric, independent of triangle diagonals.
  const profileEdgeNormal = ([y0, r0], [y1, r1]) => {
    const dy = y1 - y0, dr = r1 - r0;
    const length = Math.hypot(dy, dr);
    return [dy / length, -dr / length];
  };
  for (let ring = 0; ring < potProfile.length; ring++) {
    const [y, radius] = potProfile[ring];
    const before = ring > 0 ? profileEdgeNormal(potProfile[ring - 1], potProfile[ring]) : [0, -1];
    const after = ring < potProfile.length - 1 ? profileEdgeNormal(potProfile[ring], potProfile[ring + 1]) : [0, 1];
    const radial = before[0] + after[0], vertical = before[1] + after[1];
    const length = Math.hypot(radial, vertical);
    for (let j = 0; j < potSides; j++) {
      const angle = j * Math.PI * 2 / potSides;
      potPositions.push(radius * Math.cos(angle), y, radius * Math.sin(angle));
      potNormals.push(radial / length * Math.cos(angle), vertical / length, radial / length * Math.sin(angle));
    }
  }
  function connectPotRings(first, second, count, closed = true) {
    for (let j = 0; j < count - (closed ? 0 : 1); j++) {
      const next = (j + 1) % count;
      potIndices.push(first + j, first + next, second + next,
        first + j, second + next, second + j);
    }
  }
  for (let ring = 0; ring < potProfile.length - 1; ring++) {
    connectPotRings(ring * potSides, (ring + 1) * potSides, potSides);
  }
  const potBase = potPositions.length / 3;
  potPositions.push(0, potProfile[0][0], 0, 0, potProfile[potProfile.length - 1][0], 0);
  potNormals.push(0, -1, 0, 0, 1, 0);
  const potCapStart = potIndices.length;
  const innerFloor = (potProfile.length - 1) * potSides;
  for (let j = 0; j < potSides; j++) {
    const next = (j + 1) % potSides;
    potIndices.push(potBase, next, j, potBase + 1, innerFloor + j, innerFloor + next);
  }

  const potCapEnd = potIndices.length;

  // Short open semicircular handles; both ends are embedded only in the outer wall.
  const handleOutside = [
    [0.45, -0.22], [0.585, -0.205], [0.69, -0.14], [0.735, 0],
    [0.69, 0.14], [0.585, 0.205], [0.45, 0.22]
  ];
  const handleInside = [
    [0.45, -0.115], [0.55, -0.11], [0.62, -0.07], [0.64, 0],
    [0.62, 0.07], [0.55, 0.11], [0.45, 0.115]
  ];
  for (const side of [1, -1]) {
    const first = potPositions.length / 3;
    const count = handleOutside.length;
    for (const [outline, y, outward, vertical] of [
      [handleOutside, 0.05, 1, -1], [handleOutside, 0.155, 1, 1],
      [handleInside, 0.155, -1, 1], [handleInside, 0.05, -1, -1]
    ]) {
      for (let j = 0; j < count; j++) {
        const [x, z] = outline[j];
        potPositions.push(x * side, y, z * side);
        const a = outline[Math.max(0, j - 1)], b = outline[Math.min(count - 1, j + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const length = Math.hypot(dx, dz) * Math.SQRT2;
        potNormals.push(outward * side * dz / length, vertical / Math.SQRT2,
          -outward * side * dx / length);
      }
    }
    for (let ring = 0; ring < 4; ring++) {
      connectPotRings(first + ring * count, first + (ring + 1) % 4 * count, count, false);
    }
    const a = first, b = first + count, c = first + 2 * count, d = first + 3 * count;
    potIndices.push(a, b, c, a, c, d);
    const e = count - 1;
    potIndices.push(a + e, c + e, b + e, a + e, d + e, c + e);
  }
  const { mesh: pot, shade: shadePot } = createShadedMesh(
    scene, "cooking pot", potPositions, potIndices, potNormals, [potCapStart, potCapEnd]
  );

  // Subtle scorching on the two flat bottom surfaces only.
  const potFaces = pot.getIndices();
  const potColors = new Float32Array(pot.getTotalVertices() * 4).fill(1);
  for (let i = potCapStart; i < potCapEnd; i++) {
    potColors.set([0.79, 0.77, 0.75, 1], potFaces[i] * 4);
  }
  pot.setVerticesData(BABYLON.VertexBuffer.ColorKind, potColors);

  const potMaterial = new BABYLON.StandardMaterial("iron", scene);
  potMaterial.diffuseColor = BABYLON.Color3.FromHexString("#64676B");
  setGloss(potMaterial);
  pot.material = potMaterial;

  let cookingTemplate=null;
  function createCookingVariant() {
    // Every campsite uses the same two authored receiver geometries.
    // Only transforms/visibility differ; the single carried pot can move
    // between camps without rebuilding its cavity buffers.
    if(cookingTemplate){
      const mesh=cookingTemplate.mesh.clone("pot over fire",null,true),interior=cookingTemplate.interior.clone("cooking cavity",mesh,true);
      mesh.setEnabled(false);return {...cookingTemplate,mesh,interior};
    }
    // Build separate receivers directly from the authored face ranges.
    // Do not edit the index buffers of cloned meshes: they can share geometry.
    const cookingPot = new BABYLON.Mesh("pot over fire", scene);
    const cookingInterior = new BABYLON.Mesh("cooking cavity", scene);
    cookingInterior.parent = cookingPot;
    const outsideFaces = [], insideFaces = [];
    for (let i = 0; i < potFaces.length; i += 3) {
      const inside = (i >= outerProfile.length * potSides * 6 && i < potCapStart) ||
        (i >= potCapStart && i < potCapEnd && (i - potCapStart) % 6 === 3);
      (inside ? insideFaces : outsideFaces).push(potFaces[i], potFaces[i + 1], potFaces[i + 2]);
    }
    const cookingPositions = pot.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const cookingNormals = pot.getVerticesData(BABYLON.VertexBuffer.NormalKind);
    function buildCookingSurface(mesh, faces) {
      const data = new BABYLON.VertexData();
      data.positions = faces.flatMap(i => Array.from(cookingPositions.slice(i * 3, i * 3 + 3)));
      data.normals = faces.flatMap(i => Array.from(cookingNormals.slice(i * 3, i * 3 + 3)));
      data.colors = faces.flatMap(i => Array.from(potColors.slice(i * 4, i * 4 + 4)));
      data.indices = faces.map((_, i) => i);
      data.applyToMesh(mesh);
    }
    buildCookingSurface(cookingPot, outsideFaces);
    buildCookingSurface(cookingInterior, insideFaces);
    cookingPot.material = potMaterial;
    const cavityMaterial = new BABYLON.StandardMaterial("iron cavity", scene);
    cavityMaterial.diffuseColor = potMaterial.diffuseColor.clone();
    cavityMaterial.specularColor = BABYLON.Color3.Black();
    cookingInterior.material = cavityMaterial;
    cookingPot.setEnabled(false);

    function shade(mode) {
      shadePot(mode);
      const normals = pot.getVerticesData(BABYLON.VertexBuffer.NormalKind);
      for (const [mesh, faces] of [[cookingPot, outsideFaces], [cookingInterior, insideFaces]]) {
        mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind,
          faces.flatMap(i => Array.from(normals.slice(i * 3, i * 3 + 3))));
      }
    }
    return cookingTemplate={ mesh: cookingPot, interior: cookingInterior, cavityMaterial, shade };
  }

  return { mesh: pot, material: potMaterial, shade: shadePot, createCookingVariant };
}
