import { randomStream } from "./grass.js";
import { stonePalette } from "../objects/stone.js";

// Static, seeded landscape props. Each family uses one geometry and one instanced draw.
export function createOutdoorScatter(scene, assets, groundY, clearingRadius, grassContacts, clearingLift) {
  const random = randomStream(6823);
  const range = (min, max) => min + random() * (max - min);
  const turn = () => range(0, Math.PI * 2);
  const occupied = grassContacts.map(([x,z,rx,rz]) => [x,z,Math.max(rx,rz) * 0.7]);
  occupied.push([0,0,1.55]); // Keep the firepit itself free.
  const contacts = [];
  const placements = { pebble: [], stick: [], stone: [], mushroom: [] };
  const minerals = Object.values(stonePalette).map(hex => BABYLON.Color3.FromHexString(hex));
  const mineral = () => minerals[Math.floor(random() * minerals.length)];
  // Pale dust-colored pebbles retain their underlying mineral hues.
  const dust = BABYLON.Color3.FromHexString("#E6CCA5");
  const pebbleColor = () => BABYLON.Color3.Lerp(mineral(), dust, 0.65);
  const embedFraction = { pebble: 0, stick: 0.20, stone: 0.34, mushroom: 0.10 };

  // Random area samples with a bounded rejection pass; no props are generated each frame.
  function anchor(min, max, radius) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = turn(), distance = Math.sqrt(range(min*min, max*max));
      const x = Math.cos(angle)*distance, z = Math.sin(angle)*distance;
      if (occupied.some(([px,pz,r]) => Math.hypot(x-px,z-pz) < r+radius)) continue;
      occupied.push([x,z,radius]);
      return [x,z];
    }
    return null;
  }
  function place(kind, x, z, scale, rotation, color, footprint) {
    placements[kind].push({x,z,scale,rotation,color});
    contacts.push([x,z,...footprint,rotation[1]]);
  }

  // Sparse groups of tiny, slightly raised stones on both bare dirt and grass.
  for (let patch = 0; patch < 18; patch++) {
    const inside = patch < 7;
    const center = anchor(inside ? 1.75 : clearingRadius + 0.15,
      inside ? clearingRadius - 0.65 : 11.5, 0.32);
    if (!center) continue;
    const [x,z] = center, count = 3 + Math.floor(random()*4), phase = turn();
    for (let i = 0; i < count; i++) {
      const angle = phase + i/count*Math.PI*2 + range(-0.20,0.20);
      const radius = range(0.07,0.24);
      const width = range(0.055,0.145), depth = width*range(0.60,1.05);
      place("pebble", x+Math.cos(angle)*radius, z+Math.sin(angle)*radius,
        [width,range(0.035,0.085),depth], [range(-0.13,0.13),turn(),range(-0.13,0.13)],
        pebbleColor(), [width*0.8,depth*0.85,0.12]);
    }
  }

  for (let i = 0; i < 17; i++) {
    const inside = i < 3, length = range(0.27,0.49), yaw = turn();
    const p = anchor(inside ? 1.8 : clearingRadius + 0.2, inside ? clearingRadius-0.45 : 12, length*0.9);
    if (!p) continue;
    place("stick", ...p, [length,range(0.30,0.48),range(0.32,0.47)],
      [Math.PI/2 + range(-0.16,0.16),yaw,range(-0.05,0.05)], null, [length*0.95,0.19,0.18]);
  }

  for (let i = 0; i < 17; i++) {
    const inside = i < 3, size = range(0.26,0.53), width = size*range(0.8,1.25), depth = size*range(0.75,1.2);
    const p = anchor(inside ? 1.8 : clearingRadius+0.2, inside ? clearingRadius-0.45 : 12, size*0.75);
    if (!p) continue;
    place("stone", ...p, [width,size*range(0.55,1.25),depth],
      [range(-0.16,0.16),turn(),range(-0.16,0.16)], mineral(), [width*0.62,depth*0.56,0.24]);
  }

  for (let i = 0; i < 13; i++) {
    const center = anchor(clearingRadius+0.55, i<7 ? 7.5 : 12, 0.40);
    if (!center) continue;
    const count = random()<0.54 ? 2 : 1, direction = turn();
    const [x,z] = center;
    for (let member=0; member<count; member++) {
      const offset = count===1 ? 0 : (member-0.5)*0.36;
      const size = member===0 ? range(0.28,0.43) : range(0.19,0.31);
      place("mushroom", x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,
        [size,size*range(0.87,1.15),size], [range(-0.07,0.07),turn(),range(-0.07,0.07)],
        null, [size*0.29,size*0.29,0.20]);
    }
  }

  const mineralMaterial = new BABYLON.StandardMaterial("scattered minerals", scene);
  mineralMaterial.diffuseColor = BABYLON.Color3.White();
  mineralMaterial.specularColor = BABYLON.Color3.Black();

  function pebbleMesh() {
    const positions = [], indices = [];
    for (let ring=0; ring<2; ring++) for (let k=0; k<6; k++) {
      const a = k / 6 * Math.PI*2, radius = ring===0 ? 0.5 : 0.40;
      positions.push(Math.cos(a)*radius,ring===0 ? 0 : 0.32,Math.sin(a)*radius);
    }
    for (let k=0; k<6; k++) {
      const next=(k+1)%6;
      indices.push(k,next,6+next,k,6+next,6+k);
    }
    for (let k=1;k<5;k++) indices.push(6,6+k,6+k+1);
    const normals = [];
    BABYLON.VertexData.ComputeNormals(positions,indices,normals);
    const mesh = new BABYLON.Mesh("scattered pebbles",scene);
    const data = new BABYLON.VertexData();
    Object.assign(data,{positions,indices,normals});
    data.applyToMesh(mesh);
    mesh.convertToFlatShadedMesh();
    mesh.material = mineralMaterial;
    return mesh;
  }

  const scale = new BABYLON.Vector3(), position = new BABYLON.Vector3(), vertex = new BABYLON.Vector3();
  const quaternion = new BABYLON.Quaternion(), matrix = new BABYLON.Matrix();
  function batch(mesh, kind, colored=false) {
    const items = placements[kind];
    const matrices = new Float32Array(items.length*16);
    const colors = colored ? new Float32Array(items.length*4) : null;
    const vertices = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    items.forEach((item,i) => {
      scale.set(...item.scale);
      BABYLON.Quaternion.RotationYawPitchRollToRef(item.rotation[1],item.rotation[0],item.rotation[2],quaternion);
      position.set(item.x,0,item.z);
      BABYLON.Matrix.ComposeToRef(scale,quaternion,position,matrix);
      let minY = Infinity, maxY = -Infinity;
      for (let j=0;j<vertices.length;j+=3) {
        BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(vertices[j],vertices[j+1],vertices[j+2],matrix,vertex);
        minY=Math.min(minY,vertex.y);
        maxY=Math.max(maxY,vertex.y);
      }
      // Embed a measured fraction of the rotated silhouette, not just its lowest point.
      const insideDirt = Math.hypot(item.x,item.z) < clearingRadius * 0.90;
      position.y = groundY + (insideDirt ? clearingLift : 0) - minY - 0.002 - (maxY-minY)*embedFraction[kind];
      BABYLON.Matrix.ComposeToRef(scale,quaternion,position,matrix);
      matrix.copyToArray(matrices,i*16);
      if (colors) colors.set([item.color.r,item.color.g,item.color.b,1],i*4);
    });
    mesh.thinInstanceSetBuffer("matrix",matrices,16,true);
    if (colors) mesh.thinInstanceSetBuffer("color",colors,4,true);
    mesh.isPickable=false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
  function clone(asset, name) {
    asset.shade("smooth");
    const mesh = asset.mesh.clone(name,null,true);
    // The batch's instance attributes must never modify the studio model's geometry.
    mesh.makeGeometryUnique();
    return mesh;
  }

  const sticks=clone(assets.stick,"scattered sticks");
  const stones=clone(assets.stone,"scattered stones");
  const mushrooms=clone(assets.mushroom,"scattered mushrooms");
  stones.material=mineralMaterial;
  return {contacts, meshes:[
    batch(pebbleMesh(), "pebble",true),
    batch(sticks, "stick"),
    batch(stones, "stone",true),
    batch(mushrooms, "mushroom")
  ]};
}
