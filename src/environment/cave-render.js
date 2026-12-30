import {surfaceAt} from "./terrain.js";
import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {caveSections,caveOrigin,caveSpace} from "../game/spaces.js";
// The floor samples and side walls are authored by the shared geometry
// recipe. The visual cutaway never changes which surfaces are solid.
export function createCaveView(scene,dungeon){
  const B=BABYLON,root=new B.TransformNode("limestone cavern",scene),entrance=new B.TransformNode("limestone entrance",scene);
  const stone=new B.StandardMaterial("cave limestone",scene);
  stone.diffuseColor.set(.84,.79,.76);stone.specularColor.set(.09,.085,.09);stone.emissiveColor.set(.025,.026,.034);stone.backFaceCulling=false;
  const dark=new B.StandardMaterial("unlit entrance depth",scene);dark.disableLighting=true;dark.emissiveColor.set(.025,.025,.036);dark.diffuseColor.set(0,0,0);dark.backFaceCulling=false;
  const floors=[],walls=[];
  function mesh(name,positions,indices,colors,material,parent){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(positions,indices,normals);
    Object.assign(data,{positions,indices,normals,colors});data.applyToMesh(m);
    m.material=material;m.parent=parent;m.isPickable=true;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  function pigment(y,top,shade=1){
    const t=Math.max(0,Math.min(1,(y-top+3.2)/3.2));
    return [(.45+.24*t)*shade,(.49+.16*t)*shade,(.54+.11*t)*shade,1];
  }
  // Individual planes have coherent pigments; no triangulated noise.
  const sides=[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7],[3,2,1,0]];
  function solid(h,parent,low=false){
    const pts=h.surface.points,positions=[],indices=[],colors=[],faces=h.faces??sides;
    for(let i=0;i<faces.length;i++){
      const start=positions.length/3,shade=[.88,.97,.93,1.04,1.08,.83][i%6],face=faces[i];
      for(const j of face){const p=pts[j],y=low?Math.min(p.y,h.minY+.63):p.y;positions.push(p.x,y,p.z);colors.push(...pigment(y,h.maxY,shade));}
      for(let j=1;j<face.length-1;j++)indices.push(start,start+j,start+j+1);
    }
    return mesh(h.id+(low?":cutaway base":""),positions,indices,colors,h.id.endsWith(":dark")?dark:stone,parent);
  }
  for(const h of dungeon.outdoor)solid(h,entrance);
  if(dungeon.mouth){
    // A natural worn stone apron rather than a hole surrounded by lawn.
    const {x,z}=dungeon.mouth,verts=[],tints=[],tris=[];
    for(let i=0;i<=5;i++){
      const q=x-.44+i*.53,width=[.85,1.02,1.35,1.36,1.15,.64][i],shade=.34+i*.075;
      for(const v of [-1,0,1]){const zz=z+width*v;verts.push(q,surfaceAt(q,zz).y+.014,zz);tints.push(shade*.93,shade*.90,shade*.86,1);}
    }
    for(let i=1;i<=5;i++)for(let j=0;j<2;j++){const a=(i-1)*3+j,b=i*3+j;tris.push(a,b,b+1,a,b+1,a+1);}
    const apron=mesh("limestone mouth apron",verts,tris,tints,stone,entrance);apron.isPickable=false;

    const pos=[],colors=[],idx=[];
    for(const [u,c,w,y] of caveSections){
      for(const z of [c-w,c,c+w]){pos.push(caveOrigin+u,y,z);const t=u/14;colors.push(.48+.15*t,.49+.12*t,.55+.07*t,1);}
    }
    for(let i=1;i<caveSections.length;i++)for(let j=0;j<2;j++){const a=(i-1)*3+j,b=i*3+j;idx.push(a,b,b+1,a,b+1,a+1);}
    const floor=mesh("carved limestone floor",pos,idx,colors,stone,root);floor.metadata={caveFloor:true};floors.push(floor);
    for(const h of dungeon.interior){
      if(!h.render)continue;
      const m=solid(h,root);
      if(h.traversable){m.metadata={caveSupport:true};continue;}
      const low=solid(h,root,true);low.setEnabled(false);
      walls.push({h,m,low});
    }
  }
  root.setEnabled(false);entrance.setEnabled(false);
  // A camera-to-body segment intersects the authored footprint. Show a low
  // skirt for a foreground section, not a tiny visibility hole or wall pop.
  function cutaway(eye,actor){
    if(!actor)return;
    const a={x:actor.x,y:actor.y+.6,z:actor.z},d={x:eye.x-a.x,y:eye.y-a.y,z:eye.z-a.z};
    for(const {h,m,low} of walls){
      let enter=0,exit=1;
      for(const e of h.edges){const n=e.nx*d.x+e.nz*d.z,v=e.offset-a.x*e.nx-a.z*e.nz;if(Math.abs(n)<1e-7){if(v<0){enter=2;break;}continue;}const t=v/n;if(n>0)exit=Math.min(exit,t);else enter=Math.max(enter,t);}
      const cut=enter<=exit&&enter<1&&exit>=0&&a.y+d.y*Math.max(0,enter)<h.maxY+.38;
      if(m.isEnabled(false)===cut)m.setEnabled(!cut);if(low.isEnabled(false)!==cut)low.setEnabled(cut);
    }
  }
  return {root,entrance,isFloor:m=>floors.includes(m),cutaway,visible(h,y){if(!h?.dungeon)return true;if(!h.render)return false;const wall=walls.find(w=>w.h===h);return !wall||wall.m.isEnabled(false)||y<=h.minY+.63;},setSpace(id,world){root.setEnabled(world&&id===caveSpace);entrance.setEnabled(world&&id!==caveSpace);}};
}
