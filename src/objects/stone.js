import { setGloss } from "../materials.js";
import { createShadedMesh } from "../geometry.js";

import { stonePalette } from "../game/catalog.js";
export { stonePalette };
const stoneOutline = [
    [-0.46, -0.06], [-0.32, -0.29], [0.07, -0.34],
    [0.40, -0.18], [0.44, 0.10], [0.15, 0.31], [-0.29, 0.25]
  ];
const stoneRings = [
    [-0.23, 0.73, -0.015, 0.015],
    [-0.025, 1, 0, 0],
    [0.23, 0.68, 0.055, -0.035]
  ];

// One loft for loose stones and authored, differently shaped boulder families.
export function stoneGeometry(outline=stoneOutline,rings=stoneRings){
  const positions=rings.flatMap(([y,scale,dx,dz,tx=0,tz=0])=>
    outline.flatMap(([x,z])=>[x*scale+dx,y+x*tx+z*tz,z*scale+dz]));
  const indices=[],sides=outline.length;
  for(let ring=0;ring<rings.length-1;ring++)for(let j=0;j<sides;j++){
    const a=ring*sides+j,b=ring*sides+(j+1)%sides,c=b+sides,d=a+sides;
    indices.push(a,b,c,a,c,d);
  }
  const top=(rings.length-1)*sides;
  for(let j=1;j<sides-1;j++)indices.push(0,j+1,j,top,top+j,top+j+1);
  return {positions,indices,sides,rings};
}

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
