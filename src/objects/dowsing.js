import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {woodFamilies} from "../environment/wood-geometry.js";

// A more compact natural twig, with grip coordinates authored in the
// same scaled local space as its actual branches.
const lengthScale=.80,radiusScale=.70;
export const forkGrips=Object.freeze([[-.37,.31,.01],[-.37,-.29,-.015]].map(p=>p.map(n=>n*lengthScale)));
export const forkCarryGrip=forkGrips[1];

// One closed, outward-wound fork. The junction is a shared saddle:
// each prong uses half the trunk ring and the same crotch vertex.
// Nothing intersects inside the Y, so smoothing cannot expose hidden faces.
export function forkGeometry(){
  const positions=[],indices=[],ends=[];
  const vertex=(x,y,z)=>{const i=positions.length/3;positions.push(x,y,z);return i;};
  function ring(row,prev,next,n){
    const [x,y,z,r]=row,dx=next[0]-prev[0],dy=next[1]-prev[1],l=Math.hypot(dx,dy)||1;
    return Array.from({length:n},(_,j)=>{
      const t=j*2*Math.PI/n,w=Math.cos(t)*r*radiusScale;
      return vertex(x*lengthScale-dy/l*w,y*lengthScale+dx/l*w,z*lengthScale+Math.sin(t)*r*radiusScale*.87);
    });
  }
  function join(a,b){
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      // Babylon uses left-handed outward winding.
      indices.push(a[j],b[k],a[k],a[j],b[j],b[k]);
    }
  }
  function limb(base,rows,n){
    let previous=base;
    for(let i=1;i<rows.length;i++){
      const next=ring(rows[i],rows[i-1],rows[Math.min(i+1,rows.length-1)],n);
      join(previous,next);previous=next;
    }
    ends.push(previous);
  }
  const trunk=[[.045,.002,.002,.124],[.23,.025,-.025,.111],[.44,-.025,-.02,.085],[.58,-.045,-.012,.060],[.61,-.045,-.012,.043]];
  // Axis +X at the junction keeps the shared arcs aligned to the branches.
  const base=ring(trunk[0],[0,0,0],[1,0,0],8),crotch=vertex(-.145*lengthScale,0,0);
  limb(base,trunk,8);
  limb([crotch,base[2],base[1],base[0],base[7],base[6]],
    [[.015,.012,0,.117],[-.16,.14,.005,.106],[-.29,.255,.015,.089],[-.43,.355,.018,.074],[-.47,.368,.016,.047]],6);
  limb([base[4],base[3],base[2],crotch,base[6],base[5]],
    [[.015,-.008,0,.117],[-.17,-.125,-.018,.109],[-.30,-.25,-.024,.089],[-.44,-.326,-.012,.072],[-.47,-.333,-.012,.046]],6);
  const capStart=indices.length;
  for(const end of ends)for(let j=1;j<end.length-1;j++)indices.push(end[0],end[j+1],end[j]);
  return {positions,indices,capStart};
}
export function createForkedStick(scene){
  const B=BABYLON,{positions,indices,capStart}=forkGeometry();
  const {mesh,shade}=createShadedMesh(scene,"forked stick",positions,indices,null,[capStart,indices.length]);
  const vs=mesh.getVerticesData(B.VertexBuffer.PositionKind),colors=new Float32Array(vs.length/3*4),faces=mesh.getIndices();
  for(let i=0;i<faces.length;i++){const k=faces[i],x=vs[k*3],y=vs[k*3+1],z=vs[k*3+2],grain=.90+.10*Math.sin((y+z)*21+x*2);colors.set(i>=capStart?[1.24,1.17,1.08,1]:[grain,grain*.97,grain*.91,1],k*4);}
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
// Scattered fallen leaves, not a mound. Each leaf has a short silhouette,
// a tiny raised midrib and two broad color planes. Everything shares one
// low-poly mesh and material; caches and ordinary litter look identical.
export function leafLitterGeometry(){
  const positions=[],indices=[],colors=[];
  // x, z, length, width, angle, curl, warm pigment, shape (lobed/oval)
  const leaves=[
    [-.37,-.14,.37,.20,.42,.024,[.66,.40,.22],0],
    [-.10,-.31,.33,.19,-.9,.018,[.77,.55,.29],1],
    [.26,-.28,.39,.22,1.1,.023,[.59,.37,.21],0],
    [.44,.08,.29,.16,-.6,.012,[.70,.49,.27],1],
    [.09,.06,.38,.21,2.4,.034,[.73,.48,.25],0],
    [-.22,.15,.34,.18,-1.6,.020,[.62,.45,.27],1],
    [-.50,.23,.23,.13,.7,.012,[.55,.39,.25],0],
    [.34,.35,.31,.18,1.6,.018,[.79,.56,.33],0],
    [-.04,.40,.30,.17,-.4,.022,[.62,.43,.26],1],
    [.02,-.02,.24,.13,.4,.042,[.57,.50,.28],1],
    [-.27,-.38,.22,.12,2.3,.014,[.68,.46,.26],1]
  ];
  for(const [x,z,l,w,yaw,curl,tone,lobed] of leaves){
    const base=positions.length/3,cs=Math.cos(yaw),sn=Math.sin(yaw),
      outline=[[-.51,0],[-.31,-.31],[-.09,-.48],[.18,lobed?-.30:-.48],[.38,-.26],[.51,0],[.32,.30],[.08,.48],[-.18,.45],[-.36,.25]];
    const add=(u,v,h,color)=>{positions.push(x+u*l*cs-v*w*sn,h,z+u*l*sn+v*w*cs);colors.push(color[0],color[1],color[2],1);};
    // A slightly curled perimeter and a raised spine make the leaves
    // readable from low angles without looking like little stones.
    add(0,0,.018+curl,tone.map(n=>n*1.08));
    for(const [u,v] of outline)add(u,v,.006+curl*(.12+Math.abs(u)*.55),tone.map(n=>n*(v>0?.88:1.03)));
    for(let i=0;i<outline.length;i++)indices.push(base,base+1+i,base+1+(i+1)%outline.length);
    // Tiny tapered stem, integrated into the same vertex-color mesh.
    const k=positions.length/3;
    for(const [u,v] of [[-.51,-.036],[-.67,-.02],[-.70,.018],[-.51,.036]])add(u,v,.013,tone.map(n=>n*.83));
    indices.push(k,k+2,k+1,k,k+3,k+2);
  }
  return {positions,indices,colors};
}
function createLeafLitter(scene){
  const B=BABYLON,{positions,indices,colors}=leafLitterGeometry();
  const mesh=new B.Mesh("fallen woodland leaves",scene),data=new B.VertexData();
  Object.assign(data,{positions,indices,colors,normals:[]});B.VertexData.ComputeNormals(positions,indices,data.normals);data.applyToMesh(mesh);
  const material=setGloss(new B.StandardMaterial("dry leaf litter",scene),.035);material.backFaceCulling=false;material.twoSidedLighting=true;
  mesh.material=material;mesh.setEnabled(false);return {mesh,material,shade(){}};
}
export function createDiscoveryAssets(scene){
  const leafCache=createLeafLitter(scene),relicCache=coloredParts(scene,"loose ruin stones",[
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
