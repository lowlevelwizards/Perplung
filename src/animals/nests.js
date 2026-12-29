import {treeWindWeight} from "../environment/wind.js";
import {distance} from "../game/wildlife/common.js";
import {setGloss} from "../materials.js";

// One authored open cup and a handful of substantial interwoven twigs.
// Everything is vertex-colored in one geometry, rather than a pile of
// separately animated cylinders, textures and materials.
export function nestGeometry(){
  const p=[],indices=[],colors=[],n=14;
  const pigments=[[.51,.34,.23],[.61,.43,.28],[.69,.48,.31],[.45,.31,.22],[.39,.28,.21]];
  const vertex=(x,y,z,c)=>{const i=p.length/3;p.push(x,y,z);colors.push(...c,1);return i;};
  const shade=(c,f)=>c.map(v=>Math.min(1,v*f));
  const rings=[[.35,-.14,0],[.68,-.105,0],[.91,.07,1],[1.00,.29,2],[.82,.37,2],[.68,.20,3],[.37,.017,4],[.10,.008,4]];
  function radius(a){return 1+.065*Math.sin(a*3+.7)+.035*Math.sin(a*5-1.2);}
  for(const [r,y,c] of rings)for(let j=0;j<n;j++){
    const a=j*2*Math.PI/n,size=r*radius(a),tilt=.035*Math.sin(a*2+.6)*r;
    vertex(Math.cos(a)*size,y+tilt,Math.sin(a)*size*.93,shade(pigments[c],.94+.10*Math.sin(3*a+y*7)));
  }
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<n;j++){
    const a=i*n+j,b=i*n+(j+1)%n;indices.push(a,b,a+n,b,b+n,a+n);
  }
  const bottom=vertex(0,-.14,0,pigments[0]),floor=vertex(0,.008,0,pigments[4]),end=(rings.length-1)*n;
  for(let j=0;j<n;j++){const k=(j+1)%n;indices.push(bottom,k,j,floor,end+j,end+k);}
  // Strokes follow the cup wall and cross the rim in two opposing weaves.
  // Broad strokes read from the game camera without busy little twigs.
  function twig(start,length,height,rise,rad,color,phase){
    const sides=5,steps=4,base=p.length/3,tri=length>0?(a,b,c)=>indices.push(a,b,c):(a,b,c)=>indices.push(a,c,b);
    for(let i=0;i<=steps;i++){
      const t=i/steps,a=start+length*t,rr=(.91+.07*Math.sin(Math.PI*t))*radius(a),
        y=height+rise*t+.035*Math.sin(Math.PI*t+phase),width=rad*(.58+.42*Math.sin(Math.PI*t));
      for(let j=0;j<sides;j++){
        const w=j*2*Math.PI/sides;
        vertex((rr+width*Math.cos(w))*Math.cos(a),y+width*Math.sin(w),(rr+width*Math.cos(w))*Math.sin(a)*.93,shade(color,.97+.06*Math.sin(w)));
      }
    }
    for(let i=0;i<steps;i++)for(let j=0;j<sides;j++){
      const a=base+i*sides+j,b=base+i*sides+(j+1)%sides;
      tri(a,a+sides,b);tri(b,a+sides,b+sides);
    }
    for(let j=1;j<sides-1;j++){tri(base,base+j,base+j+1);tri(base+steps*sides,base+steps*sides+j+1,base+steps*sides+j);}
  }
  const straw=[[.79,.58,.36],[.62,.40,.24],[.72,.48,.29],[.55,.36,.23]];
  for(let i=0;i<7;i++)twig(i*Math.PI*2/7+.06,1.24,.025,.285,.055,straw[i%4],i);
  for(let i=0;i<5;i++)twig(i*Math.PI*2/5+.31,-1.45,.32,-.105,.058,straw[(i+2)%4],i*.7);
  return {positions:p,indices,colors};
}
export function createNestView(viewport){
  const B=BABYLON,{scene,camera,lighting,wind}=viewport,views=new Map(),flow={};
  let source=null,owner=null,sites=[];
  function meshFor(id){
    if(!source){
      const {positions,indices,colors}=nestGeometry(),normals=[],data=new B.VertexData();
      B.VertexData.ComputeNormals(positions,indices,normals);Object.assign(data,{positions,indices,colors,normals});
      source=new B.Mesh("nest geometry",scene);data.applyToMesh(source);
      const material=setGloss(new B.StandardMaterial("woven nest",scene),.07);material.diffuseColor=B.Color3.White();source.material=material;
      source.setEnabled(false);
    }
    const mesh=source.clone(id,null,true);mesh.isPickable=false;lighting.registerShadowMesh(mesh,false,true);views.set(id,mesh);return mesh;
  }
  function update(world,actors,visible){
    if(owner!==world){for(const mesh of views.values())mesh.dispose();views.clear();owner=world;
      sites=Object.values(world.wildlife??{}).filter(f=>f.nest).map(f=>({id:"nest:"+f.id,nest:f.nest,p:f.nodes[f.nest.node]}));}
    for(const {id,nest,p} of sites){
      let mesh=views.get(id),d=visible?distance(p,camera.target):Infinity;
      if(visible)for(const actor of actors)d=Math.min(d,distance(p,actor));
      if(d>(mesh?.isEnabled()?19:17)){if(mesh?.isEnabled())mesh.setEnabled(false);continue;}
      if(!mesh){mesh=meshFor(id);mesh.scaling.setAll(nest.radius);mesh.rotation.y=nest.yaw;}
      if(!mesh.isEnabled())mesh.setEnabled(true);
      // Same displacement and phase as the branch and the perched bird.
      const tree=p.windTree,s=wind.sample(tree.x,tree.z,flow),bend=treeWindWeight(tree,p.y);
      mesh.position.set(p.x+s.x*bend,p.y-(s.x*s.x+s.z*s.z)*bend*.16,p.z+s.z*bend);
    }
  }
  return {update,metrics:()=>({total:sites.length,resident:views.size,visible:[...views.values()].filter(m=>m.isEnabled()).length})};
}
