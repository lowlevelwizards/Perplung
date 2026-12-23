import { innerProfile, potFloorY, potSides } from "../objects/pot.js";

const inner = innerProfile.slice().reverse();
const emptyY = potFloorY + 0.002;
const fullY = innerProfile[0][0] - 0.045;

export function createWater(scene) {
  const water = new BABYLON.Mesh("water surface", scene);
  const waterData = new BABYLON.VertexData();
  waterData.positions = [0, 0, 0];
  waterData.normals = [0, 1, 0];
  waterData.indices = [];
  for (let j = 0; j < potSides; j++) {
    const angle = j * Math.PI * 2 / potSides;
    waterData.positions.push(Math.cos(angle), 0, Math.sin(angle));
    waterData.normals.push(0, 1, 0);
    waterData.indices.push(0, j + 1, (j + 1) % potSides + 1);
  }
  waterData.applyToMesh(water, true);
  const normals = waterData.normals.slice();
  const waterMaterial = new BABYLON.StandardMaterial("water", scene);
  waterMaterial.diffuseColor = BABYLON.Color3.FromHexString("#75949F");
  waterMaterial.specularColor = new BABYLON.Color3(0.55, 0.55, 0.55);
  waterMaterial.specularPower = 48;
  waterMaterial.alpha = 0.83;
  water.material = waterMaterial;
  water.setEnabled(false);
  let waterLevel = 0, waterTime = 0;
  function update({ dt, target: waterTarget, visible, parent }) {
    waterTime += dt;
    waterLevel += (waterTarget - waterLevel) * (1 - Math.exp(-dt * 8));
    if (Math.abs(waterTarget - waterLevel) < 0.001) waterLevel = waterTarget;
    const active = visible && waterLevel > 0.001;
    if (active !== water.isEnabled()) water.setEnabled(active);
    if (!active) return;
    if (water.parent !== parent) water.parent = parent;
    const y = emptyY + waterLevel * (fullY - emptyY);
    let radius = inner[0][1];
    for (let j = 1; j < inner.length; j++) {
      const [lo, r0] = inner[j - 1], [hi, r1] = inner[j];
      if (y <= hi) { radius = r0 + (r1 - r0) * Math.max(0, (y - lo) / (hi - lo)); break; }
    }
    water.position.y = y;
    water.scaling.set(radius - 0.001, 1, radius - 0.001);
    // Subtle moving sheen, without moving the boundary or simulating fluid.
    normals[0] = 0.035 * Math.sin(waterTime * 1.5);
    normals[2] = 0.035 * Math.cos(waterTime * 1.2);
    water.updateVerticesData(BABYLON.VertexBuffer.NormalKind, normals);
  }
  return { mesh: water, update };
}
