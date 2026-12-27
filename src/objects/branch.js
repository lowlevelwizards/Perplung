import {setGloss} from "../materials.js";
import {createShadedMesh} from "../geometry.js";
import {woodFamilies} from "../environment/wood-geometry.js";

// Long axis X, like the stick. This is the compact angular burl, blunt
// offshoot and gentle crooked silhouette; one geometry for all three woods.
export function createBranch(scene){
  const B=BABYLON,n=6,sections=[
    [-.86,-.015,.01,.050,.052],[-.81,-.025,.01,.078,.080],
    [-.59,-.070,.015,.087,.082],[-.32,-.090,.024,.099,.093],
    [-.04,-.040,.015,.105,.096],[.19,.045,-.012,.115,.106],
    [.38,.067,-.025,.125,.119],[.54,.032,-.010,.150,.140],
    [.69,-.006,.004,.183,.168],[.82,-.016,.009,.170,.161],
    [.92,-.012,.006,.112,.108],[.962,-.008,0,.044,.042]
  ],positions=[],indices=[];
  for(const [x,y,z,ry,rz] of sections)for(let j=0;j<n;j++){
    const a=2*Math.PI*j/n,shape=1+.072*Math.sin(j*2.7+x*6);
    positions.push(x>0?x*.72:x,(y+ry*Math.cos(a)*shape)*.72,(z+rz*Math.sin(a)*shape)*.72);
  }
  const quad=(a,b,c,d)=>indices.push(a,c,b,a,d,c);
  for(let i=0;i<sections.length-1;i++)for(let j=0;j<n;j++){
    // Join the branch nub using the trunk opening, not an intersecting prop.
    if(i===6&&(j===0||j===n-1))continue;
    const k=(j+1)%n;quad(i*n+j,i*n+k,(i+1)*n+k,(i+1)*n+j);
  }
  const cap=(ring,reverse=false)=>{for(let j=1;j<ring.length-1;j++)indices.push(ring[0],reverse?ring[j]:ring[j+1],reverse?ring[j+1]:ring[j]);};
  cap(Array.from({length:n},(_,i)=>i),true);
  cap(Array.from({length:n},(_,i)=>(sections.length-1)*n+i));
  let prior=[6*n+n-1,6*n,6*n+1,7*n+1,7*n,7*n+n-1];
  const stub=[[-.5,-.85],[-1,0],[-.5,.85],[.5,.85],[1,0],[.5,-.85]];
  for(const [x,y,z,r] of [[.48,.22,-.018,.088],[.51,.302,-.013,.079],[.53,.335,-.008,.034]]){
    const start=positions.length/3;
    for(const [px,pz] of stub)positions.push((x+px*r)*.72,y*.72,(z+pz*r)*.72);
    const ring=Array.from({length:6},(_,i)=>start+i);
    for(let j=0;j<6;j++)quad(prior[j],prior[(j+1)%6],ring[(j+1)%6],ring[j]);
    prior=ring;
  }
  cap(prior);
  const {mesh,shade:baseShade}=createShadedMesh(scene,"branch",positions,indices);
  // Broad softly faceted wood planes, without making the entire crown
  // look triangulated. The original smooth/flat workbench option remains.
  const normalKind=B.VertexBuffer.NormalKind;
  baseShade("flat");const flat=Float32Array.from(mesh.getVerticesData(normalKind));
  baseShade("smooth");const smooth=Float32Array.from(mesh.getVerticesData(normalKind));
  const angular=new Float32Array(smooth.length);
  for(let i=0;i<smooth.length;i+=3){
    const x=.22*smooth[i]+.78*flat[i],y=.22*smooth[i+1]+.78*flat[i+1],z=.22*smooth[i+2]+.78*flat[i+2],l=Math.hypot(x,y,z)||1;
    angular.set([x/l,y/l,z/l],i);
  }
  const shade=mode=>mesh.setVerticesData(normalKind,mode==="flat"?flat:angular);
  shade("smooth");
  const vertices=mesh.getVerticesData(B.VertexBuffer.PositionKind),colors=new Float32Array(vertices.length/3*4);
  for(let i=0;i<vertices.length;i+=3){
    const [x,y,z]=vertices.slice(i,i+3),t=Math.max(0,Math.min(1,(x+.86)/1.82)),a=Math.atan2(z,y),
      // Broad irregular dark bark streaks and a warm-to-cool lengthwise wash.
      stripe=Math.sin(a*3+Math.sin(x*6)*.65)>.45?.84:1,
      value=(.79+.21*t)*stripe;
    colors.set([value*(.94+.09*t),value*(.88+.12*t),value*(1.03-.12*t),1],i/3*4);
  }
  mesh.setVerticesData(B.VertexBuffer.ColorKind,colors);
  const material=new B.StandardMaterial("branch bark",scene);material.diffuseColor=B.Color3.White();setGloss(material);mesh.material=material;
  const gatheredMesh=mesh.clone("gathered branch source",null,true);gatheredMesh.setEnabled(false);
  // Studio preview uses the canonical oak color; instances use the actual
  // anchor pigment, with precisely the same vertex gradients and geometry.
  mesh.material=material.clone("branch preview");mesh.material.diffuseColor=B.Color3.FromHexString(woodFamilies.oak.bark);
  mesh.setEnabled(false);
  return {mesh,gatheredMesh,material,shade};
}
