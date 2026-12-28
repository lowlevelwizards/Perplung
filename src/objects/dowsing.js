import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {woodFamilies,treeSpecies} from "../environment/wood-geometry.js";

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
// Broad, flat fallen leaves echo the actual canopy and particle silhouettes:
// lobed oak, a heart-shaped hazel and a pointed elder leaflet. Use the same
// tree palettes aged toward muted warm tan, rather than bright orange.
const oakHalf=[[-.52,0],[-.47,-.16],[-.36,-.31],[-.24,-.23],[-.20,-.43],[-.05,-.47],[.07,-.30],[.19,-.46],[.32,-.37],[.34,-.23],[.49,-.25],[.57,-.12],[.60,0]];
const hazelHalf=[[-.38,0],[-.50,-.14],[-.49,-.30],[-.31,-.46],[-.06,-.50],[.20,-.39],[.42,-.18],[.58,0]];
const elderHalf=[[-.51,0],[-.39,-.23],[-.17,-.44],[.08,-.43],[.30,-.31],[.51,-.11],[.58,0]];
const fullOutline=half=>[...half,...half.slice(1,-1).reverse().map(([u,v])=>[u,-v])];
const leafOutlines={oak:fullOutline(oakHalf),hazel:fullOutline(hazelHalf),elder:fullOutline(elderHalf)};
const pigment=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const fadedLeaf=(species,index,fade)=>{
  const rgb=pigment(treeSpecies[species].leafColors[index]),dry=pigment("#B2A083");
  return rgb.map((v,i)=>v+(dry[i]-v)*fade);
};
// x, z, length, width, yaw, pigment index, age tint, curl
const canonicalLeaves=[
  [-.56,-.38,.73,.46,.16,2,.67,.019],
  [.16,-.60,.71,.46,-.81,3,.79,.013],
  [.67,-.11,.72,.38,1.14,2,.46,.018],
  [.24,.52,.71,.45,2.69,3,.60,.021],
  [-.52,.39,.67,.43,-1.31,2,.68,.016],
  [.09,.015,.57,.35,-2.12,3,.59,.010]
];
// Same leaf models, different natural arrangements: singles, pairs,
// loose clusters and occasional fuller clumps. The original six-leaf
// group also occurs among ordinary litter, so caches remain ambiguous.
const rearrange=(i,x,z,s,yaw,wide=1)=>{
  const [, ,l,w,,index,fade,curl]=canonicalLeaves[i];return [x,z,l*s,w*s*wide,yaw,index,fade,curl];
};
const leafArrangements=[
  canonicalLeaves,
  [rearrange(0,0,0,.98,.6)],
  [rearrange(1,0,0,1.08,-.5,.96)],
  [rearrange(2,0,0,.90,1.4)],
  [rearrange(0,-.25,-.12,.91,.4),rearrange(4,.30,.18,.85,-1.1)],
  [rearrange(1,-.25,.16,1.05,-.85),rearrange(2,.27,-.19,.86,1.7)],
  [rearrange(0,-.44,-.29,.91,.8),rearrange(1,.19,-.47,.97,-1.4),rearrange(5,.48,.14,1.18,.4),rearrange(3,-.10,.40,.85,2.2)],
  [rearrange(4,-.54,.07,.88,-1.2),rearrange(2,-.12,-.37,1,.7),rearrange(0,.49,-.08,.96,2.45),rearrange(1,.19,.45,.86,-.45)],
  [rearrange(0,-.55,-.41,.94,.4),rearrange(1,.10,-.51,.86,-.7),rearrange(2,.57,-.18,.93,1.4),rearrange(3,.39,.42,.92,2.2),rearrange(4,-.22,.57,.91,-.9),rearrange(5,-.56,.22,1.04,1.8),rearrange(2,.04,.04,.76,-.30)]
];
export const leafLitterVariantCount=leafArrangements.length;
export function leafLitterVariant(x,z,species="oak"){
  let h=(Math.imul(Math.round(x*1000),0x45d9f3b)^Math.imul(Math.round(z*1000),0x27d4eb2d))>>>0;
  h=(h^(h>>>16))>>>0;const roll=h%100,choice=(h>>>12);
  // Oaks accumulate more durable leaves; hazel and especially elder
  // are more often represented by singles and pairs, with occasional clumps.
  const [single,pair,clump,full]=species==="hazel"?[30,65,82,97]:species==="elder"?[43,76,88,99]:[22,47,76,96];
  return roll<single?1+choice%3:roll<pair?4+choice%2:roll<clump?6+choice%2:roll<full?0:8;
}
export function leafLitterGeometry(variant=0,species="oak",neighbor=null){
  const positions=[],indices=[],colors=[],leaves=leafArrangements[variant]??canonicalLeaves;
  for(const [i,[x,z,length,width,yaw,index,fade,curl]] of leaves.entries()){
    // Most of the clump belongs to its own tree. Reserve full six-leaf
    // arrangements for single-species cache decoys, just like actual caches.
    const kind=variant!==0&&neighbor&&leaves.length>1&&i%3===1?neighbor:species;
    const size=kind==="oak"?1:kind==="hazel"?.87:.74,l=length*size,w=width*size;
    const base=positions.length/3,cs=Math.cos(yaw),sn=Math.sin(yaw),outline=leafOutlines[kind],tone=fadedLeaf(kind,index,fade);
    const height=(u,v)=>.012+curl*(u+.55)+.004*Math.abs(v);
    const add=(u,v,h,color)=>{positions.push(x+u*l*cs-v*w*sn,h,z+u*l*sn+v*w*cs);colors.push(...color,1);};
    // Flat sheet with a light/dark painted side, not a convex pillow.
    add(0,0,height(0,0),tone);
    for(const [u,v] of outline)add(u,v,height(u,v),tone.map(n=>n*(v>0?.96:1.025)));
    for(let i=0;i<outline.length;i++)indices.push(base,base+1+i,base+1+(i+1)%outline.length);
    // A broad little stem and pale painted midrib make the leaf read at
    // game zoom. Both lie on the same shallow card, no inflated surface.
    const k=positions.length/3,stem=tone.map(n=>n*.78);
    for(const [u,v] of [[-.38,-.044],[-.66,-.031],[-.69,.030],[-.38,.044]])add(u,v,height(u,v)+.002,stem);
    indices.push(k,k+2,k+1,k,k+3,k+2);
    const m=positions.length/3,vein=tone.map((n,i)=>Math.min(1,n+(i===2?.035:.075)));
    for(const [u,v] of [[-.39,-.021],[.40,-.009],[.53,0],[.40,.009],[-.39,.021]])add(u,v,height(u,v)+.0025,vein);
    indices.push(m,m+1,m+4,m+1,m+3,m+4,m+1,m+2,m+3);
  }
  return {positions,indices,colors,count:leaves.length};
}
function createLeafLitter(scene,species="oak",sharedMaterial=null){
  const B=BABYLON,{positions,indices,colors}=leafLitterGeometry(0,species);
  const mesh=new B.Mesh("fallen woodland leaves",scene),data=new B.VertexData();
  Object.assign(data,{positions,indices,colors,normals:[]});B.VertexData.ComputeNormals(positions,indices,data.normals);data.applyToMesh(mesh);
  const material=sharedMaterial??setGloss(new B.StandardMaterial("dry leaf litter",scene),.035);material.backFaceCulling=false;material.twoSidedLighting=true;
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
  leafCache.variants={oak:{...leafCache},hazel:createLeafLitter(scene,"hazel",leafCache.material),elder:createLeafLitter(scene,"elder",leafCache.material)};
  return {leafCache,relicCache,relic};
}
