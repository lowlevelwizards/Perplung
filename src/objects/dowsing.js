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
// a broad raised midrib and two broad color planes. Everything shares one
// low-poly mesh and material; caches and ordinary litter look identical.
export function leafLitterGeometry(){
  const positions=[],indices=[],colors=[];
  // x, z, length, width, angle, curl, warm pigment, shape (lobed/oval)
  const leaves=[
    [-.43,-.18,.76,.51,.42,.066,[.73,.43,.24],0],
    [-.06,-.47,.65,.48,-.9,.052,[.82,.60,.32],1],
    [.46,-.36,.78,.55,1.1,.060,[.63,.38,.22],0],
    [.63,.13,.60,.42,-.6,.043,[.77,.51,.25],1],
    [.06,.05,.81,.56,2.4,.091,[.77,.49,.25],0],
    [-.34,.37,.72,.48,-1.6,.057,[.68,.49,.29],1],
    [.35,.53,.67,.49,1.6,.051,[.83,.57,.29],0],
    [-.10,.64,.56,.42,-.4,.048,[.65,.44,.25],1]
  ];
  for(const [x,z,l,w,yaw,curl,tone,lobed] of leaves){
    const base=positions.length/3,cs=Math.cos(yaw),sn=Math.sin(yaw),
      // Broad, rounded leaf paddles like the woodland foliage. Blunt tips,
      // full cheeks, and an occasional shallow lobe rather than needles.
      outline=[[-.51,-.08],[-.43,-.27],[-.25,-.44],[.02,lobed?-.41:-.52],[.29,-.44],[.47,-.25],[.54,-.06],[.50,.14],[.35,.35],[.09,.50],[-.21,.46],[-.40,.29],[-.51,.11]];
    const add=(u,v,h,color)=>{positions.push(x+u*l*cs-v*w*sn,h,z+u*l*sn+v*w*cs);colors.push(color[0],color[1],color[2],1);};
    // A plump central ridge, soft folded edge and chunky stems. The cards
    // stay low, but readable from normal game zoom and from the side.
    add(0,0,.027+curl,tone.map(n=>n*1.08));
    for(const [u,v] of outline)add(u,v,.012+curl*(.16+Math.abs(u)*.50),tone.map(n=>n*(v>0?.87:1.04)));
    for(let i=0;i<outline.length;i++)indices.push(base,base+1+i,base+1+(i+1)%outline.length);
    const k=positions.length/3;
    for(const [u,v] of [[-.48,-.060],[-.70,-.031],[-.72,.029],[-.48,.060]])add(u,v,.022,tone.map(n=>n*.76));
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
