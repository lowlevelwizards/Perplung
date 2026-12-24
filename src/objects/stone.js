import { stoneGeometry } from "../environment/rock-geometry.js";
import { setGloss } from "../materials.js";
import { createShadedMesh } from "../geometry.js";

import { stonePalette } from "../game/catalog.js";
export { stonePalette };
export function createStone(scene) {
  const {positions,indices}=stoneGeometry();
  const {mesh:stone,shade:shadeStone}=createShadedMesh(scene,"stone",positions,indices);

  const stoneMaterial = new BABYLON.StandardMaterial("stone", scene);
  stoneMaterial.diffuseColor = BABYLON.Color3.FromHexString("#999999");
  setGloss(stoneMaterial);
  stone.material = stoneMaterial;

  // Shared mineral palette; every variant keeps the same authored geometry and finish.
  const materials = new Map([["gray", stoneMaterial]]);
  function materialFor(color) {
    if (!materials.has(color)) {
      const variant = stoneMaterial.clone("stone " + color);
      variant.diffuseColor = BABYLON.Color3.FromHexString(stonePalette[color]);
      materials.set(color, variant);
    }
    return materials.get(color);
  }
  return { mesh: stone, shade: shadeStone, materialFor };
}
