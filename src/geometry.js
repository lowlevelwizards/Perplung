// Preserve shared-vertex normals before splitting faces for UVs and flat shading.
function shadingVariants(mesh, sourceIndices, sourceNormals, hardFaceRange = null) {
  const originalIndices = sourceIndices.slice();
  const originalNormals = sourceNormals.slice();
  mesh.convertToFlatShadedMesh();
  const kind = BABYLON.VertexBuffer.NormalKind;
  const flat = Float32Array.from(mesh.getVerticesData(kind));
  const smooth = new Float32Array(flat.length);
  const faceIndices = mesh.getIndices();
  for (let i = 0; i < faceIndices.length; i++) {
    const from = originalIndices[i] * 3, to = faceIndices[i] * 3;
    if (hardFaceRange && i >= hardFaceRange[0] && i < hardFaceRange[1]) {
      smooth.set(flat.subarray(to, to + 3), to);
    } else {
      smooth[to] = originalNormals[from];
      smooth[to + 1] = originalNormals[from + 1];
      smooth[to + 2] = originalNormals[from + 2];
    }
  }
  return mode => mesh.setVerticesData(kind, mode === "smooth" ? smooth : flat);
}

// Build authored geometry once; callers can supply custom normals where needed.
export function createShadedMesh(scene, name, positions, indices, normals = null, hardFaceRange = null) {
  const mesh = new BABYLON.Mesh(name, scene);
  const data = new BABYLON.VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals ?? [];
  if (normals === null) BABYLON.VertexData.ComputeNormals(positions, indices, data.normals);
  data.applyToMesh(mesh);
  return { mesh, shade: shadingVariants(mesh, indices, data.normals, hardFaceRange) };
}


// One grounding measurement for authored compositions and instanced world props.
// Transform the actual vertices: rotated AABBs can make irregular shapes float.
export function transformedYRange(positions, matrix, vertex) {
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < positions.length; j += 3) {
    BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(
      positions[j], positions[j+1], positions[j+2], matrix, vertex);
    min = Math.min(min, vertex.y);
    max = Math.max(max, vertex.y);
  }
  return [min, max];
}
