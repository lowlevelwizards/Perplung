import {hollowSpace,forestSpace,hollowOrigin,hollowLength,hollowSections,hollowSection} from "../game/spaces.js";
import {builder,rootShape,hullObstructsBody,caveCutawayTarget,mouthShapes} from "./cave-shape.js";
import {opaqueCutaway} from "./cave-render.js";
import {caveVista} from "./cave-vista.js";
import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {rockGeometry,rockWorldVertices} from "./rock-geometry.js";
import {leafLitterGeometry} from "../objects/dowsing.js";
import {terrainExtent,dirtMaskSize,terrainHeight} from "./terrain.js";
import {clamp,lerp,smooth} from "../math.js";

const start=hollowOrigin,end=start+hollowLength,cut=.46;
const stations=hollowSections.flatMap(([u],i)=>{
  if(!i)return [start+u];
  const a=hollowSections[i-1][0],n=Math.ceil((u-a)/.50);
  return Array.from({length:n},(_,j)=>start+lerp(a,u,(j+1)/n));
});
const depth=x=>smooth(Math.min(Math.abs(x-start),Math.abs(end-x))/5.2);
const soil=(x,h,variation=1)=>{
  const d=depth(x),a=clamp(h,0,1),base=lerp(.84,.67,d)+a*.16;
  return [base*variation,(base*(.75+.15*a)-.015*d)*variation,(base*(.81+.02*a)+.13*d)*variation,1];
};
const mixColor=(a,b,t)=>a.map((v,i)=>lerp(v,b[i],t));
const moss=[.62,.97,.57,1],shade=[.37,.30,.39,1];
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
      const edge=smooth(Math.abs(t)),patch=.92+.08*Math.sin(x*.88+z*1.2)*Math.cos(z*.73-x*.60);
      const c=soil(x,.70-.46*edge,patch);
      return [[x,s.y,z],mixColor(c,[.58,.48,.49,1],edge*.19)];
    });
  }));
  return b;
}
// A continuous dark earth mass, rather than the outside faces of physics
// boxes. Keep the low skirt permanently visible; upper ridges open together.
function sideRows(side,upper){
  const bands=upper?[[cut,.015],[.77,.075],[1.06,.12],[1.35,.17],[1.67,.13],[2.02,.10],[2.37,.07],[2.76,-.10],[3.06,-.30],[3.02,.48],[2.47,1.15],[1.32,1.69],[cut-.13,2.15]]:
    [[-.08,-.015],[.12,.015],[cut,.015],[cut-.075,.52],[cut-.22,1.21],[cut-.55,2.2],[cut-.82,2.9]];
  return stations.map(x=>{
    const s=hollowSection(x),u=x-start;
    return bands.map(([h,w],i)=>{
      const f=smooth((h-cut)/1.7),ripple=.22*Math.sin(u*.81+side*.7)+.10*Math.sin(u*1.85+i*.59);
      const offset=w+f*ripple, rise=h<=cut?0:f*(.27*Math.sin(u*.68+side*.8)+.11*Math.cos(u*1.4));
      const seam=.95+.065*Math.sin(u*.68+side*.55),layer=.5+.5*Math.cos((h+.14*Math.sin(u*.82))*8.5);
      let c=soil(x,clamp(.24+h*.20,0,1),seam*(.87+.18*layer));
      if(i>=bands.length-4)c=mixColor(c,shade,smooth((offset-.32)/1.85)*.88);
      return [[x,s.y+h+rise,s.center+side*(s.width+offset)],c];
    });
  });
}
function sideShape(side,upper){const b=builder();ribbon(b,sideRows(side,upper),side<0);return b;}
// Rounded, deliberately asymmetric cross section. The shoulder stays clear
// of the actor up to head height, while the crown meets the actual roof.
const opening=[[-.88,-.16],[-.91,.48],[-.90,1.18],[-.85,1.66],[-.60,2.01],[-.21,2.19],[.17,2.23],[.51,2.10],[.78,1.79],[.92,1.35],[.94,.65],[.91,-.16]];
export function entranceGeometry(m,dir,interior=false){
  // A lower cliff mouth should be continuous with existing limestone
  // geology, not a tall sheet of turf plastered onto the cliff.
  if(!interior&&!Number.isFinite(m.treeX)){
    const {shell,dark}=mouthShapes(m),rows=[];
    for(let i=0;i<11;i++){
      const row=[];for(let j=0;j<7;j++){const k=i*7+j;row.push([shell.positions.slice(k*3,k*3+3),shell.colors.slice(k*4,k*4+4)]);}
      rows.push(row);
    }
    return {shell,rows,recess:dark,cliff:true};
  }
  const b=builder(),at=(u,y,z)=>[m.x-dir*u,m.y+y,m.z+z];
  const ground=(u,v)=>interior?-.12:terrainHeight(m.x-dir*u,m.z+v)-m.y-.10;
  const bankEnd=interior?-.33:-1.48;
  const rows=[]; // cross section progresses around the aperture
  for(let i=0;i<opening.length;i++){
    const [z,y]=opening[i],t=i/(opening.length-1),crown=Math.sin(t*Math.PI),edge=Math.abs(Math.cos(t*Math.PI)),sgn=z<0?-1:1;
    const sway=.09*Math.sin(i*.87+.45),front=interior?-.08:1.13+sway;
    const rimZ=z*(1.03+.04*Math.sin(i*1.38)),rimY=y+.04*Math.sin(i*1.17),
      wide=z*(1.45+.36*edge)+.16*Math.sin(t*Math.PI*2),outerY=y+(.47+.14*Math.sin(i*1.14))*crown-.18*edge,
      rearZ=z*(1.67+.10*Math.sin(i*.95)),rearY=ground(bankEnd,rearZ);
    let rowspec;
    if(interior){
      rowspec=[[-.70,z*.96,y*.98,.82,0],[-.32,z,y,.88,0],[front,rimZ,rimY,.99,0],
        [.02,wide,outerY,.92,0],[-.24,rearZ,Math.max(rearY,outerY*.80),.70,0]];
    }else{
      // No flat back plane. The bank rolls down and out into the existing
      // terrain, including the uphill cliff at the lower mouth.
      const shoulderU=.45+sway+.10*edge,bankU=-.37+sway*.5,backU=lerp(bankU,bankEnd,.55);
      const shoulderY=Math.max(ground(shoulderU,wide),outerY),bankY=Math.max(ground(bankU,wide),outerY+.13*crown),
        blendY=Math.max(ground(backU,rearZ),lerp(bankY,rearY,.64));
      rowspec=[[-.09,z*.98,y*.98,.49,0],[.48,z*.99,y,.66,0],[front,rimZ,rimY,.91,0],
        [.98+sway*.5,lerp(rimZ,wide,.48),lerp(rimY,shoulderY,.54),.97,.15],
        [shoulderU,wide,shoulderY,1,.42],[bankU,wide*1.05,bankY,.96,.72],
        [backU,rearZ,blendY,.93,.84],[bankEnd,rearZ*1.12,ground(bankEnd,rearZ*1.12),.92,.80]];
    }
    rows.push(rowspec.map(([u,v,h,light,cover],j)=>{
      if(i===0||i===opening.length-1){
        if(j<=2)h=Math.min(h,ground(u,v)-.06);
        else {v=sgn*(Math.abs(v)+.36+.40*(j/(rowspec.length-1)));h=ground(u,v)-.11;}
      }
      const pigment=soil(interior?m.x:start,clamp(.29+.20*h,0,1),light);
      const patch=.48+.48*Math.sin(i*.83+j*.77+.9)**2;
      const green=interior?0:cover*patch*.52*smooth((h-ground(u,v)+.25)/1.25);
      return [at(u,h,v),mixColor(pigment,moss,green)];
    }));
  }
  ribbon(b,rows,dir<0);
  return {shell:b,rows};
}
// A truly recessed shaded bore: bent rings, tapered sides and rounded end.
// Geometry follows the same passage clearance until the portal plane.
function tunnelRecess(m,dir){
  const b=builder(),rings=[[-.09,1,1,.61,0],[-.29,.91,.93,.43,.045],[-.48,.72,.78,.27,.10],[-.69,.44,.51,.14,.15]];
  const rows=rings.map(([u,w,h,t,shift])=>opening.map(([v,y])=>{
    const z=v*w+shift,p=[m.x-dir*u,m.y+y*h,m.z+z];return [p,[t*.75,t*.66,t*.74,1]];
  }));
  ribbon(b,rows,dir<0);
  const endRow=rows.at(-1),center=b.point([m.x+dir*.75,m.y+.55,m.z+.15],[.043,.037,.048,1],[.5,.5]);
  const n=b.positions.length/3-1-endRow.length;for(let i=0;i<endRow.length;i++)b.indices.push(center,n+i,n+(i+1)%endRow.length);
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
// Reuse the tapered root loft. Its ends are buried in soil or adjoining
// wood; cap the small exposed tips rather than leaving open section faces.
function bark(paths){
  const g=rootShape(paths);let base=0;
  for(const path of paths){
    for(let k=0;k<path.length;k++)for(let j=0;j<6;j++){
      const i=(base+k*6+j)*4,l=.92+.10*Math.sin(j*1.65+k*.72);
      g.colors[i]=Math.min(1,g.colors[i]*1.76*l);
      g.colors[i+1]*=1.69*l;g.colors[i+2]*=1.63*l;
    }
    for(let j=1;j<5;j++)g.indices.push(base,base+j+1,base+j,base+(path.length-1)*6,base+(path.length-1)*6+j,base+(path.length-1)*6+j+1);
    base+=path.length*6;
  }
  for(let i=0;i<g.indices.length;i+=3)[g.indices[i+1],g.indices[i+2]]=[g.indices[i+2],g.indices[i+1]];
  return g;
}
function sideRoots(side){
  const paths=[],runners=[];
  // A handful of root systems, rather than evenly spaced decorative ribs.
  for(const [x,r,bend] of side<0?[[163.6,.22,1],[166.15,.31,-1],[172.3,.25,1],[175.45,.17,-1]]:[[162.45,.20,1],[166.8,.28,1],[170.9,.23,-1],[174.1,.29,1]]){
    const p=(xx,h,offset,r)=>{const s=hollowSection(xx);return [xx,s.y+h,s.center+side*(s.width+offset),r];};
    const q=(dx,h,o,rr)=>p(clamp(x+dx*bend,start+.12,end-.12),h,o,rr);
    paths.push([q(-1.14,2.99,.50,r*.65),q(-.84,2.58,.06,r),q(-.50,2.02,.045,r*.88),q(-.04,1.49,.065,r*.79),
      q(.39,1.13,.025,r*.68),q(.86,.65,-.01,r*.50),q(1.23,.25,.035,r*.28),q(1.67,.03,.18,.012)]);
    paths.push([q(-.05,1.48,.06,r*.55),q(.34,1.36,.05,r*.43),q(.72,1.17,.085,r*.31),q(1.18,1.12,.15,r*.18),q(1.48,.86,.30,.009)]);
    paths.push([q(-.47,2.01,.06,r*.40),q(-.09,2.23,.08,r*.33),q(.51,2.29,.13,r*.19),q(.89,2.46,.32,.012)]);
    // Low little branches remain nestled in the wall/floor seam when the
    // camera opens the upper wall, without large chopped-off root ends.
    runners.push([q(.78,.09,.21,r*.44),q(1.06,.09,-.03,r*.42),q(1.49,.065,-.17,r*.26),q(1.90,.018,-.26,.012),q(2.14,-.015,-.20,.005)]);
  }
  return {upper:bark(paths),lower:bark(runners)};
}
// Sample the actual triangles, not an independent guessed root arc.
// Both root contacts and moss patches are seated on this exact surface.
function bankPoint(rows,i,j){
  i=clamp(i/11*(rows.length-1),0,rows.length-1);j=clamp(j/7*(rows[0].length-1),0,rows[0].length-1);
  const a=Math.min(rows.length-2,Math.floor(i)),b=Math.min(rows[0].length-2,Math.floor(j)),u=i-a,v=j-b,
    p=rows[a][b][0],q=rows[a+1][b][0],r=rows[a+1][b+1][0],t=rows[a][b+1][0];
  return p.map((x,k)=>u>=v?x+(q[k]-x)*u+(r[k]-q[k])*v:x+(t[k]-x)*v+(r[k]-t[k])*u);
}
function bankRoot(rows,knots){
  return knots.map(([i,j,r,lift=0])=>{
    const p=bankPoint(rows,i,j),a=bankPoint(rows,i-.04,j),b=bankPoint(rows,i+.04,j),
      c=bankPoint(rows,i,j-.04),d=bankPoint(rows,i,j+.04),u=b.map((x,k)=>x-a[k]),v=d.map((x,k)=>x-c[k]);
    let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    if(n[1]<0)n=n.map(x=>-x);
    const len=Math.hypot(...n)||1;
    return [...p.map((x,k)=>x+n[k]/len*r*(.20+lift)),r];
  });
}
function exteriorRoots(m,dir,rows){
  const paths=[];
  for(const side of [-1,1]){
    const idx=a=>side<0?a:11-a,t=side<0?1:.84;
    const root=knots=>bankRoot(rows,knots.map(([i,j,r,lift])=>[idx(i),j,r*t,lift]));
    // Broad roots loop out from under the turf then branch and taper to
    // soil. The shape hugs the bank at every sample, never bridges air.
    paths.push(root([[4.8,6.75,.07,-.65],[4.5,5.85,.20],[4.05,5.1,.24],[3.45,4.45,.23],
      [2.85,4.15,.22],[2.2,3.80,.18],[1.55,3.72,.14],[.86,4.6,.079],[.10,4.93,.012,-.85]]));
    paths.push(root([[3.45,4.45,.16],[3.0,5.1,.15],[2.5,5.75,.12],[1.76,6.27,.07],[.62,6.72,.033],[.12,6.95,.008,-.85]]));
    paths.push(root([[2.2,3.8,.12],[1.72,3.30,.10],[1.30,3.05,.063],[.34,2.95,.009,-.85]]));
  }
  // One crooked crown root helps the mouth read as an eroded tree
  // hollow, not an earthen tunnel with two decorative pillars.
  if(Number.isFinite(m.treeX))paths.push(bankRoot(rows,[
    [4.25,5.7,.075,-.60],[4.65,4.88,.19,.15],[5.48,3.96,.22,.20],
    [6.31,3.55,.19,.28],[7.0,3.40,.15,.22],[7.74,3.50,.12,.15],
    [8.53,3.73,.09],[9.51,4.36,.047],[10.72,5.10,.012,-.60]
  ]));
  const ground=(x,z)=>terrainHeight(x,z);
  if(Number.isFinite(m.treeX)){
    const tx=m.treeX,tz=m.treeZ,ty=ground(tx,tz),end=bankPoint(rows,4.6,6.95),
      path=[[tx,ty+.21,tz,.31]];
    for(const [t,r,offset] of [[.22,.24,.03],[.43,.18,.12],[.64,.14,-.06],[.83,.11,-.10]]){
      const x=lerp(tx,end[0],t),z=lerp(tz,end[2],t)+offset;path.push([x,ground(x,z)+r*.20,z,r]);
    }
    path.push([end[0],end[1]-.06,end[2],.045]);paths.push(path);
    const [x,y,z,r]=path[2];paths.push([[x,y,z,r*.61],[x-.27,ground(x-.27,z-.26)+.04,z-.26,.08],[x-.49,ground(x-.49,z-.45)-.02,z-.45,.014]]);
  }else{
    for(const i of [4.5,6.6]){
      const p=bankPoint(rows,i,6.86),q=bankPoint(rows,i+.23,7);
      const x=q[0]+dir*.28,z=q[2]-.09;
      paths.push([[x,ground(x,z)-.11,z,.10],[q[0],q[1]+.04,q[2],.14],[p[0],p[1]+.035,p[2],.11],
        ...bankRoot(rows,[[i-.1,6.1,.11],[i-.18,5.75,.08]])]);
    }
  }
  return bark(paths);
}
// Large contiguous turf clusters, seated directly on the same bank mesh.
// No second terrain, transparent cards, or simulated vegetation.
function patchMoss(rows,pockets,palettes,displace){
  const b=builder();
  for(const [i,j,ri,rj] of pockets){
    for(let k=0;k<5;k++){
      const angle=k*2.4,ii=i+Math.cos(angle)*ri*(k?.48:0),jj=j+Math.sin(angle)*rj*(k?.46:0),rad=k?.39:.59;
      const n=b.positions.length/3,col=palettes[k%palettes.length],point=(u,v,offset,c)=>{
        const p=bankPoint(rows,u,v);displace(p,offset);b.point(p,c,[0,0]);
      };
      point(ii,jj,.035,col);
      for(let t=0;t<10;t++){const a=t*Math.PI/5;point(ii+Math.cos(a)*ri*rad*(.89+.11*Math.cos(3*a+k)),jj+Math.sin(a)*rj*rad,.027,mixColor(col,palettes[0],.3));}
      for(let t=0;t<10;t++)b.indices.push(n,n+1+t,n+1+(t+1)%10);
    }
  }
  return b;
}
export function bankMoss(rows){
  const cover=builder(),n=20,k=9;
  // Keep the soil mouth exposed; crown turf flows over the high shoulder
  // and rolls down to the original ground. Sample the shell closely so the
  // green cap does not turn into a separate floating grass card.
  const turfRows=[];
  for(let i=0;i<=n;i++){
    const u=lerp(2.7,8.4,i/n),edge=Math.sin(i/n*Math.PI),front=5.65-.99*edge+.22*Math.sin(i*.94)+.12*Math.cos(i*1.64);
    const row=[];
    for(let j=0;j<=k;j++){
      const v=lerp(front,7,j/k),p=bankPoint(rows,u,v),t=smooth(j/k),variation=.94+.07*Math.sin(u*2.2+v*.71)*Math.cos(v*2.2);
      p[1]+=.018+.017*edge;
      const c=mixColor([.43,.72,.35,1],[.56,.84,.40,1],t).map((c,i)=>i===3?1:c*variation);
      row.push([p,c]);
    }
    turfRows.push(row);
  }
  ribbon(cover,turfRows,true);
  const clusters=patchMoss(rows,[[4.9,5.6,1.12,1.05],[6.25,5.65,.95,.95],[3.65,5.95,.86,.77],[7.55,5.9,.82,.85],
    [5.7,4.85,.83,.66],[2.7,6.15,.53,.60],[8.2,6.2,.53,.56]],
    [[.31,.62,.35,1],[.40,.72,.38,1],[.49,.79,.40,1],[.39,.71,.41,1]],(p,d)=>p[1]+=d+.025);
  return combine(cover,clusters);
}
function wallMoss(side){
  // Patchy darker growth around damp root contacts, principally within
  // reach of either doorway. Project onto the already sculpted wall.
  return patchMoss(sideRows(side,true),side<0?[[1.55,1.12,.53,.48],[3.4,.74,.40,.35],[9.32,.93,.56,.44]]:
    [[1.22,.67,.50,.45],[4.8,.72,.35,.30],[8.7,1.05,.50,.47],[10.14,.65,.42,.34]],
    [[.25,.43,.28,1],[.37,.58,.37,1],[.47,.64,.37,1]],(p,d)=>p[2]-=side*d);
}
// Share the painted terrain mask; the mouth sits in the forest rather
// than on a floating ground patch. No authoritative terrain changes.
export function paintHollowApproaches(painted,hollow){
  if(!hollow)return painted;
  const step=terrainExtent*2/dirtMaskSize,index=v=>Math.max(0,Math.min(dirtMaskSize-1,Math.floor((v+terrainExtent)/step)));
  for(const [m,dir] of [[hollow.upper,1],[hollow.lower,-1]]){
    for(let j=index(m.z-2.2);j<=index(m.z+2.2);j++)for(let i=index(m.x-2.9);i<=index(m.x+2.9);i++){
      const u=((i+.5)*step-terrainExtent-m.x)*dir,v=(j+.5)*step-terrainExtent-m.z;
      const d=Math.hypot((u+.64)/1.95,v/1.38)+.085*Math.sin(u*3.1+v*3.3),amount=.86*(1-smooth((d-.53)/.48));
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
  const b=builder();
  // Pockets near the two entrances, and a few small damp clusters at root
  // contacts. Irregular rounded cushions, not isolated full-size blobs.
  const pockets=[[162.35,1.02,.76,.48],[164.06,1.75,.78,.52],[166.4,-1.09,.82,.41],
    [169.8,2.13,.64,.40],[173.54,-1.73,.68,.35],[175.0,-1.12,.74,.43],[176.2,.78,.67,.36]];
  for(const [x,z,w,d] of pockets){
    for(let k=0;k<8;k++){
      const a=k*2.4,rx=w*(k?.13+.04*(k%3):.28),rz=d*(k?.25+.035*(k%4):.47),X=x+Math.cos(a)*w*.34,Z=z+Math.sin(a)*d*.30;
      const section=hollowSection(X);if(Math.abs(Z-section.center)+rz>section.width-.03)continue;
      const color=[[.20,.44,.26,1],[.32,.57,.34,1],[.46,.65,.34,1],[.53,.71,.40,1]][k%4],n=b.positions.length/3;
      b.point([X,section.y+.038,Z],color,[.5,.5]);
      for(let i=0;i<10;i++){
        const a=i*Math.PI/5,xx=X+Math.cos(a)*rx*(.85+.15*Math.cos(a*3+k)),zz=Z+Math.sin(a)*rz;
        b.point([xx,hollowSection(xx).y+.013,zz],color.map((v,i)=>i===3?v:v*.79),[0,0]);
      }
      for(let i=0;i<10;i++)b.indices.push(n,n+1+i,n+1+(i+1)%10);
    }
  }
  return b;
}
function earthFragments(){
  const rows=[];
  for(const [x,side,n] of [[162.8,1,3],[164.7,-1,4],[167.2,1,5],[171.6,-1,4],[175.25,1,3]]){
    for(let i=0;i<n;i++){
      const X=x+(i-1.7)*.17,s=hollowSection(X),Z=s.center+side*(s.width-.13-.09*Math.sin(i*2.4)**2);
      const size=.12+.11*Math.sin(i*2.1+x)**2,shape=i%2?"slab":"round",g=rockGeometry[shape],
        points=rockWorldVertices({x:X,z:Z,scale:[size*1.4,size*.63,size],rotation:[0,i*1.7,0],shape,burial:.36},s.y);
      rows.push({positions:points.flatMap(p=>[p.x,p.y,p.z]),indices:g.indices,colors:points.flatMap(()=>[.64,.60,.62,1]),uvs:points.flatMap(p=>[p.x*.38,p.z*.38])});
    }
  }
  return combine(...rows);
}
export function createHollowView(scene,hollow,dirtTexture,layout,cliffTexture){
  const B=BABYLON,root=new B.TransformNode("root hollow",scene),entrance=new B.TransformNode("root hollow mouths",scene),floors=new Set(),groups=[],mouths=[],vistas=[];
  root.setEnabled(false);entrance.setEnabled(false);
  if(!hollow)return {root,entrance,isFloor:()=>false,setSpace(){},cutaway(){},exteriorCutaway(){},visible:()=>true};
  function material(name,texture=null){
    const m=new B.StandardMaterial(name,scene);m.diffuseColor.set(1,1,1);m.diffuseTexture=texture;m.specularColor.set(.045,.038,.035);m.backFaceCulling=false;opaqueCutaway(m);return m;
  }
  const earth=material("root hollow earth",dirtTexture),wood=material("root hollow bark"),cliff=material("root hollow exposed cliff",cliffTexture);
  earth.emissiveColor.set(.018,.014,.023);
  function mesh(name,geo,mat,parent,pick=false){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(geo.positions,geo.indices,normals);
    Object.assign(data,{positions:geo.positions,indices:geo.indices,normals,colors:geo.colors,uvs:geo.uvs});data.applyToMesh(m);
    m.material=mat;m.parent=parent;m.isPickable=pick;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  for(const [name,m,dir] of [["upper",hollow.upper,1],["lower",hollow.lower,-1]]){
    const hs=hollow.outdoor.filter(h=>h.id.startsWith("hollow:"+name+":"));
    const bank=entranceGeometry(m,dir),surface=bank.cliff?cliff:earth,shell=mesh(name+" sculpted earthen bank",bank.shell,surface,entrance),
      rootGeo=exteriorRoots(m,dir,bank.rows),
      roots=mesh(name+" branching grounded roots and turf",bank.cliff?rootGeo:combine(rootGeo,bankMoss(bank.rows)),wood,entrance);
    const recess=mesh(name+" shaded curved bore",bank.recess??tunnelRecess(m,dir),surface,entrance);recess.metadata={noShadow:true};
    mouths.push({m,hs,meshes:[shell,roots,recess],amount:0,target:0});
  }
  let built=false;
  function build(){
    if(built)return;built=true;
    floors.add(mesh("root hollow physical floor",hollowFloorShape(),earth,root,true));
    const lowEarth=[],lowDetails=[organicDebris(),mossCushions(),earthFragments()];
    for(const side of [-1,1]){
      lowEarth.push(sideShape(side,false));
      const upper=mesh("continuous earth wall "+side,sideShape(side,true),earth,root);
      const systems=sideRoots(side),roots=mesh("branching embedded oak roots and moss "+side,combine(systems.upper,wallMoss(side)),wood,root);
      lowDetails.push(systems.lower);
      groups.push({hs:hollow.interior.filter(h=>h.face===side),meshes:[upper,roots],amount:0,target:0,side});
    }
    mesh("continuous soil apron",combine(...lowEarth),earth,root);
    mesh("root runners, litter, stones and moss",combine(...lowDetails),wood,root);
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
        float w=mix(.87,.12,smoothstep(1.65,2.23,h));
        if(h<-.05||h>2.23||abs(hit.z)>w)discard;
        gl_FragColor=vec4(vc.rgb*tint,1.);
      }
    `;
    for(const [name,x,m,dir] of [["upper",start,hollow.upper,-1],["lower",end,hollow.lower,1]]){
      const y=hollowSection(x).y,local={x,z:0,y},mat=new B.ShaderMaterial(name+" real woodland vista",scene,{vertex:"hollowVista",fragment:"hollowVista"},{attributes:["position","color"],uniforms:["world","worldViewProjection","eye","tint","aperture"]});
      mat.backFaceCulling=false;mat.setVector3("aperture",new B.Vector3(x,y,dir));
      const eye=new B.Vector3(x-dir*3,y+2,0),tint=new B.Vector3(.9,.9,.82);mat.setVector3("eye",eye);mat.setVector3("tint",tint);
      mesh(name+" woodland beyond opening",caveVista(layout,m,{origin:x+dir*.65,base:y+.025,direction:dir}),mat,root,false);
      const shell=mesh(name+" sculpted root vestibule",entranceGeometry(local,dir,true).shell,earth,root);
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
      for(const g of groups){
        const blocks=g.hs.some(h=>hullObstructsBody(h,eye,actor));
        fade(g,Number(blocks),dt);
      }
      for(const v of vistas){v.eye.set(eye.x,eye.y,eye.z);v.tint.set(.13+.87*day,.16+.84*day,.22+.78*day);v.mat.setVector3("eye",v.eye);v.mat.setVector3("tint",v.tint);}
    },
    exteriorCutaway(eye,actor,dt){
      if(!actor)return;
      for(const g of mouths)fade(g,Number(Math.hypot(actor.x-g.m.x,actor.z-g.m.z)<3.6&&g.hs.some(h=>hullObstructsBody(h,eye,actor))),dt);
    },
    visible(h,y){if(!h.render)return false;const g=[...groups,...mouths].find(g=>g.hs.includes(h));return !g||g.amount<.58||y<=hollowSection(h.x).y+cut+.04;}
  };
}
