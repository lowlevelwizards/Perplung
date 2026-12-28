import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {woodFamilies} from "../environment/wood-geometry.js";

export const forkGrips=Object.freeze([[-.37,.31,.01],[-.37,-.29,-.015]]);
export const forkCarryGrip=forkGrips[1];
// Full-bodied asymmetrical Y. Six sides per ring, soft planes and blunt
// cut ends; the three short tubes overlap only within the chunky junction.
export function createForkedStick(scene){
  const B=BABYLON,positions=[],indices=[],capFaces=new Set(),n=6;
  function tube(rows,capStart=true){
    const base=positions.length/3;
    for(let i=0;i<rows.length;i++){
      const [x,y,z,r]=rows[i],a=rows[Math.max(0,i-1)],b=rows[Math.min(rows.length-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;
      for(let j=0;j<n;j++){
        const t=j*2*Math.PI/n;positions.push(x-dy/l*Math.cos(t)*r,y+dx/l*Math.cos(t)*r,z+Math.sin(t)*r*.87);
      }
    }
    const start=indices.length;
    for(let i=0;i<rows.length-1;i++)for(let j=0;j<n;j++){
      const a=base+i*n+j,b=base+i*n+(j+1)%n,c=a+n,d=b+n;indices.push(a,b,d,a,d,c);
    }
    for(const end of [0,rows.length-1]){
      if(end===0&&!capStart)continue;
      const k=base+end*n;for(let j=1;j<n-1;j++){const f=indices.length;indices.push(k,k+(end===0?j+1:j),k+(end===0?j:j+1));capFaces.add(f);capFaces.add(f+1);capFaces.add(f+2);}
    }
  }
  tube([[-.13,.015,.015,.13],[.035,.012,0,.134],[.23,.025,-.025,.117],[.44,-.025,-.02,.091],[.58,-.045,-.012,.063],[.61,-.045,-.012,.041]]);
  tube([[.01,.012,0,.13],[-.16,.14,.005,.115],[-.29,.255,.015,.096],[-.43,.355,.018,.078],[-.47,.368,.016,.048]],false);
  tube([[.015,-.008,0,.13],[-.17,-.125,-.018,.116],[-.30,-.25,-.024,.095],[-.44,-.326,-.012,.075],[-.47,-.333,-.012,.048]],false);
  const {mesh,shade}=createShadedMesh(scene,"forked stick",positions,indices);
  const vs=mesh.getVerticesData(B.VertexBuffer.PositionKind),colors=new Float32Array(vs.length/3*4),faces=mesh.getIndices();
  for(let i=0;i<faces.length;i++){const k=faces[i],x=vs[k*3],y=vs[k*3+1],z=vs[k*3+2],grain=.90+.10*Math.sin((y+z)*21+x*2);colors.set(capFaces.has(i)?[1.24,1.17,1.08,1]:[grain,grain*.97,grain*.91,1],k*4);}
  mesh.setVerticesData(B.VertexBuffer.ColorKind,colors);shade("smooth");
  const material=setGloss(new B.StandardMaterial("fork wood",scene));material.diffuseColor=B.Color3.White();mesh.material=material;
  const gatheredMesh=mesh.clone("forked stick source",null,true);gatheredMesh.setEnabled(false);
  mesh.material=material.clone("forked stick preview");mesh.material.diffuseColor=B.Color3.FromHexString(woodFamilies.hazel.bark);mesh.setEnabled(false);
  return {mesh,gatheredMesh,material,shade};
}

// Low silhouettes: overlapping dry leaves, or a small loose capstone
// covering a find. One merged colored mesh per family, no extra textures.
function coloredParts(scene,name,specs){
  const B=BABYLON,parts=[];
  for(const [x,y,z,sx,sy,sz,yaw,hex] of specs){
    const mesh=B.MeshBuilder.CreateSphere(name+" part",{segments:4,diameter:1},scene);
    mesh.position.set(x,y,z);mesh.scaling.set(sx,sy,sz);mesh.rotation.y=yaw;
    const c=B.Color3.FromHexString(hex),colors=new Float32Array(mesh.getTotalVertices()*4);
    for(let i=0;i<colors.length;i+=4)colors.set([c.r,c.g,c.b,1],i);
    mesh.setVerticesData(B.VertexBuffer.ColorKind,colors);parts.push(mesh);
  }
  const mesh=B.Mesh.MergeMeshes(parts,true,true);mesh.name=name;
  const material=setGloss(new B.StandardMaterial(name,scene),.025);mesh.material=material;mesh.setEnabled(false);
  return {mesh,material,shade(){}};
}
export function createDiscoveryAssets(scene){
  const leafCache=coloredParts(scene,"leaf litter",[
    [0,.04,0,1,.20,.78,.2,"#96764E"],
    [-.25,.12,.09,.60,.14,.32,-.6,"#BC985C"],[.21,.12,-.10,.56,.11,.31,.8,"#A87A46"],
    [.04,.15,.20,.45,.10,.27,-.9,"#B58C58"],[-.05,.17,-.20,.52,.11,.28,.4,"#C1A16A"],
    [.28,.09,.23,.37,.075,.23,-.3,"#8D8352"]
  ]),relicCache=coloredParts(scene,"loose ruin stones",[
    [0,.075,0,1.0,.27,.78,.24,"#96918A"],[-.23,.18,-.08,.52,.14,.44,.9,"#ABA69D"],[.24,.08,.14,.48,.16,.38,-.3,"#8D9188"]
  ]);
  // Ancient keepsake: a thick turquoise stone token with an inset gold
  // diamond. It is a tangible collectible, not an invented upgrade tree.
  const relic=coloredParts(scene,"carved relic",[
    [0,.07,0,.88,.25,.78,.18,"#486C71"],[0,.18,0,.72,.17,.64,.18,"#72A8A0"],
    [0,.265,0,.33,.064,.33,Math.PI/4,"#D9BA79"],[0,.305,0,.13,.05,.13,Math.PI/4,"#5B827F"]
  ]);
  return {leafCache,relicCache,relic};
}
