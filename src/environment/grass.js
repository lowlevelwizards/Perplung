// Atlas pixel bounds include a small transparent margin; the lower edge anchors each tuft.
const cells = [
  [29, 41, 222, 222], [283, 35, 475, 222],
  [32, 286, 219, 476], [281, 305, 483, 476]
];
const segments = 4;

export function randomStream(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function createGrassPatches(scene, groundY, contacts, clearingRadius) {
  const rootY = groundY - 0.028; // Bury the transparent atlas margin and silhouette roots.
  const positions = [], normals = [], uvs = [], indices = [], colors = [], tufts = [];
  const random = randomStream(1739);
  const variety = randomStream(9137);

  function tuft(x, z, height, cell) {
    const [left, top, right, bottom] = cell;
    // Independent width and height, both centered on the requested 18% increase.
    const width = height * (right - left) / (bottom - top) * (1.18 + (variety() - 0.5) * 0.24);
    height *= 1.18 + (variety() - 0.5) * 0.24;
    const bend = height * (variety() - 0.5) * 0.28;
    const lean = width * (variety() - 0.5) * 0.20;
    if (Math.hypot(x,z) < clearingRadius + width / 2 + Math.abs(bend) + Math.abs(lean)) return;

    const hue = variety() * 2 - 1;
    const brightness = 1 + (variety() - 0.5) * 0.14 + hue * 0.055;
    const color = [brightness * (1 + hue * 0.14), brightness, brightness * (1 - hue * 0.18), 1];
    const start = positions.length / 3;
    tufts.push({x, z, width, start, height, bend, lean});
    contacts.push([x, z, width * 0.69, width * 0.55, 0.24]);
    for (let row = 0; row <= segments; row++) {
      const t = row / segments;
      // Cool, occluded roots fade into warmer tips using the existing vertex colors.
      const light = t*t*(3-2*t);
      const red = color[0] * (0.62 + light * 0.44);
      const green = color[1] * (0.74 + light * 0.30);
      const blue = color[2] * (0.91 + light * 0.03);
      // Shared vertices between the four strips: only the positions rotate with the camera.
      for (let side = 0; side < 2; side++) {
        positions.push(x + (side - 0.5) * width, rootY + height * t, z);
        normals.push(0, 1, 0);
        uvs.push((side ? right : left) / 512, 1 - (bottom + (top - bottom) * t) / 512);
        colors.push(red, green, blue, 1);
      }
      if (row < segments) {
        const i = start + row * 2;
        indices.push(i, i+1, i+3, i, i+3, i+2);
      }
    }
  }

  // Sparse, repeatable clusters around the study; keep the existing distribution.
  for (let ring = 0; ring < 3; ring++) {
    const patches = 6 + ring * 2;
    for (let p = 0; p < patches; p++) {
      const angle = (p + random() * 0.75) / patches * Math.PI * 2;
      const radius = clearingRadius + 0.7 + ring * 2.4 + random() * 0.85;
      const cx = Math.cos(angle) * radius, cz = Math.sin(angle) * radius;
      const count = 3 + Math.floor(random() * 3);
      for (let i = 0; i < count; i++) {
        const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 0.65;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const height = 0.30 + random() * 0.20;
        if (Math.hypot(x,z) < clearingRadius + height * 0.6) continue;
        random(); // Preserve the seeded layout after removing crossed-plane rotation.
        tuft(x, z, height, cells[Math.floor(random() * cells.length)]);
      }
    }
  }

  const mesh = new BABYLON.Mesh("grass patches", scene);
  const vertices = new Float32Array(positions);
  const data = new BABYLON.VertexData();
  Object.assign(data, {positions: vertices, normals, uvs, indices, colors});
  data.applyToMesh(mesh);
  mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, vertices, true);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();

  // Conservative bounds cover every possible billboard angle and lean without per-frame scans.
  let extent = 0, maxHeight = 0;
  for (const t of tufts) {
    extent = Math.max(extent, Math.abs(t.x) + t.width/2 + Math.abs(t.bend) + Math.abs(t.lean),
      Math.abs(t.z) + t.width/2 + Math.abs(t.bend) + Math.abs(t.lean));
    maxHeight = Math.max(maxHeight, t.height);
  }
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(
    new BABYLON.Vector3(-extent, rootY, -extent),
    new BABYLON.Vector3(extent, groundY + maxHeight, extent)));

  let lastX = Infinity, lastZ = Infinity;
  const observer = scene.onBeforeCameraRenderObservable.add(camera => {
    if (!mesh.isEnabled()) return;
    const {x: cx, z: cz} = camera.globalPosition;
    if (cx === lastX && cz === lastZ) return;
    lastX = cx; lastZ = cz;
    for (const t of tufts) {
      const dx = cx - t.x, dz = cz - t.z;
      const length = Math.hypot(dx, dz);
      const fx = length > 0.0001 ? dx / length : 0, fz = length > 0.0001 ? dz / length : 1;
      for (let row = 0; row <= segments; row++) {
        const h = row / segments, curve = h * h;
        const x = t.x + fx * t.bend * curve + fz * t.lean * curve;
        const z = t.z + fz * t.bend * curve - fx * t.lean * curve;
        const i = (t.start + row * 2) * 3;
        vertices[i] = x - fz * t.width / 2;
        vertices[i+2] = z + fx * t.width / 2;
        vertices[i+3] = x + fz * t.width / 2;
        vertices[i+5] = z - fx * t.width / 2;
      }
    }
    mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, vertices, false);
  });
  mesh.onDisposeObservable.add(() => scene.onBeforeCameraRenderObservable.remove(observer));

  const url = new URL("../../assets/textures/grass-tufts.png", import.meta.url);
  const fresh = new URL(import.meta.url).searchParams.get("_fresh");
  if (fresh) url.searchParams.set("_fresh", fresh);
  const atlas = new BABYLON.Texture(url.href, scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  atlas.hasAlpha = true;
  atlas.wrapU = atlas.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  const material = new BABYLON.StandardMaterial("grass tufts", scene);
  // The atlas supplies only coverage; its transparent RGB must not tint the edges.
  material.opacityTexture = atlas;
  material.opacityTexture.getAlphaFromRGB = false;
  material.diffuseColor = BABYLON.Color3.FromHexString("#69AD42");
  material.specularColor = BABYLON.Color3.Black();
  material.backFaceCulling = false;
  material.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
  material.alphaCutOff = 0.5;
  mesh.material = material;
  return mesh;
}

// Bake broad, seamless warm/cool patches over the painted tile once at load,
// retaining one texture sample and no separate terrain overlay or render pass.
export function createGrassGroundTexture(scene, url) {
  const size = 512;
  const texture = new BABYLON.DynamicTexture("grass color variation", size, scene, true,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = texture.getContext();
  ctx.fillStyle = "#AAED71";
  ctx.fillRect(0, 0, size, size);
  texture.update();
  const image = new Image();
  image.onload = () => {
    if (scene.isDisposed) return;
    ctx.drawImage(image, 0, 0, size, size);
    const pixels = ctx.getImageData(0, 0, size, size);
    const fieldSize = 4, random = randomStream(7349);
    const field = Array.from({length: fieldSize * fieldSize}, () => random() * 2 - 1);
    // Interpolate a tiny periodic field; precompute the horizontal interpolation.
    const horizontal = new Float32Array(size * fieldSize);
    for (let row = 0; row < fieldSize; row++) for (let x = 0; x < size; x++) {
      const col = Math.floor(x / size * fieldSize);
      const u = x / size * fieldSize - col, a = u*u*(3-2*u);
      horizontal[row * size + x] = field[row * fieldSize + col] * (1-a)
        + field[row * fieldSize + (col+1) % fieldSize] * a;
    }
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / size * fieldSize);
      const v = y / size * fieldSize - row, b = v*v*(3-2*v);
      for (let x = 0; x < size; x++) {
        const hue = horizontal[row * size + x] * (1-b)
          + horizontal[((row+1) % fieldSize) * size + x] * b;
        const i = (y * size + x) * 4;
        pixels.data[i] *= 1 + hue * 0.19;
        pixels.data[i+1] *= 1 + hue * 0.025;
        pixels.data[i+2] *= 1 - hue * 0.26;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    texture.update();
  };
  image.src = url;
  return texture;
}
