import { characterHeight, createCharacterRig, joints } from "./rig.js";

const skin = "#F6C2A9";
const tunic = "#719E97", belt = "#BD624A", trousers = "#BCCAC2", boot = "#BB604A";
const one = name => [[name,1]];
const mix = (a,b,t=.5) => [[a,1-t],[b,t]];

// Lofts share a skinning builder. Each ring carries bone weights, and each mesh
// is a replaceable body/garment piece on the very same bind pose.
function loftBuilder(scene, rig, root) {
  const B = BABYLON;
  const positions=[],indices=[],uvs=[],colors=[],weights=[],boneIndices=[],seams=[];
  const boneIndex = name => rig.bones[name].getIndex();
  const palette = new Map();
  function addVertex(p,u,v,hex,influences) {
    positions.push(...p); uvs.push(u,v);
    if (!palette.has(hex)) palette.set(hex,B.Color3.FromHexString(hex));
    const c=palette.get(hex); colors.push(c.r,c.g,c.b,1);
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
        addVertex(p,j/sides,i/(rings.length-1),hex,influences);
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
  function mesh(name,material,textureFace=false) {
    const normals=[];
    B.VertexData.ComputeNormals(positions,indices,normals);
    for(const [a,b] of seams){
      const x=normals[a*3]+normals[b*3],y=normals[a*3+1]+normals[b*3+1],z=normals[a*3+2]+normals[b*3+2];
      const n=Math.hypot(x,y,z)||1;
      for(const i of [a,b]) { normals[i*3]=x/n;normals[i*3+1]=y/n;normals[i*3+2]=z/n; }
    }
    const model=new B.Mesh(name,scene),data=new B.VertexData();
    Object.assign(data,{positions,indices,normals,uvs,matricesIndices:boneIndices,matricesWeights:weights});
    if(!textureFace)data.colors=colors;
    data.applyToMesh(model);
    model.parent=root;
    model.skeleton=rig.skeleton;
    model.numBoneInfluencers=2;
    model.material=material;
    return model;
  }
  const vertical=(rings,sides=10,roundness=1)=>loft(rings,[1,0,0],[0,0,1],sides,roundness);
  const arm=(rings,sign,sides=8)=>loft(rings,[0,1,0],[0,0,-sign],sides,.9);
  return {vertical,arm,mesh};
}

function createFace(scene) {
  const B=BABYLON, texture=new B.DynamicTexture("character face",512,scene,false,B.Texture.BILINEAR_SAMPLINGMODE);
  const ctx=texture.getContext();
  ctx.scale(2,2);
  ctx.fillStyle=skin;ctx.fillRect(0,0,256,256);
  // Graphic eyes and grin from the Godot reference, painted rather than modeled.
  function oval(x,y,rx,ry,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
  }
  for(const x of [109,147]){
    oval(x,150,10,20,"#CF9684");
    oval(x,147,10,18,"#29202A");
    oval(x,147,7.6,13.4,"#F4EFE7");
    oval(x,148,5.8,10.7,"#241D25");
    oval(x-1.7,143.5,1.4,3,"#F9F3EA");
  }
  oval(128,166,5,3.4,"#D88F80");
  ctx.beginPath();ctx.moveTo(112,176);ctx.quadraticCurveTo(128,190,144,176);
  ctx.quadraticCurveTo(151,192,142,209);ctx.quadraticCurveTo(128,223,114,209);
  ctx.quadraticCurveTo(105,192,112,176);ctx.closePath();
  ctx.fillStyle="#F8EFE6";ctx.fill();ctx.strokeStyle="#29202A";ctx.lineWidth=3;ctx.lineJoin="round";ctx.stroke();
  ctx.lineWidth=2;for(const [x,dx] of [[118,2],[128,0],[138,-2]]){
    ctx.beginPath();ctx.moveTo(x,186);ctx.lineTo(x+dx,212);ctx.stroke();
  }
  texture.update();
  texture.wrapU=texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  return texture;
}

export function createCharacter(scene) {
  const B=BABYLON, root=new B.TransformNode("character",scene), rig=createCharacterRig(scene);
  const matte=new B.StandardMaterial("character matte",scene);
  matte.diffuseColor=B.Color3.White();
  matte.specularColor=B.Color3.Black();
  // A small common material lift keeps the face readable in the neutral studio.
  matte.emissiveColor=new B.Color3(.055,.048,.044);
  const faceMaterial=matte.clone("character face");
  faceMaterial.diffuseTexture=createFace(scene);
  const body=loftBuilder(scene,rig,root);
  const ring=(x,y,z,rx,rz,w,c=skin)=>[[x,y,z],rx,rz,w,c];
  // Broad stout torso, slim neck and continuous two-bone limbs.
  body.vertical([
    ring(0,.426,0,.17,.104,one("pelvis")),
    ring(0,.49,0,.235,.135,one("pelvis")),
    ring(0,.60,0,.202,.12,one("spine")),
    ring(0,.72,0,.224,.135,mix("spine","chest")),
    ring(0,.825,0,.251,.129,one("chest")),
    ring(0,.919,0,.115,.095,mix("chest","neck")),
    ring(0,.99,0,.083,.074,one("neck"))
  ],12,.87);
  for(const [side,sign] of [["L",1],["R",-1]]){
    const shoulder="shoulder"+side,elbow="elbow"+side,wrist="wrist"+side,hand="hand"+side;
    const hip="hip"+side,knee="knee"+side,ankle="ankle"+side,foot="foot"+side;
    // The same landmarks define both bind-pose geometry and IK chain lengths.
    const x=name=>joints[name][1][0], y=name=>joints[name][1][1];
    body.arm([
      ring(x(shoulder)-sign*.10,y(shoulder)-.02,0,.074,.074,mix("chest",shoulder,.15)),
      ring(x(shoulder)-sign*.025,y(shoulder),0,.078,.077,mix("chest",shoulder,.65)),
      ring(x(shoulder)+sign*.045,y(shoulder),0,.073,.070,one(shoulder)),
      ring(x(elbow)-sign*.025,y(elbow),0,.053,.054,mix(shoulder,elbow,.2)),
      ring(x(elbow),y(elbow),0,.052,.052,mix(shoulder,elbow)),
      ring(x(elbow)+sign*.035,y(elbow),0,.049,.048,one(elbow)),
      ring(x(wrist)-sign*.025,y(wrist),0,.043,.043,one(elbow)),
      ring(x(wrist),y(wrist),0,.039,.040,mix(elbow,wrist)),
      ring(x(hand),y(hand),-.005,.052,.047,one(hand)),
      ring(x(hand)+sign*.033,y(hand),-.005,.043,.038,one(hand)),
      ring(x(hand)+sign*.049,y(hand),-.005,.022,.025,one(hand))
    ],sign);
    body.vertical([
      ring(x(foot),.018,-.045,.060,.107,one(foot)),
      ring(x(ankle),.077,-.022,.076,.105,mix(foot,ankle)),
      ring(x(ankle),y(ankle)+.033,0,.068,.068,one(ankle)),
      ring(x(knee),y(knee)-.035,0,.074,.073,one(knee)),
      ring(x(knee),y(knee),0,.081,.075,mix(hip,knee)),
      ring(x(knee),y(knee)+.045,0,.092,.087,one(hip)),
      ring(x(hip),y(hip)-.025,0,.103,.101,one(hip)),
      ring(x(hip),y(hip)+.02,0,.088,.088,mix("pelvis",hip,.55))
    ],10,.88);
    // Small ears sit behind the face, with broad rounded silhouettes.
    body.vertical([
      ring(sign*.335,1.211,.012,.022,.024,one("head")),
      ring(sign*.346,1.226,.012,.047,.040,one("head")),
      ring(sign*.350,1.258,.012,.055,.046,one("head")),
      ring(sign*.346,1.286,.012,.042,.038,one("head")),
      ring(sign*.335,1.299,.012,.018,.022,one("head"))
    ],10,.94);
  }
  const skinMesh=body.mesh("character body",matte);
  // The head is a single low-resolution rounded-square surface (not a detailed face mesh).
  const head=loftBuilder(scene,rig,root);
  head.vertical([
    ring(0,.978,-.008,.103,.118,one("head")),
    ring(0,.999,-.012,.203,.183,one("head")),
    ring(0,1.065,-.014,.282,.229,one("head")),
    ring(0,1.18,-.006,.318,.259,one("head")),
    ring(0,1.32,.006,.324,.280,one("head")),
    ring(0,1.46,.014,.297,.254,one("head")),
    ring(0,1.57,.012,.226,.202,one("head")),
    ring(0,1.625,.006,.130,.125,one("head")),
    ring(0,characterHeight,0,.018,.018,one("head"))
  ],20,.77);
  const headMesh=head.mesh("character head",faceMaterial,true);
  const top=loftBuilder(scene,rig,root);
  top.vertical([
    ring(0,.393,0,.306,.205,one("pelvis"),tunic),
    ring(0,.424,0,.300,.199,one("pelvis"),tunic),
    ring(0,.52,0,.234,.157,mix("pelvis","spine"),tunic),
    ring(0,.55,0,.229,.154,one("spine"),tunic),
    ring(0,.595,0,.226,.151,one("spine"),tunic),
    ring(0,.625,0,.226,.152,one("spine"),tunic),
    ring(0,.75,0,.253,.158,mix("spine","chest"),tunic),
    ring(0,.835,0,.268,.143,one("chest"),tunic),
    ring(0,.93,0,.122,.099,one("chest"),tunic)
  ],12,.86);
  const bottom=loftBuilder(scene,rig,root), shoes=loftBuilder(scene,rig,root);
  const waist=loftBuilder(scene,rig,root);
  waist.vertical([
    ring(0,.551,0,.237,.166,one("spine"),belt),
    ring(0,.555,0,.244,.172,one("spine"),belt),
    ring(0,.592,0,.242,.170,one("spine"),belt),
    ring(0,.597,0,.235,.163,one("spine"),belt)
  ],12,.86);
  for(const [side,sign] of [["L",1],["R",-1]]){
    const shoulder="shoulder"+side,hip="hip"+side,knee="knee"+side,ankle="ankle"+side,foot="foot"+side;
    top.arm([
      ring(sign*.140,.818,0,.079,.093,one("chest"),tunic),
      ring(sign*.215,.831,0,.094,.100,mix("chest",shoulder,.35),tunic),
      ring(sign*.275,.84,0,.097,.098,mix("chest",shoulder,.8),tunic),
      ring(sign*.35,.84,0,.084,.087,one(shoulder),tunic),
      ring(sign*.365,.84,0,.083,.085,one(shoulder),tunic)
    ],sign);
    bottom.vertical([
      ring(sign*.113,.11,0,.076,.08,one(ankle),trousers),
      ring(sign*.113,.2,0,.088,.087,one(knee),trousers),
      ring(sign*.113,.245,0,.095,.09,mix(hip,knee),trousers),
      ring(sign*.113,.34,0,.112,.108,one(hip),trousers),
      ring(sign*.113,.48,0,.113,.127,one(hip),trousers)
    ],10,.84);
    shoes.vertical([
      ring(sign*.113,0,-.056,.086,.137,one(foot),"#975142"),
      ring(sign*.113,.027,-.058,.096,.148,one(foot),boot),
      ring(sign*.113,.08,-.041,.094,.132,mix(foot,ankle),boot),
      ring(sign*.113,.125,0,.081,.088,one(ankle),boot),
      ring(sign*.113,.16,0,.091,.092,one(ankle),boot),
      ring(sign*.113,.18,0,.091,.092,one(ankle),boot)
    ],10,.82);
  }
  const garments={
    torso: top.mesh("character tunic",matte),
    waist: waist.mesh("character belt",matte),
    legs: bottom.mesh("character trousers",matte),
    feet: shoes.mesh("character boots",matte)
  };
  const outfit=Object.values(garments);
  const sockets=rig.createSockets(skinMesh);
  // The visual study deliberately contains no locomotion, AI or inventory logic.
  function setOutfit(visible){for(const mesh of outfit) mesh.setEnabled(visible);}
  rig.setPose("relaxed");
  return {root,rig,sockets,garments,meshes:[skinMesh,headMesh,...outfit],setOutfit,setPose:rig.setPose};
}
