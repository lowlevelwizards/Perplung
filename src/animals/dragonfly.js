import {createAnimalSkin} from "./skin.js";
import {setGloss} from "../materials.js";
import {smooth,clamp} from "../math.js";
const palettes={
  azure:{body:[.20,.57,.73],light:[.43,.80,.91],dark:[.14,.35,.48],eye:[.18,.32,.42]},
  jade:{body:[.24,.65,.49],light:[.60,.84,.54],dark:[.13,.39,.34],eye:[.13,.34,.31]},
  amber:{body:[.82,.39,.20],light:[.97,.64,.29],dark:[.52,.27,.21],eye:[.44,.26,.31]}
};
const cache=new WeakMap();
function shared(scene){
  let r=cache.get(scene);if(r)return r;
  const B=BABYLON,body=setGloss(new B.StandardMaterial("dragonfly body",scene),.18),wing=new B.StandardMaterial("dragonfly wings",scene);
  body.diffuseColor=B.Color3.White();
  wing.diffuseColor=new B.Color3(.82,.93,.94);wing.emissiveColor=new B.Color3(.08,.11,.12);wing.specularColor=new B.Color3(.17,.19,.20);
  wing.alpha=.70;wing.backFaceCulling=false;wing.transparencyMode=B.Material.MATERIAL_ALPHABLEND;
  r={body,wing,geo:new Map()};cache.set(scene,r);return r;
}
function bodyData(variant){
  const B=BABYLON,p=[],indices=[],colors=[],c=palettes[variant]??palettes.azure,n=8;
  const vert=(x,y,z,color,shade=1)=>{const i=p.length/3;p.push(x,y,z);colors.push(...color.map(v=>Math.min(1,v*shade)),1);return i;};
  function bead(cx,cy,cz,rx,ry,rz,color){
    const start=p.length/3,rows=[[-.98,.18],[-.66,.75],[0,1],[.66,.75],[.98,.18]];
    for(const [z,r] of rows)for(let j=0;j<n;j++){
      const a=j*Math.PI*2/n;vert(cx+rx*r*Math.sin(a),cy+ry*r*Math.cos(a),cz+rz*z,color,.90+.15*Math.cos(a));
    }
    for(let i=0;i<rows.length-1;i++)for(let j=0;j<n;j++){
      const a=start+i*n+j,b=start+i*n+(j+1)%n;indices.push(a,b,a+n,b,b+n,a+n);
    }
    const last=start+(rows.length-1)*n;
    for(let j=1;j<n-1;j++)indices.push(start,start+j+1,start+j,last,last+j,last+j+1);
  }
  // Stout chest, unmistakable large compound eye lobes, segmented tapered
  // abdomen with clean dark joints instead of tiny photographic details.
  bead(0,.21,-.10,.185,.19,.32,c.body);
  bead(0,.23,-.43,.235,.205,.22,c.light);
  for(const s of [-1,1])bead(s*.117,.285,-.48,.146,.158,.17,c.eye);
  for(let i=0;i<6;i++){
    const r=1-i*.095,z=.12+i*.185;
    bead(0,.19-.029*i,z,.115*r,.108*r,.13,i%2?c.light:c.body);
    if(i<5)bead(0,.19-.029*i,z+.10,.092*r,.084*r,.026,c.dark);
  }
  for(const s of [-1,1])for(let i=0;i<3;i++)bead(s*(.12+i*.025),.065,-.12+i*.10,.035,.065,.09,c.dark);
  const normals=[];B.VertexData.ComputeNormals(p,indices,normals);return {positions:p,indices,colors,normals};
}
const names=["LF","LB","RF","RB"];
function wingData(){
  const B=BABYLON,positions=[],indices=[],colors=[],matricesIndices=[],matricesWeights=[];
  function v(x,y,z,bone,c){const i=positions.length/3;positions.push(x,y,z);colors.push(...c,1);matricesIndices.push(bone,0,0,0);matricesWeights.push(1,0,0,0);return i;}
  for(let bone=0;bone<4;bone++){
    const sign=bone<2?1:-1,back=bone%2,span=back?.94:1.10,w=back?.23:.18,
      points=[[0,0],[.22,-w*.68],[.56,-w],[.88,-w*.58],[1,-w*.08],[.93,w*.58],[.68,w*.90],[.28,w*.57]],
      base=positions.length/3,mid=v(sign*.51*span,.005,back?.07:-.045,bone,[.83,.97,1]);
    for(const [x,z] of points)v(sign*x*span,0,z+(back?.17:-.10)*x,bone,[.93,.99,1]);
    for(let i=0;i<points.length;i++)indices.push(mid,base+1+i,base+1+(i+1)%points.length);
    // A single pale colored longitudinal rib is enough from the game camera.
    const a=v(0,.006,0,bone,[.49,.73,.77]),b=v(sign*.83*span,.006,(back?.17:-.10)*.83-.011,bone,[.64,.83,.84]),c=v(sign*.83*span,.006,(back?.17:-.10)*.83+.014,bone,[.64,.83,.84]);indices.push(a,b,c);
  }
  const normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  // Double-sided cards share one consistent upward light response.
  for(let i=0;i<normals.length;i+=3){normals[i]=0;normals[i+1]=1;normals[i+2]=0;}
  return {positions,indices,colors,normals,matricesIndices,matricesWeights};
}
export function dragonflyPose(kind,t,seconds){
  const perch=kind==="perch",flight=perch?0:kind==="emerge"?smooth(t):1,burst=kind==="dart"||kind==="escape";
  const phase=seconds*Math.PI*2*(burst?13:10.5);
  return {flap:flight*Math.sin(phase)*(burst?.94:.67),sweep:flight*(.11+.12*Math.sin(phase*.5)),flight};
}
export function createDragonfly(scene,variant="azure",label="dragonfly"){
  const B=BABYLON,r=shared(scene),m=new B.Mesh(label,scene);
  const apply=name=>{let g=r.geo.get(name);if(!g){g=bodyData(name);r.geo.set(name,g);}const data=new B.VertexData();Object.assign(data,g);data.applyToMesh(m);};
  apply(variant);m.material=r.body;m.isPickable=false;m.metadata={wildlife:true};
  const rig=createAnimalSkin(scene,label+" wings",names,r.wingGeo??=wingData(),r.wing,[-1.4,-1,-.6],[1.4,1.25,.6]);rig.mesh.parent=m;
  function pose(kind,t,motion,seconds,phase=0){
    const p=dragonflyPose(kind,t,seconds+phase);
    for(let i=0;i<4;i++){
      const sign=i<2?1:-1,back=i%2,flap=p.flap*(back?.86:1)+(back?.13:-.04)*p.flight;
      rig.set(names[i],sign*.12,.32,back?.06:-.17,1,1,1,sign*(back?-.17:.10)+p.sweep*sign,0,sign*flap);
    }
    rig.mesh.visibility=m.visibility*(1-p.flight*.23);
  }
  pose("hover",0,0,0);
  return {mesh:m,pose,palette:apply,dispose(){rig.dispose();m.dispose();}};
}
