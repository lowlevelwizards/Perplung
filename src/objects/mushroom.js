import { setGloss } from "../materials.js";
import { createShadedMesh } from "../geometry.js";

// Keep the number of shared ground batches bounded. A stable item ID selects
// one of these authored cap profiles; pooling/holding/cooking never rerolls it.
const capProfiles = [
  { height: 1.05, color: "#D98B7D" },
  { height: .82, color: "#E29A72" },
  { height: 1.24, color: "#CF8490" },
  { height: .98, color: "#C58B96" },
  { height: 1.12, color: "#E8D6B6" },
  { height: .88, color: "#DAC9B8" }
];
const profileIndex = id => {
  const key=String(id??"");
  const cave=key.startsWith("cave:mushroom:")||key.startsWith("hollow:mushroom:");
  if(cave)return 4+(Number(key.split("~")[0].split(":").at(-1))%2||0);
  let n=Number(key.split("-").at(-1));
  if(key.includes(":")){n=0;for(const c of key)n=(Math.imul(n,31)+c.charCodeAt(0))>>>0;}
  return Number.isInteger(n)&&n>=0 ? n%4 : 0;
};

function createVariant(scene, {height, color}, material, index) {
  // Authored mushroom: a stocky stem supporting a broad, offset cap.
  const mushroomOutline = [
    [1, 0], [0.85, 0.59], [0.31, 0.94], [-0.34, 0.98], [-0.83, 0.57],
    [-0.98, -0.04], [-0.79, -0.62], [-0.29, -0.96], [0.35, -0.91], [0.81, -0.56]
  ];
  const mushroomRings = [
    [-0.54, 0.17, -0.025, 0.00],
    [-0.43, 0.205, -0.025, 0.00],
    [-0.065, 0.16, -0.01, 0.015],
    [0.005, 0.43, 0.025, 0.015],
    [0.085 * height, 0.50, 0.035, 0.015],
    [0.275 * height, 0.40, 0.045, 0.01],
    [0.39 * height, 0.19, 0.055, 0.005]
  ];
  const mushroomPositions = mushroomRings.flatMap(([y, radius, dx, dz]) =>
    mushroomOutline.flatMap(([x, z]) => [x * radius + dx, y, z * radius + dz])
  );
  const mushroomSides = mushroomOutline.length;
  const bottom = mushroomPositions.length / 3;
  mushroomPositions.push(-0.025, -0.54, 0, 0.06, 0.425 * height, 0.005);
  const top = bottom + 1;
  const mushroomIndices = [], mushroomFaceColors = [];
  const [stemColor, undersideColor, capColor] =
    ["#F0D8BC", "#D9A991", color].map(hex => BABYLON.Color3.FromHexString(hex));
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

  const { mesh: mushroom, shade: shadeMushroom } = createShadedMesh(scene, index===0?"mushroom":"mushroom profile "+index, mushroomPositions, mushroomIndices);

  const mushroomFaces = mushroom.getIndices();
  const mushroomColors = new Float32Array(mushroom.getTotalVertices() * 4);
  for (let i = 0; i < mushroomFaces.length; i++) {
    const color = mushroomFaceColors[Math.floor(i / 3)];
    mushroomColors.set([color.r, color.g, color.b, 1], mushroomFaces[i] * 4);
  }
  mushroom.setVerticesData(BABYLON.VertexBuffer.ColorKind, mushroomColors);

  mushroom.material = material;
  return {mesh:mushroom,shade:shadeMushroom};
}

export function createMushroom(scene) {
  const material=new BABYLON.StandardMaterial("mushroom",scene);
  material.diffuseColor=BABYLON.Color3.White();
  setGloss(material);
  const variants=capProfiles.map((profile,i)=>createVariant(scene,profile,material,i));
  for(const variant of variants){variant.shade("smooth");variant.mesh.setEnabled(false);}
  return {...variants[0],material,variants,profileIndex,
    colorFor:id=>capProfiles[profileIndex(id)].color,meshFor:id=>variants[profileIndex(id)].mesh};
}
