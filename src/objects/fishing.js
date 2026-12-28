import {createShadedMesh} from "../geometry.js";
import {setGloss} from "../materials.js";
import {fishKinds} from "../game/catalog.js";
// Axial shortening leaves the shaft and wrapping pleasantly chunky.
export const rodLength=.72,rodGrip=[-.58*rodLength,-.01,0],rodTip=[.94*rodLength,.10,0];
const palettes={
  minnow:{top:"#647D91",side:"#A4B9C0",belly:"#E4D5AB",fin:"#718997",shape:[.165,.115],tail:.23},
  perch:{top:"#65723F",side:"#A4B65A",belly:"#D9C27A",fin:"#E98E4D",shape:[.28,.16],tail:.27},
  trout:{top:"#866E6E",side:"#BCA296",belly:"#E6D6B8",fin:"#AD7567",shape:[.215,.14],tail:.28},
  carp:{top:"#8D684A",side:"#E3A84E",belly:"#F3CE86",fin:"#CC873E",shape:[.34,.21],tail:.32}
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
    if(name==="fishing rod")for(let i=0;i<p.length;i+=3)p[i]*=rodLength;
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
  const profile=[[-.84,.14],[-.76,.49],[-.61,.84],[-.39,1],[-.16,.98],[.08,.85],[.29,.63],[.48,.34],[.60,.27]];
  const rings=profile.map(([x,r])=>[x,0,0,h*r,w*r]);
  b.rings(rings,12,(i,j,a)=>{
    const y=Math.cos(a),band=kind==="perch"&&[3,5,7].includes(i);
    let col=y>.38?B.Color3.Lerp(side,top,(y-.38)/.62):y<-.34?B.Color3.Lerp(side,belly,(-y-.34)/.66):side.clone();
    if(kind==="trout"&&Math.abs(y)<.37)col=B.Color3.Lerp(col,b.C("#D98F85"),.79);
    if(band&&y>-.39)col=col.scale(.55);
    return col;
  });
  // Tail is a single broad fork, chunky rather than thin fishing anatomy.
  b.fin([[.49,-h*.27],[.85,-c.tail],[.96,-c.tail*.90],[.83,0],[.96,c.tail*.90],[.85,c.tail],[.49,h*.27]],.036,fin);
  const dorsal=kind==="perch"?[[-.42,h*.8],[-.30,h*1.75],[-.16,h*1.67],[-.08,h*1.38],[.03,h*1.65],[.15,h*1.36],[.25,h*.55]]:
    [[-.32,h*.84],[-.05,h*(kind==="carp"?1.48:1.65)],[.17,h*1.22],[.32,h*.65]];
  b.fin(dorsal,.029,kind==="perch"?top:fin);
  for(const z of [-1,1]){
    b.fin([[-.39,-h*.22,z*w*.79],[-.12,-h*.43,z*w*1.09],[-.27,-h*.87,z*w*1.23],[-.48,-h*.55,z*w*.91]],.022,fin);
    b.fin([[.05,-h*.67,z*w*.48],[.20,-h*1.15,z*w*.61],[.39,-h*.51,z*w*.40]],.025,fin);
    b.bead([-.655,h*.29,z*w*.72],h*.22,h*.23,.029,"#333E3D");
    b.bead([-.677,h*.37,z*(w*.72+.028)],h*.070,h*.070,.008,"#F5EDE0");
    if(kind==="trout"){
      for(const [x,y,r] of [[-.44,.58,.056],[-.17,.67,.058],[.10,.53,.055],[.31,.37,.038],[-.29,.23,.045],[.04,.22,.038]]){
        const frame=profile.reduce((best,s)=>Math.abs(s[0]-x)<Math.abs(best[0]-x)?s:best,profile[0]),zz=w*frame[1]*Math.sqrt(1-y*y)*.98;
        b.bead([x,h*frame[1]*y,z*zz],r,r*.88,.009,"#615653");
      }
    }
    if(kind==="carp")b.bead([-.82,-h*.11,z*w*.31],.035,.074,.026,"#CFA66C");
  }
  return b.finish();
}
export function createFishingRod(scene){
  const b=builder(scene,"fishing rod"),B=BABYLON;
  const sections=[[-.91,-.025,0,.068,.065],[-.83,-.015,0,.086,.08],[-.52,-.015,0,.073,.067],[-.23,.005,.01,.054,.050],[.12,.035,-.012,.042,.038],[.48,.066,.01,.032,.030],[.76,.08,.005,.021,.021],[.94,.10,0,.014,.014]];
  b.rings(sections,8,(i,j,a)=>B.Color3.Lerp(b.C("#A7693E"),b.C("#D7A05D"),.35+.28*Math.cos(a)+i*.02));
  for(const x of [-.66,-.61,-.56,-.51,.85,.88]){
    const tip=x>0,cy=tip?.09:-.013,r=tip?.029:.091,half=tip?.013:.021;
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
