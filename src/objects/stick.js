import {generatedRGBA} from "../environment/procedural-textures.js";
import { setGloss } from "../materials.js";
import { createShadedMesh } from "../geometry.js";

// All presentations share a chunky reference size; ground variation is small.
import { stickSize } from "../game/catalog.js";
export { stickSize };
export function createStick(scene) {
  // Authored stick: seven irregular trunk sections and a single fork.
  const sections = [
    [-0.78, -0.06,  0.02, 0.160, 0.145],
    [-0.57, -0.025, 0.00, 0.155, 0.145],
    [-0.33,  0.00, -0.02, 0.145, 0.135],
    [-0.09, -0.025, 0.02, 0.135, 0.124],
    [ 0.19,  0.025, 0.04, 0.121, 0.113],
    [ 0.48,  0.09,  0.00, 0.102, 0.096],
    [ 0.76,  0.15, -0.04, 0.080, 0.075]
  ];
  const profile = [
    [1, 0.03], [0.46, 0.86], [-0.50, 0.79],
    [-1, -0.08], [-0.48, -0.88], [0.45, -0.82]
  ];
  const positions = sections.flatMap(([x, y, z, ry, rz]) =>
    profile.flatMap(([py, pz]) => [x, y + py * ry, z + pz * rz])
  );

  // The fork shares the trunk's opening rather than intersecting a second mesh.
  positions.push(
    -0.48, 0.28, -0.086, -0.53, 0.31, 0.000, -0.48, 0.28, 0.088,
    -0.35, 0.22,  0.080, -0.31, 0.20, 0.000, -0.35, 0.22, -0.078,
    -0.39, 0.43, -0.068, -0.43, 0.45, 0.010, -0.39, 0.43, 0.086,
    -0.28, 0.38,  0.076, -0.25, 0.365, 0.010, -0.28, 0.38, -0.063
  );

  const indices = [];
  const cornerUVs = [];
  // Unwrap each side around its ring; grain runs along the trunk or fork.
  const grainU = j => (0.5 + 16 * j / 6) / 32;
  // Babylon's default left-handed winding.
  const quad = (a, b, c, d, j, v0, v1) => {
    const u0 = grainU(j), u1 = grainU(j + 1);
    indices.push(a, c, b, a, d, c);
    cornerUVs.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
  };
  const cap = (ring, reverse = false) => {
    for (let j = 1; j < ring.length - 1; j++) {
      const [a, b, c] = [ring[0], ring[j], ring[j + 1]];
      indices.push(a, reverse ? b : c, reverse ? c : b);
      // Exposed ends sample the plain white part of the texture.
      cornerUVs.push(0.875, 0.5, 0.875, 0.5, 0.875, 0.5);
    }
  };

  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < 6; j++) {
      if (i === 1 && (j === 5 || j === 0)) continue;
      const next = (j + 1) % 6;
      quad(i * 6 + j, i * 6 + next, (i + 1) * 6 + next, (i + 1) * 6 + j,
        j, i / (sections.length - 1), (i + 1) / (sections.length - 1));
    }
  }
  const forkBase = [11, 6, 7, 13, 12, 17];
  for (let j = 0; j < 6; j++) {
    const next = (j + 1) % 6;
    quad(forkBase[j], forkBase[next], 42 + next, 42 + j, j, 0, 0.5);
    quad(42 + j, 42 + next, 48 + next, 48 + j, j, 0.5, 1);
  }
  const capStart = indices.length;
  cap([0, 1, 2, 3, 4, 5], true);
  cap([36, 37, 38, 39, 40, 41]);
  cap([48, 49, 50, 51, 52, 53]);

  const { mesh: stick, shade: shadeStick } = createShadedMesh(scene, "stick", positions, indices);

  const faceIndices = stick.getIndices();
  const uvs = new Float32Array(stick.getTotalVertices() * 2);
  for (let i = 0; i < faceIndices.length; i++) {
    uvs[faceIndices[i] * 2] = cornerUVs[i * 2];
    uvs[faceIndices[i] * 2 + 1] = cornerUVs[i * 2 + 1];
  }
  stick.setVerticesData(BABYLON.VertexBuffer.UVKind, uvs);

  // One authored grayscale grain strip, with a white region for plain ends.
  const shades = [255, 255, 229, 229, 255, 245, 255, 255, 218, 218, 255, 255, 239, 255, 232, 255];
  const pixels = new Uint8Array(32 * 4 * 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 32; x++) {
      const gray = x < 16 ? shades[x] : 255;
      pixels.set([gray, gray, gray, 255], (y * 32 + x) * 4);
    }
  }
  const grain = generatedRGBA(
    pixels, 32, 4, scene, true, false, BABYLON.Texture.NEAREST_SAMPLINGMODE
  );
  grain.name = "wood grain";
  grain.wrapU = grain.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  const material = new BABYLON.StandardMaterial("wood", scene);
  material.diffuseColor = BABYLON.Color3.White();
  material.diffuseTexture = grain;
  setGloss(material);
  stick.material = material;

  // Each palette pairs bark with exposed wood.
  const palettes = {
    neutral: ["#A6A6A6", "#A6A6A6"],
    ochre: ["#93613A", "#D4A66D"],
    redwood: ["#C17B4A", "#E8B17D"],
    weathered: ["#77695A", "#B8A38A"]
  };
  const colors = new Float32Array(stick.getTotalVertices() * 4);

  function applyPalette(name) {
    const [bark, end] = palettes[name].map(hex => BABYLON.Color3.FromHexString(hex));
    for (let i = 0; i < faceIndices.length; i++) {
      const color = i < capStart ? bark : end;
      colors.set([color.r, color.g, color.b, 1], faceIndices[i] * 4);
    }
    stick.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors);
  }
  applyPalette("redwood");
  shadeStick("smooth");
  const gatheredMesh=stick.clone("gathered stick source",null,true);
  gatheredMesh.makeGeometryUnique();
  const gatheredColors=new Float32Array(stick.getTotalVertices()*4);
  for(let i=0;i<faceIndices.length;i++)gatheredColors.set(i<capStart?[1,1,1,1]:[1.23,1.18,1.09,1],faceIndices[i]*4);
  gatheredMesh.setVerticesData(BABYLON.VertexBuffer.ColorKind,gatheredColors);gatheredMesh.setEnabled(false);
  return { mesh: stick,gatheredMesh,material,shade: shadeStick,applyPalette };
}
