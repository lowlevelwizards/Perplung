import {setGloss} from "../materials.js";
import {clamp,smooth} from "../math.js";
const cache=new WeakMap();

// Per-ID periods and phase offsets keep gatherings asynchronous without
// consuming simulation RNG or transmitting individual flashing events.
export function fireflyPulse(seconds,phase=0){
  const period=2.25+(phase%1)*1.65,u=((seconds+phase*4.7)%period+period)%period/period;
  return .025+.975*smooth((u-.10)/.19)*(1-smooth((u-.40)/.29));
}
function shared(scene){
  let r=cache.get(scene);if(r)return r;
  const B=BABYLON,body=setGloss(new B.StandardMaterial("firefly body",scene),.12);
  body.diffuseColor=B.Color3.White();
  const glow=new B.StandardMaterial("firefly soft glow",scene),n=64,pixels=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const d=Math.hypot((x+.5-n/2)/(n/2),(y+.5-n/2)/(n/2)),core=1-smooth((d-.13)/.19),halo=(1-smooth((d-.08)/.90))**2;
    const i=(y*n+x)*4;pixels[i]=Math.round(236+19*core);pixels[i+1]=Math.round(224+31*core);pixels[i+2]=Math.round(88+154*core);
    pixels[i+3]=Math.round(clamp(core*.86+halo*.32,0,1)*255);
  }
  const tex=B.RawTexture.CreateRGBATexture(pixels,n,n,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha=true;tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  glow.diffuseTexture=tex;glow.useAlphaFromDiffuseTexture=true;glow.disableLighting=true;glow.diffuseColor=B.Color3.Black();glow.emissiveColor=B.Color3.White();glow.emissiveTexture=tex;glow.specularColor=B.Color3.Black();
  glow.backFaceCulling=false;glow.disableDepthWrite=true;glow.transparencyMode=B.Material.MATERIAL_ALPHABLEND;
  glow.alphaMode=B.Engine.ALPHA_ADD;
  // A tiny rounded shell and head, with a yellow-green tail. No leg
  // meshes, antennae, articulation or shadow casters at this scale.
  const positions=[],indices=[],colors=[];
  function bead(cz,rx,ry,rz,color,cy=.13){
    const start=positions.length/3,n=8;
    for(const [z,r] of [[-1,.14],[-.64,.76],[0,1],[.64,.76],[1,.14]])for(let i=0;i<n;i++){
      const a=i*Math.PI*2/n;positions.push(rx*r*Math.sin(a),cy+ry*r*Math.cos(a),cz+rz*z);
      colors.push(...color.map(v=>v*(.84+.16*Math.cos(a))),1);
    }
    for(let i=0;i<4;i++)for(let j=0;j<n;j++){const a=start+i*n+j,b=start+i*n+(j+1)%n;indices.push(a,b,a+n,b,b+n,a+n);}
    for(let i=1;i<n-1;i++)indices.push(start,start+i+1,start+i,start+4*n,start+4*n+i,start+4*n+i+1);
  }
  bead(-.17,.12,.105,.13,[.29,.32,.19]);bead(.015,.16,.14,.27,[.33,.36,.23]);bead(.26,.11,.10,.15,[.68,.70,.30],.12);
  const normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  r={body,glow,geo:{positions,indices,colors,normals}};cache.set(scene,r);return r;
}
function phaseFor(label){let h=2166136261;for(const c of label)h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)/4294967296;}
export function createFirefly(scene,variant="gold",label="firefly"){
  const B=BABYLON,r=shared(scene),mesh=new B.Mesh(label,scene),body=new B.Mesh(label+" body",scene),data=new B.VertexData();
  Object.assign(data,r.geo);data.applyToMesh(body);body.material=r.body;body.parent=mesh;body.isPickable=false;body.metadata={wildlife:true};
  const lantern=B.MeshBuilder.CreatePlane(label+" glow",{size:1},scene);
  lantern.parent=mesh;lantern.position.set(0,.12,.25);lantern.billboardMode=B.Mesh.BILLBOARDMODE_ALL;lantern.material=r.glow;lantern.isPickable=false;
  mesh.isPickable=false;mesh.metadata={wildlife:true};
  const phase=phaseFor(label);
  function render(seconds,activity,opacity=1,near=0,preview=false){
    const pulse=fireflyPulse(seconds,phase),strength=pulse*activity*opacity;
    const showBody=preview||near<3.6;if(body.isEnabled(false)!==showBody)body.setEnabled(showBody);body.visibility=opacity;
    const showGlow=strength>.018;if(lantern.isEnabled(false)!==showGlow)lantern.setEnabled(showGlow);lantern.visibility=strength;
    // A very small bright core and one soft halo card. Allow a modest
    // size pulse, never a huge glowing orb or actual scene light.
    lantern.scaling.setAll((preview?1.55:2.65)*(.72+.28*pulse));
  }
  function pose(kind,t,motion,seconds){render(seconds,kind==="day"?0:1,1,0,true);}
  pose("flight",0,0,0);
  return {mesh,pose,render,palette(){},dispose(){lantern.dispose();body.dispose();mesh.dispose();}};
}
