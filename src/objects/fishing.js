import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {fishKinds} from "../game/catalog.js";
// Axial shortening leaves the shaft and wrapping pleasantly chunky.
export const rodLength=.72,rodGrip=[-.58*rodLength,-.01,0],rodTip=[.94*rodLength,.10,0];
export const fishLength=1.16,fishGrip=[.53*fishLength,0,0];
const palettes={
  minnow:{top:"#647D91",side:"#A4B9C0",belly:"#E4D5AB",fin:"#718997",shape:[.235,.167],tail:.32,body:[.24,.61,.88,.98,1,.90,.68,.40,.32]},
  perch:{top:"#65723F",side:"#A4B65A",belly:"#D9C27A",fin:"#E98E4D",shape:[.385,.235],tail:.36,body:[.34,.75,.97,1,.97,.85,.63,.40,.34]},
  trout:{top:"#866E6E",side:"#BCA296",belly:"#E6D6B8",fin:"#AD7567",shape:[.30,.205],tail:.36,body:[.27,.66,.92,1,.99,.91,.71,.43,.33]},
  carp:{top:"#8D684A",side:"#E3A84E",belly:"#F3CE86",fin:"#CC873E",shape:[.455,.30],tail:.40,body:[.41,.83,1,1,.95,.81,.57,.40,.34]}
};
function builder(scene,name){
  const B=BABYLON,p=[],idx=[],colors=[];
  const C=x=>typeof x==="string"?B.Color3.FromHexString(x):x;
  function v(x,y,z,c){const i=p.length/3;p.push(x,y,z);const color=C(c);colors.push(color.r,color.g,color.b,1);return i;}
  const q=(a,b,c,d)=>idx.push(a,c,b,a,d,c);
  function rings(sections,n,paint){
    const start=p.length/3;
    for(let i=0;i<sections.length;i++){
      const [x,y,z,ry,rz]=sections[i];
      for(let j=0;j<n;j++){const a=j*2*Math.PI/n;v(x,y+ry*Math.cos(a),z+rz*Math.sin(a),paint(i,j,a,x));}
    }
    for(let i=0;i<sections.length-1;i++)for(let j=0;j<n;j++){const a=start+i*n+j,b=start+i*n+(j+1)%n;q(a,b,b+n,a+n);}
    const end=start+(sections.length-1)*n;
    for(let j=1;j<n-1;j++){idx.push(start,start+j,start+j+1);idx.push(end,end+j+1,end+j);}
  }
  function fin(points,depth,color){
    const n=points.length,start=p.length/3;
    for(const z of [-depth,depth])for(const a of points)v(a[0],a[1],(a[2]??0)+z,color);
    for(let j=1;j<n-1;j++){idx.push(start,start+j+1,start+j);idx.push(start+n,start+n+j,start+n+j+1);}
    for(let j=0;j<n;j++)q(start+j,start+(j+1)%n,start+n+(j+1)%n,start+n+j);
  }
  function bead(center,rx,ry,rz,color){
    const [x,y,z]=center;
    rings([[-1,.10],[-.55,.77],[0,1],[.55,.77],[1,.10]].map(([u,r])=>[x+u*rx,y,z,r*ry,r*rz]),8,()=>color);
  }
  function finish(){
    const length=name==="fishing rod"?rodLength:fishKinds.includes(name)?fishLength:1;
    if(length!==1)for(let i=0;i<p.length;i+=3)p[i]*=length;
    const {mesh,shade}=createShadedMesh(scene,name,p,idx);
    const baked=new Float32Array(idx.length*4);
    for(let i=0;i<idx.length;i++)baked.set(colors.slice(idx[i]*4,idx[i]*4+4),i*4);
    mesh.setVerticesData(B.VertexBuffer.ColorKind,baked);shade("smooth");
    const material=new B.StandardMaterial(name+" pigment",scene);material.diffuseColor=B.Color3.White();material.backFaceCulling=false;setGloss(material,.12);
    mesh.material=material;mesh.setEnabled(false);return {mesh,shade,material};
  }
  return {v,q,rings,fin,bead,finish,C};
}
export function createFish(scene,kind){
  const B=BABYLON,c=palettes[kind],b=builder(scene,kind),[h,w]=c.shape,top=b.C(c.top),side=b.C(c.side),belly=b.C(c.belly),fin=b.C(c.fin);
  // Blunter noses, fuller cheeks and a fat little tail base, while each
  // species keeps its own body proportions. No extra body subdivisions.
  const profile=[-.84,-.76,-.61,-.39,-.16,.08,.29,.48,.60].map((x,i)=>[x,c.body[i]]);
  const cheek=c.body[1]+(c.body[2]-c.body[1])*.70,eyeZ=w*Math.sqrt(cheek*cheek-.29*.29)*.97;
  const rings=profile.map(([x,r])=>[x,0,0,h*r,w*r]);
  b.rings(rings,12,(i,j,a)=>{
    const y=Math.cos(a),band=kind==="perch"&&[3,5,7].includes(i);
    let col=y>.38?B.Color3.Lerp(side,top,(y-.38)/.62):y<-.34?B.Color3.Lerp(side,belly,(-y-.34)/.66):side.clone();
    if(kind==="trout"&&Math.abs(y)<.37)col=B.Color3.Lerp(col,b.C("#D98F85"),.79);
    if(band&&y>-.39)col=col.scale(.55);
    return col;
  });
  // Tail is a single broad fork, chunky rather than thin fishing anatomy.
  b.fin([[.46,-h*.32],[.82,-c.tail],[.97,-c.tail*.91],[.86,-c.tail*.12],[.97,c.tail*.91],[.82,c.tail],[.46,h*.32]],.060,fin);
  const dorsal=kind==="perch"?[[-.42,h*.8],[-.30,h*1.52],[-.16,h*1.48],[-.08,h*1.28],[.03,h*1.44],[.15,h*1.29],[.25,h*.55]]:
    [[-.32,h*.84],[-.05,h*(kind==="carp"?1.30:1.46)],[.17,h*1.22],[.32,h*.65]];
  b.fin(dorsal,.047,kind==="perch"?top:fin);
  for(const z of [-1,1]){
    b.fin([[-.39,-h*.22,z*w*.79],[-.12,-h*.43,z*w*1.09],[-.27,-h*.87,z*w*1.23],[-.48,-h*.55,z*w*.91]],.037,fin);
    b.fin([[.05,-h*.67,z*w*.48],[.20,-h*1.15,z*w*.61],[.39,-h*.51,z*w*.40]],.041,fin);
    b.bead([-.655,h*.29,z*eyeZ],h*.255,h*.26,.047,"#333E3D");
    b.bead([-.677,h*.37,z*(eyeZ+.044)],h*.078,h*.078,.010,"#F5EDE0");
    if(kind==="trout"){
      for(const [x,y,r] of [[-.44,.58,.056],[-.17,.67,.058],[.10,.53,.055],[.31,.37,.038],[-.29,.23,.045],[.04,.22,.038]]){
        const frame=profile.reduce((best,s)=>Math.abs(s[0]-x)<Math.abs(best[0]-x)?s:best,profile[0]),zz=w*frame[1]*Math.sqrt(1-y*y)*.98;
        b.bead([x,h*frame[1]*y,z*zz],r,r*.88,.009,"#615653");
      }
    }
    if(kind==="carp")b.bead([-.82,-h*.11,z*w*.39],.040,.081,.030,"#CFA66C");
  }
  return b.finish();
}
export function createFishingRod(scene){
  const b=builder(scene,"fishing rod"),B=BABYLON;
  const sections=[[-.91,-.025,0,.087,.080],[-.83,-.015,0,.108,.100],[-.52,-.015,0,.095,.088],[-.23,.005,.01,.080,.074],[.12,.035,-.012,.069,.063],[.48,.066,.01,.057,.053],[.76,.08,.005,.048,.044],[.94,.10,0,.041,.039]];
  b.rings(sections,8,(i,j,a)=>B.Color3.Lerp(b.C("#A7693E"),b.C("#D7A05D"),.35+.28*Math.cos(a)+i*.02));
  for(const x of [-.66,-.61,-.56,-.51,.85,.88]){
    const tip=x>0,cy=tip?.09:-.013,r=tip?.057:.117,half=tip?.019:.021;
    b.rings([[x-half,cy,0,r*.9,r*.9],[x,cy,0,r,r],[x+half,cy,0,r*.9,r*.9]],8,(i,j,a)=>B.Color3.Lerp(b.C("#C3A884"),b.C("#F0D9B1"),.5+.25*Math.cos(a)));
  }
  // A tiny snapped nub recalls the original stick without the club silhouette.
  b.fin([[-.07,.05],[.035,.12],[.105,.16],[.18,.062]],.017,"#CE9659");
  return b.finish();
}
export function createBobber(scene){
  const b=builder(scene,"bobber");
  // The rod's float is upright in world Y. The ring mesh is authored along X,
  // then the presenter rotates it upright.
  b.rings([[-.18,0,0,.027,.027],[-.09,0,0,.028,.028],[-.085,0,0,.080,.08],[-.04,0,0,.098,.098],[0,0,0,.10,.10],[.06,0,0,.094,.094],[.108,0,0,.065,.065],[.115,0,0,.027,.027],[.18,0,0,.027,.027]],8,(i)=>i<2||i>6?"#A36A3E":i<4?"#E9D5A9":"#D96A4C");
  const result=b.finish();result.mesh.rotation.z=Math.PI/2;return result;
}
export function createFishingAssets(scene){
  return Object.fromEntries([["rod",createFishingRod(scene)],...fishKinds.map(kind=>[kind,createFish(scene,kind)])]);
}
