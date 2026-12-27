import { setGloss } from "../materials.js";
import { characterHeight, headDepthScale, createCharacterRig, joints } from "./rig.js";

import { createLimbProfiles } from "./limbs.js";

const skin = "#EFB09F";
const tunic = "#64B6AE", belt = "#BD624A", trousers = "#BCCAC2", boot = "#BB604A";
const one = name => [[name,1]];
const mix = (a,b,t=.5) => [[a,1-t],[b,t]];

// The lower tunic is weighted to four small cloth panels driven by the
// thighs. It fades to the fixed waist instead of rotating the whole skirt.
const tunicDrape=weight=>p=>{
  const hip=joints.hipL[1][0],t=Math.max(0,Math.min(1,(p[0]+hip)/(2*hip))),left=t*t*(3-2*t);
  const pull=weight*Math.min(1,Math.abs(p[2])/.07),panel=p[2]<0?"tunicFront":"tunicBack";
  return [["pelvis",1-pull],[panel+"L",pull*left],[panel+"R",pull*(1-left)]];
};

// Lofts share a skinning builder. Each ring carries bone weights, and each mesh
// is a replaceable body/garment piece on the very same bind pose.
function loftBuilder(scene, rig, root) {
  const B = BABYLON;
  const positions=[],indices=[],uvs=[],colors=[],weights=[],boneIndices=[],seams=[];
  const boneIndex = name => rig.bones[name].getIndex();
  const palette = new Map();
  let maxInfluences=2;
  function addVertex(p,u,v,hex,influences) {
    positions.push(...p); uvs.push(u,v);
    if (!palette.has(hex)) palette.set(hex,B.Color3.FromHexString(hex));
    const c=palette.get(hex); colors.push(c.r,c.g,c.b,1);
    maxInfluences=Math.max(maxInfluences,influences.length);
    for(let i=0;i<4;i++){
      boneIndices.push(i<influences.length ? boneIndex(influences[i][0]) : 0);
      weights.push(i<influences.length ? influences[i][1] : 0);
    }
  }
  // Ring: center, two half extents, bone weights, surface color.
  // The two radial axes are oriented so ascending rings have outward normals.
  function loft(rings,uAxis,vAxis,sides=10,roundness=1) {
    const start=positions.length/3, stride=sides+1;
    for(let i=0;i<rings.length;i++){
      const [center,ru,rv,influences,hex]=rings[i];
      for(let j=0;j<=sides;j++){
        const a=2*Math.PI*j/sides+Math.PI/2;
        const cu=Math.sign(Math.cos(a))*Math.abs(Math.cos(a))**roundness;
        const sv=Math.sign(Math.sin(a))*Math.abs(Math.sin(a))**roundness;
        const p=center.map((n,k)=>n+uAxis[k]*ru*cu+vAxis[k]*rv*sv);
        addVertex(p,j/sides,i/(rings.length-1),hex,typeof influences==="function"?influences(p):influences);
      }
      seams.push([start+i*stride,start+i*stride+sides]);
      if(i===0) continue;
      for(let j=0;j<sides;j++){
        const a=start+(i-1)*stride+j,b=a+1,c=b+stride,d=a+stride;
        indices.push(a,b,c,a,c,d);
      }
    }
    // Close the two ends without adding a separate mesh.
    const last=start+(rings.length-1)*stride;
    for(let j=1;j<sides-1;j++) indices.push(start,start+j+1,start+j,last,last+j,last+j+1);
  }
  function mesh(name,material) {
    const normals=[];
    B.VertexData.ComputeNormals(positions,indices,normals);
    for(const [a,b] of seams){
      const x=normals[a*3]+normals[b*3],y=normals[a*3+1]+normals[b*3+1],z=normals[a*3+2]+normals[b*3+2];
      const n=Math.hypot(x,y,z)||1;
      for(const i of [a,b]) { normals[i*3]=x/n;normals[i*3+1]=y/n;normals[i*3+2]=z/n; }
    }
    const model=new B.Mesh(name,scene),data=new B.VertexData();
    Object.assign(data,{positions,indices,normals,uvs,matricesIndices:boneIndices,matricesWeights:weights});
    data.colors=colors;
    data.applyToMesh(model);
    model.parent=root;
    model.skeleton=rig.skeleton;
    model.numBoneInfluencers=maxInfluences;
    model.material=material;
    return model;
  }
  function ear(sign) {
    const outline=[];
    for(let i=0;i<=6;i++){
      const a=-Math.PI/2+i*Math.PI/6;
      outline.push([sign*(.300+.084*Math.cos(a)),1.252+.053*Math.sin(a)]);
    }
    if(sign<0) outline.reverse();
    const front=-.038,back=.052,n=outline.length, influence=one("head");
    const start=positions.length/3;
    for(const z of [front,back]) for(const [x,y] of outline)
      addVertex([x,y,z],0,0,skin,influence);
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      const a=start+i,b=start+j,c=b+n,d=a+n;
      indices.push(a,c,b,a,d,c);
    }
    // The visible end of each half-cylinder is deliberately broad and flat.
    for(const [z,reverse] of [[front,false],[back,true]]){
      const cap=positions.length/3;
      for(const [x,y] of outline) addVertex([x,y,z],0,0,skin,influence);
      for(let i=1;i<n-1;i++) indices.push(cap,cap+(reverse?i+1:i),cap+(reverse?i:i+1));
    }
  }
  const vertical=(rings,sides=10,roundness=1)=>loft(rings,[1,0,0],[0,0,1],sides,roundness);
  const arm=(rings,sign,sides=8)=>loft(rings,[0,1,0],[0,0,-sign],sides,.9);
  return {vertical,arm,ear,mesh};
}

// Stylized skin scattering in the existing lit fragment, not a new light or
// a glowing emissive layer. The light already includes real shadowing and
// local firelight, so this remains subdued in darkness and under cover.
function installSkinLighting(material) {
  class SkinLighting extends BABYLON.MaterialPluginBase {
    constructor(){super(material,"warm skin lighting",220,{},true,true);}
    getClassName(){return "SkinLighting";}
    getCustomCode(stage){
      if(stage!=="fragment")return null;
      return {CUSTOM_FRAGMENT_BEFORE_FOG:`
        float skinLight=clamp(dot(diffuseBase,vec3(.2126,.7152,.0722)),0.,1.);
        float skinResponse=skinLight*smoothstep(.08,.38,skinLight);
        float skinShade=1.-smoothstep(.30,.90,skinLight);
        float skinEdge=1.-clamp(dot(normalW,viewDirectionW),0.,1.);
        // Warm wrap through the midtones; a restrained peach edge that
        // follows the amount of actual light rather than glowing at night.
        color.rgb=clamp(color.rgb+baseColor.rgb*skinResponse*(
          skinShade*vec3(.36,.12,.035)+skinEdge*skinEdge*vec3(.16,.08,.035)
        ),0.,1.);
      `};
    }
  }
  new SkinLighting();
}

export function createCharacter(scene) {
  const B=BABYLON, root=new B.TransformNode("character",scene), rig=createCharacterRig(scene);
  const matte=new B.StandardMaterial("character matte",scene);
  matte.diffuseColor=B.Color3.White();
  matte.specularColor=B.Color3.Black();
  // Keep the mannequin readable in the neutral studio.
  matte.emissiveColor=new B.Color3(.055,.048,.044);
  const satin=setGloss(matte.clone("leather satin"));
  const skinMaterial=setGloss(matte.clone("warm skin satin"));
  installSkinLighting(skinMaterial);
  const body=loftBuilder(scene,rig,root);
  const ring=(x,y,z,rx,rz,w,c=skin)=>[[x,y,z],rx,rz,w,c];
  // Broad stout torso, slim neck and continuous two-bone limbs.
  body.vertical([
    ring(0,.426,0,.17,.104,one("pelvis")),
    ring(0,.49,0,.235,.135,one("pelvis")),
    ring(0,.60,0,.195,.12,one("spine")),
    ring(0,.655,-.004,.207,.128,mix("spine","chest",.25)),
    ring(0,.72,-.010,.233,.146,mix("spine","chest")),
    ring(0,.79,-.008,.241,.143,one("chest")),
    ring(0,.845,0,.237,.127,one("chest")),
    ring(0,.875,0,.209,.116,one("chest")),
    ring(0,.919,0,.115,.095,mix("chest","neck")),
    ring(0,.99,0,.083,.074,one("neck"))
  ],12,.97);
  // One skeleton-driven profile per side, reused for skin and clothing.
  const limbs=["L","R"].map(side=>createLimbProfiles(joints,side));
  const colored=(rings,color)=>rings.map(r=>[...r,color]);
  for(const limb of limbs){
    body.arm(colored(limb.arm,skin),limb.sign);
    body.vertical(colored(limb.leg,skin),10,.88);
  }
  const skinMesh=body.mesh("character body",skinMaterial);
  // The head is a single low-resolution rounded-square surface (not a detailed face mesh).
  const head=loftBuilder(scene,rig,root);
  const headRing=(x,y,z,rx,rz)=>ring(x,y,z,rx,rz*headDepthScale,one("head"));
  head.vertical([
    headRing(0,.978,-.008,.103,.118),
    headRing(0,.999,-.012,.203,.183),
    headRing(0,1.065,-.014,.282,.229),
    headRing(0,1.18,-.006,.318,.259),
    headRing(0,1.32,.006,.324,.280),
    headRing(0,1.46,.014,.297,.254),
    headRing(0,1.57,.012,.226,.202),
    headRing(0,1.625,.006,.130,.125),
    headRing(0,characterHeight,0,.018,.018)
  ],20,.77);
  head.ear(1);head.ear(-1);
  const headMesh=head.mesh("character head",skinMaterial);
  const top=loftBuilder(scene,rig,root);
  top.vertical([
    ring(0,.393,0,.306,.215,tunicDrape(1),tunic),
    ring(0,.424,0,.300,.205,tunicDrape(.86),tunic),
    ring(0,.472,0,.268,.183,tunicDrape(.65),tunic),
    ring(0,.52,0,.234,.157,tunicDrape(.24),tunic),
    ring(0,.55,0,.229,.154,one("spine"),tunic),
    ring(0,.595,0,.226,.151,one("spine"),tunic),
    ring(0,.625,0,.225,.152,one("spine"),tunic),
    ring(0,.675,-.004,.242,.160,mix("spine","chest",.3),tunic),
    ring(0,.745,-.008,.258,.168,mix("spine","chest",.7),tunic),
    ring(0,.805,-.006,.262,.162,one("chest"),tunic),
    ring(0,.850,0,.257,.151,one("chest"),tunic),
    ring(0,.875,0,.236,.138,one("chest"),tunic),
    ring(0,.910,0,.186,.112,one("chest"),tunic),
    ring(0,.93,0,.122,.099,one("chest"),tunic)
  ],12,.97);
  const bottom=loftBuilder(scene,rig,root), shoes=loftBuilder(scene,rig,root);
  const waist=loftBuilder(scene,rig,root);
  waist.vertical([
    ring(0,.551,0,.237,.166,one("spine"),belt),
    ring(0,.555,0,.244,.172,one("spine"),belt),
    ring(0,.592,0,.242,.170,one("spine"),belt),
    ring(0,.597,0,.235,.163,one("spine"),belt)
  ],12,.86);
  for(const limb of limbs){
    top.arm(colored(limb.sleeve,tunic),limb.sign);
    bottom.vertical(colored(limb.trouser,trousers),10,.84);
    shoes.vertical(limb.shoe.map((r,i)=>[...r,i===0?"#975142":boot]),10,.82);
  }
  const garments={
    torso: top.mesh("character tunic",matte),
    waist: waist.mesh("character belt",satin),
    legs: bottom.mesh("character trousers",matte),
    feet: shoes.mesh("character boots",satin)
  };
  const outfit=Object.values(garments);
  const sockets=rig.createSockets(skinMesh);
  // The visual study deliberately contains no locomotion, AI or inventory logic.
  function setOutfit(visible){for(const mesh of outfit) mesh.setEnabled(visible);}
  rig.setPose("relaxed");
  return {root,rig,sockets,garments,meshes:[skinMesh,headMesh,...outfit],setOutfit,setPose:rig.setPose};
}
