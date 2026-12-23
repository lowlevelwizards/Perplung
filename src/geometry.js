// Preserve shared-vertex normals before splitting faces for UVs and flat shading.
export function shadingVariants(mesh, sourceIndices, sourceNormals, hardFaceRange = null) {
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
