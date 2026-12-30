import {hollowSpace,forestSpace,hollowOrigin,hollowLength,hollowSections,hollowSection} from "../game/spaces.js";
import {builder,rootShape,hullObstructsBody,caveCutawayTarget} from "./cave-shape.js";
import {opaqueCutaway} from "./cave-render.js";
import {caveVista} from "./cave-vista.js";
import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {leafLitterGeometry} from "../objects/dowsing.js";
import {terrainExtent,dirtMaskSize,terrainHeight} from "./terrain.js";
import {clamp,lerp,smooth} from "../math.js";

const start=hollowOrigin,end=start+hollowLength,cut=.40;
const stations=hollowSections.flatMap(([u],i)=>{
  if(!i)return [start+u];
  const a=hollowSections[i-1][0],n=Math.ceil((u-a)/.50);
  return Array.from({length:n},(_,j)=>start+lerp(a,u,(j+1)/n));
});
const soil=(x,h,variation=1)=>[(.76+.23*h)*variation,(.66+.30*h)*variation,(.68+.24*h)*variation,1];
const shade=[.42,.36,.39,1];
function ribbon(b,rows,flip=false){
  const n=rows[0].length,base=b.positions.length/3;
  for(const row of rows)for(const [p,c] of row)b.point(p,c,[p[0]*.32,(p[1]+p[2])*.32]);
  for(let i=1;i<rows.length;i++)for(let j=0;j<n-1;j++){
    const a=base+(i-1)*n+j,d=a+n;b.quad(a,d,d+1,a+1,flip);
  }
}
export function hollowFloorShape(){
  const b=builder();
  ribbon(b,stations.map(x=>{
    const s=hollowSection(x);
    return Array.from({length:9},(_,i)=>{
      const t=(i/8)*2-1,z=s.center+t*s.width;
      const patch=.90+.10*Math.sin(x*.91+z*.9)*Math.cos(z*1.45-x*.75);
      return [[x,s.y,z],soil(x,.61-.23*Math.abs(t),patch)];
    });
  }));
  return b;
}
function sideShape(side,upper){
  const b=builder(),bands=upper?[[cut,0],[.76,.045],[1.23,.03],[1.85,.06],[2.5,-.12],[2.8,.24],[2.65,.7],[cut-.18,1.55]]:
    [[-.06,-.035],[.16,0],[cut,0],[cut-.035,.65],[.13,1.25],[-.50,1.75]];
  ribbon(b,stations.map(x=>{
    const s=hollowSection(x);
    return bands.map(([h,w],i)=>{
      const offset=w+(i===0||h===cut?0:.05*Math.sin(x*1.7+i*.8));
      const bump=h>2?.14*Math.sin(x*.87+side):0;
      const c=i>=bands.length-2?shade:soil(x,clamp(.22+h*.22,0,1),.87+.13*Math.cos(x*1.1+i*.5));
      return [[x,s.y+h+bump,s.center+side*(s.width+offset)],c];
    });
  }),side<0);
  return b;
}
// The portal awning is a thick tapered earth bank and not a flat doorway.
// Its inner opening follows the same clearance as the authoritative hulls.
function arch(m,dir,interior=false){
  const b=builder(),sides=12;
  const rings=[[-.67,.94,1.0],[.0,1.05,1.0],[.62,1.08,.98],[1.25,.96,.94]];
  const at=(u,y,z)=>[m.x-dir*u,m.y+y,m.z+z];
  const ground=(u,v)=>interior?-.08:Math.min(-.12,terrainHeight(m.x-dir*u,m.z+v)-m.y-.13);
  const rows=rings.map(([u,w,h])=>{
    const inner=[],outer=[];
    for(let j=0;j<=sides;j++){
      const a=j/sides*Math.PI,z=Math.cos(a)*.85,Y=1.75+Math.sin(a)*.48*h,
        oz=Math.cos(a)*(1.48*w),oy=ground(u,oz)+Math.sin(a)*(2.75+.19*Math.cos(a*3+u));
      inner.push([at(u,Y,z),soil(m.x,.28,.76)]);
      outer.push([at(u,oy,oz),soil(m.x,.78,.93+.07*Math.cos(a*5+u))]);
    }
    return [inner,outer];
  });
  ribbon(b,rows.map(r=>r[0]));ribbon(b,rows.map(r=>r[1]),true);
  for(const [inner,outer] of [rows[0],rows.at(-1)])ribbon(b,[inner,outer]);
  for(const sign of [-1,1]){
    ribbon(b,rings.map(([u,w])=>[
      [at(u,ground(u,sign*1.48*w),sign*1.48*w),soil(m.x,.30)],
      [at(u,1.75,sign*.85),soil(m.x,.38)],
      [at(u,ground(u,sign*.85),sign*.85),soil(m.x,.14)]
    ]));
  }
  return b;
}
function hullGeo(h,color){
  const b=builder(),pts=h.surface.points;
  for(const p of pts)b.point([p.x,p.y,p.z],color,[p.x*.45,p.z*.45]);
  b.indices.push(...h.surface.indices);return b;
}
function combine(...rows){
  const b=builder();
  for(const g of rows){const n=b.positions.length/3;b.positions.push(...g.positions);b.colors.push(...g.colors);b.uvs.push(...g.uvs);b.indices.push(...g.indices.map(i=>i+n));}
  return b;
}
function bark(paths){
  const g=rootShape(paths);
  for(let i=0;i<g.indices.length;i+=3)[g.indices[i+1],g.indices[i+2]]=[g.indices[i+2],g.indices[i+1]];
  for(let i=0;i<g.colors.length;i+=4){g.colors[i]=Math.min(1,g.colors[i]*1.67);g.colors[i+1]*=1.71;g.colors[i+2]*=1.79;}
  return g;
}
function sideRoots(side){
  const paths=[];
  for(const [x,r] of [[163.1,.28],[165.65,.42],[168.9,.35],[173.1,.30],[176.3,.24]]){
    const p=(xx,h,offset,r)=>{const s=hollowSection(xx);return [xx,s.y+h,s.center+side*(s.width+offset),r];};
    paths.push([p(x-1.03,2.42,.58,r*.76),p(x-.72,2.38,.05,r),p(x-.34,1.85,-.18,r*.95),
      p(x+.03,1.31,-.17,r*.86),p(x+.53,.65,-.11,r*.68),p(x+.97,.18,-.12,r*.43),p(x+1.73,-.07,-.06,.035)]);
    paths.push([p(x+.02,1.31,-.17,r*.52),p(x+.56,1.18,-.095,r*.43),p(x+1.12,.82,.01,r*.25),p(x+1.61,.51,.04,.02)]);
  }
  return bark(paths);
}
function exteriorRoots(m,dir){
  const at=(u,y,z,r)=>[m.x-dir*u,m.y+y,m.z+z,r],paths=[];
  for(const side of [-1,1]){
    paths.push([at(-.6,2.57,.17*side,.35),at(.0,2.48,.62*side,.36),at(.56,1.80,1.29*side,.34),at(1.14,.70,1.55*side,.28),at(1.62,.08,1.65*side,.14),at(1.96,-.15,1.93*side,.02)]);
    paths.push([at(.32,2.10,1.0*side,.21),at(.71,1.15,1.48*side,.19),at(1.12,.22,1.89*side,.11),at(1.65,-.08,2.1*side,.02)]);
  }
  if(Number.isFinite(m.treeX)){
    const tx=m.treeX,tz=m.treeZ,ty=terrainHeight(tx,tz);
    paths.push([[tx,ty+.89,tz,.48],[lerp(tx,m.x,.42),lerp(ty,m.y,.42)+1.30,lerp(tz,m.z,.42),.37],
      [m.x+dir*.58,m.y+2.63,m.z-.16,.30],[m.x-dir*.27,m.y+2.40,m.z-.84,.19]]);
  }
  return bark(paths);
}
// Share the painted terrain mask; the mouth sits in the forest rather
// than on a floating ground patch. No authoritative terrain changes.
export function paintHollowApproaches(painted,hollow){
  if(!hollow)return painted;
  const step=terrainExtent*2/dirtMaskSize,index=v=>Math.max(0,Math.min(dirtMaskSize-1,Math.floor((v+terrainExtent)/step)));
  for(const [m,dir] of [[hollow.upper,1],[hollow.lower,-1]]){
    for(let j=index(m.z-2.2);j<=index(m.z+2.2);j++)for(let i=index(m.x-2.9);i<=index(m.x+2.9);i++){
      const u=((i+.5)*step-terrainExtent-m.x)*dir,v=(j+.5)*step-terrainExtent-m.z;
      const d=Math.hypot((u+.55)/2.15,v/1.65)+.065*Math.sin(u*4.1+v*3.3),amount=1-smooth((d-.55)/.48);
      const k=j*dirtMaskSize+i;painted.dirt[k]=Math.max(painted.dirt[k],Math.round(amount*255));
    }
  }
  return painted;
}
function organicDebris(){
  const b=builder();
  // Leaves only wash/blow in near entrances. Reuse the oak litter model.
  for(const [x,z,variant] of [[161.65,-.58,4],[163.2,1.18,3],[176.3,.54,6],[174.6,-.94,5]]){
    const g=leafLitterGeometry(variant),n=b.positions.length/3;
    for(let i=0;i<g.positions.length;i+=3){const X=x+g.positions[i]*.75,Z=z+g.positions[i+2]*.75,Y=hollowSection(X).y+g.positions[i+1]+.012;
      b.point([X,Y,Z],g.colors.slice(i/3*4,i/3*4+4),[0,0]);}
    b.indices.push(...g.indices.map(i=>i+n));
  }
  return b;
}
function mossCushions(){
  // A few connected, rounded cushions in the spots reached by daylight.
  // Same mint/teal and lime family as the outdoor moss, with no texture
  // allocation. Every vertex seats on the actual floor.
  const b=builder();
  for(const [x,z,w,d] of [[162.55,1.04,.68,.42],[164.15,1.82,.78,.40],[175.2,-1.09,.72,.37]]){
    for(let k=0;k<6;k++){
      const angle=k*2.4,rx=w*(k?.18:.34),rz=d*(k?.38:.54),X=x+Math.cos(angle)*w*.29,Z=z+Math.sin(angle)*d*.22;
      const color=[[.36,.53,.28,1],[.45,.65,.34,1],[.54,.69,.38,1]][k%3],n=b.positions.length/3;
      b.point([X,hollowSection(X).y+.027,Z],color,[.5,.5]);
      for(let i=0;i<12;i++){const a=i*Math.PI/6,xx=X+Math.cos(a)*rx*(.88+.12*Math.cos(a*3+k)),zz=Z+Math.sin(a)*rz;
        b.point([xx,hollowSection(xx).y+.018,zz],color.map((v,i)=>i===3?v:v*.85),[0,0]);}
      for(let i=0;i<12;i++)b.indices.push(n,n+1+i,n+1+(i+1)%12);
    }
  }
  return b;
}
export function createHollowView(scene,hollow,dirtTexture,layout){
  const B=BABYLON,root=new B.TransformNode("root hollow",scene),entrance=new B.TransformNode("root hollow mouths",scene),floors=new Set(),groups=[],mouths=[],vistas=[];
  root.setEnabled(false);entrance.setEnabled(false);
  if(!hollow)return {root,entrance,isFloor:()=>false,setSpace(){},cutaway(){},exteriorCutaway(){},visible:()=>true};
  function material(name,texture=null){
    const m=new B.StandardMaterial(name,scene);m.diffuseColor.set(1,1,1);m.diffuseTexture=texture;m.specularColor.set(.045,.038,.035);m.backFaceCulling=false;opaqueCutaway(m);return m;
  }
  const earth=material("root hollow earth",dirtTexture),wood=material("root hollow bark"),dark=material("hollow mouth shadow");
  dark.disableLighting=true;dark.emissiveColor.set(.032,.023,.026);
  function mesh(name,geo,mat,parent,pick=false){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(geo.positions,geo.indices,normals);
    Object.assign(data,{positions:geo.positions,indices:geo.indices,normals,colors:geo.colors,uvs:geo.uvs});data.applyToMesh(m);
    m.material=mat;m.parent=parent;m.isPickable=pick;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  for(const [name,m,dir] of [["upper",hollow.upper,1],["lower",hollow.lower,-1]]){
    const hs=hollow.outdoor.filter(h=>h.id.startsWith("hollow:"+name+":"));
    const shell=mesh(name+" root bank",arch(m,dir),earth,entrance),roots=mesh(name+" exposed roots",exteriorRoots(m,dir),wood,entrance);
    const closure=hs.find(h=>h.id.endsWith(":back")),back=mesh(name+" earthen closure",hullGeo(closure,[.83,.75,.72,1]),earth,entrance);
    const inset=builder(),x=m.x+dir*.57;
    ribbon(inset,[[[[x,m.y-.12,m.z-.83],[.025,.022,.026,1]],[[x,m.y+2.17,m.z-.83],[.025,.022,.026,1]]],
      [[[x,m.y-.12,m.z+.83],[.025,.022,.026,1]],[[x,m.y+2.17,m.z+.83],[.025,.022,.026,1]]]]);
    const recess=mesh(name+" shaded interior",inset,dark,entrance);recess.metadata={noShadow:true};
    mouths.push({m,hs,meshes:[shell,roots,back,recess],amount:0,target:0});
  }
  let built=false;
  function build(){
    if(built)return;built=true;
    floors.add(mesh("root hollow physical floor",hollowFloorShape(),earth,root,true));
    mesh("oak leaf litter and damp moss",combine(organicDebris(),mossCushions()),wood,root);
    for(const side of [-1,1]){
      mesh("continuous soil apron "+side,sideShape(side,false),earth,root);
      const upper=mesh("continuous earth wall "+side,sideShape(side,true),earth,root);
      const roots=mesh("large attached oak roots "+side,sideRoots(side),wood,root);
      groups.push({hs:hollow.interior.filter(h=>h.face===side),meshes:[upper,roots],amount:0,target:0,side});
    }
    for(const h of hollow.interior.filter(h=>h.traversable)){
      const bridge=mesh("broad root crossing",hullGeo(h,[.77,.52,.36,1]),wood,root,true);floors.add(bridge);
    }
    // Two real apertures, each with its own miniature seeded woodland.
    // Use one shader recipe and no portal render targets.
    B.Effect.ShadersStore.hollowVistaVertexShader=`
      precision highp float;attribute vec3 position;attribute vec4 color;
      uniform mat4 world;uniform mat4 worldViewProjection;varying vec3 vp;varying vec4 vc;
      void main(){vp=(world*vec4(position,1.)).xyz;vc=color;gl_Position=worldViewProjection*vec4(position,1.);}
    `;
    B.Effect.ShadersStore.hollowVistaFragmentShader=`
      precision highp float;varying vec3 vp;varying vec4 vc;
      uniform vec3 eye;uniform vec3 tint;uniform vec3 aperture;
      void main(){float plane=aperture.x,base=aperture.y,dir=aperture.z,dx=vp.x-eye.x;
        if((eye.x-plane)*dir>=0.||dx*dir<=.0001)discard;
        vec3 hit=mix(eye,vp,(plane-eye.x)/dx);float h=hit.y-base;
        float w=mix(.84,.15,smoothstep(1.76,2.22,h));
        if(h<-.05||h>2.22||abs(hit.z)>w)discard;
        gl_FragColor=vec4(vc.rgb*tint,1.);
      }
    `;
    for(const [name,x,m,dir] of [["upper",start,hollow.upper,-1],["lower",end,hollow.lower,1]]){
      const y=hollowSection(x).y,local={x,z:0,y},mat=new B.ShaderMaterial(name+" real woodland vista",scene,{vertex:"hollowVista",fragment:"hollowVista"},{attributes:["position","color"],uniforms:["world","worldViewProjection","eye","tint","aperture"]});
      mat.backFaceCulling=false;mat.setVector3("aperture",new B.Vector3(x,y,dir));
      const eye=new B.Vector3(x-dir*3,y+2,0),tint=new B.Vector3(.9,.9,.82);mat.setVector3("eye",eye);mat.setVector3("tint",tint);
      mesh(name+" woodland beyond opening",caveVista(layout,m,{origin:x+dir*.65,base:y+.025,direction:dir}),mat,root,false);
      const shell=mesh(name+" root vestibule",arch(local,dir,true),earth,root);
      const throat=builder();
      ribbon(throat,[[x,y-.009],[x+dir*.69,y+.015]].map(([xx,yy])=>[-.86,.86].map(z=>[[xx,yy,z],soil(xx,.35)])),dir<0);
      mesh(name+" continuous earth threshold",throat,earth,root);
      const hs=hollow.interior.filter(h=>h.id==="hollow:ceiling:"+name||h.id==="hollow:back:"+name);
      groups.push({hs,meshes:[shell],amount:0,target:0});
      vistas.push({mat,eye,tint});
    }
  }
  function fade(g,target,dt){
    g.target=caveCutawayTarget(target,g.target);g.amount=g.target+(g.amount-g.target)*Math.exp(-dt/(g.target?.085:.22));
    if(Math.abs(g.amount-g.target)<.01)g.amount=g.target;
    for(const m of g.meshes){m.metadata??={};m.metadata.caveOpacity=1-g.amount;}
  }
  return {root,entrance,isFloor:m=>floors.has(m),
    setSpace(id,world){const current=world&&id===hollowSpace;if(current)build();root.setEnabled(current);entrance.setEnabled(world&&id===forestSpace);},
    cutaway(eye,actor,dt,day){
      if(!actor||!built)return;
      for(const g of groups)fade(g,Number(g.hs.some(h=>hullObstructsBody(h,eye,actor))),dt);
      for(const v of vistas){v.eye.set(eye.x,eye.y,eye.z);v.tint.set(.13+.87*day,.16+.84*day,.22+.78*day);v.mat.setVector3("eye",v.eye);v.mat.setVector3("tint",v.tint);}
    },
    exteriorCutaway(eye,actor,dt){
      if(!actor)return;
      for(const g of mouths)fade(g,Number(Math.hypot(actor.x-g.m.x,actor.z-g.m.z)<3.6&&g.hs.some(h=>hullObstructsBody(h,eye,actor))),dt);
    },
    visible(h,y){if(!h.render)return false;const g=[...groups,...mouths].find(g=>g.hs.includes(h));return !g||g.amount<.58||y<=hollowSection(h.x).y+cut+.04;}
  };
}
