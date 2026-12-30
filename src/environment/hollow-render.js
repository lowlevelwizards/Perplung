import {hollowSpace,forestSpace,hollowOrigin,hollowLength,hollowSections,hollowSection} from "../game/spaces.js";
import {builder,rootShape,caveCutawayTarget,caveSideCoverage,foregroundWallAmount,passageFloorSeal} from "./cave-shape.js";
import {occlusionRanges,playerObstructed} from "./cutaway.js";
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
const shade=[.24,.19,.27,1];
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
  const bands=upper?[[cut,.015],[.77,.075],[1.06,.13],[1.39,.18],[1.76,.18],[2.05,.12],[2.34,-.05],[2.57,-.26],[2.82,-.49],[2.92,.20],[2.70,.78],[1.76,1.39],[cut-.10,1.98]]:
    [[-.10,-.08],[.10,.005],[cut,.015],[cut-.035,.48],[cut-.14,1.04],[cut-.33,1.78],[cut-.64,2.45],[cut-.96,3.05]];
  return stations.map(x=>{
    const s=hollowSection(x),u=x-start;
    return bands.map(([h,w],i)=>{
      const f=smooth((h-cut)/1.7),ripple=.22*Math.sin(u*.81+side*.7)+.10*Math.sin(u*1.85+i*.59);
      const offset=w+f*ripple, rise=h<=cut?0:f*(.27*Math.sin(u*.68+side*.8)+.11*Math.cos(u*1.4));
      const seam=.95+.065*Math.sin(u*.68+side*.55),layer=.5+.5*Math.cos((h+.14*Math.sin(u*.82))*8.5);
      let c=soil(x,clamp(.24+h*.20,0,1),seam*(.87+.18*layer));
      if(i>=bands.length-4)c=mixColor(c,shade,smooth((offset-.20)/1.80)*.93);
      return [[x,s.y+h+rise,s.center+side*(s.width+offset)],c];
    });
  });
}
function sideShape(side,upper){const b=builder();ribbon(b,sideRows(side,upper),side<0);return b;}
export function hollowVaultShape(){
  const b=builder(),left=sideRows(-1,true),right=sideRows(1,true);
  ribbon(b,stations.map((x,i)=>{
    const a=left[i][8][0],c=right[i][8][0],s=hollowSection(x);
    return Array.from({length:9},(_,j)=>{
      const t=j/8,h=Math.sin(t*Math.PI),z=lerp(a[2],c[2],t),
        y=lerp(a[1],c[1],t)+h*(.23+.12*Math.sin((x-start)*.52));
      return [[x,y,z],mixColor(soil(x,.52,.80),shade,.10+.12*h)];
    });
  }),true);return b;
}
// The outer mantle, lip and bore share an actual aperture. Grounded
// shell vertices are sampled from the same heightfield and terrain material
// as the surrounding world. No separate turf sheet or dark facade.
const opening=[[-.88,-.16],[-.88,.40],[-.85,.88],[-.79,1.39],[-.66,1.78],[-.40,1.98],[-.06,2.13],[.39,2.04],[.70,1.79],[.86,1.28],[.90,.52],[.89,-.15]];
const outerProfile=[0,.12,.27,.45,.63,.82,1];
const arcHint=(i,inside=false)=>{const a=opening[i],b=opening[i+1],v=[0,(b[1]-a[1])*.18+Math.abs(b[0]-a[0]),(a[0]+b[0])*.55];return inside?v.map(x=>-x):v;};
// Babylon's left handed normals oppose the usual cross product. Orient
// the faces against the intended surface instead of relying on which end
// of the passage the player approaches from.
function facingQuad(b,a,c,d,e,hint){
  const p=b.positions,dx=p[c*3]-p[a*3],dy=p[c*3+1]-p[a*3+1],dz=p[c*3+2]-p[a*3+2],
    ex=p[e*3]-p[a*3],ey=p[e*3+1]-p[a*3+1],ez=p[e*3+2]-p[a*3+2];
  const dot=(dz*ey-dy*ez)*hint[0]+(dx*ez-dz*ex)*hint[1]+(dy*ex-dx*ey)*hint[2];
  b.quad(a,c,d,e,dot<0);
}
function loft(rows,hint,terrainUV=false){
  const b=builder(),n=rows[0].length;
  for(const row of rows)for(const [p,c] of row)b.point(p,c,terrainUV?[(p[0]+100)/200,(p[2]+100)/200]:[p[2]*.27+p[0]*.14,p[1]*.28]);
  for(let i=0;i<rows.length-1;i++)for(let j=0;j<n-1;j++){
    const a=i*n+j,c=a+n;facingQuad(b,a,c,c+1,a+1,hint(i,j));
  }
  return b;
}
function localOpening(m,dir,i,depth,scale=1,raise=0){
  const [z,y]=opening[i];
  return [m.x-dir*depth,m.y+y*scale+raise,m.z+z*scale];
}
export function entranceGeometry(m,dir,interior=false){
  const cliff=!interior&&!Number.isFinite(m.treeX),outer=[],throat=[];
  const ground=(x,z)=>terrainHeight(x,z)-.13;
  // The upper bank spreads toward the real tree base across a low soil
  // shoulder. The lower bank rolls into the existing escarpment.
  const rear=cliff?-2.1:-Math.max(2.5,Math.min(3.85,(m.treeX-m.x)*dir+.15));
  const treeShift=cliff?0:clamp(m.treeZ-m.z,-1.6,1.6);
  for(let i=0;i<opening.length;i++){
    const [v,h0]=opening[i],h=h0,t=i/(opening.length-1),crown=Math.sin(t*Math.PI),foot=i===0||i===opening.length-1,
      front=interior?-.04:1.07+.15*Math.sin(i*.93+.4),lip=localOpening(m,dir,i,front),
      spread=cliff?2.12:2.34;
    if(interior){
      // Short continuously lined vestibule outside the chart. The inner
      // row is exactly the passage boundary, not a separate floating arch.
      throat.push([0,.34,.70,1.12].map(u=>{
        const p=localOpening(m,dir,i,-u,1.16+.025*u);
        return [p,soil(m.x,.30+h*.20,.88+.09*u)];
      }));
      continue;
    }
    lip[1]=foot?ground(lip[0],lip[2]):lip[1];
    const row=outerProfile.map((f,j)=>{
      if(!j)return [lip,[.96,.95,.93,1]];
      const u=lerp(front,rear,f),x=m.x-dir*u,
        z=m.z+v*(1+(spread-1)*Math.sin(f*Math.PI*.78))+(cliff?0:Math.sign(v)*(.72*(foot?1:Math.max(0,1-h/.9)))*Math.sin(f*Math.PI))+treeShift*smooth(f)*.70,
        g=ground(x,z),rise=(h+(.33+.14*Math.sin(i*1.31))*crown)*(1-smooth((f-.17)/.83)),
        // The cliff rises behind this opening, so terminate against that
        // exact surface rather than extruding a taller independent slab.
        y=foot||j===outerProfile.length-1?g:Math.max(g,m.y+rise+.16*crown*Math.sin(f*Math.PI));
      return [[x,y,z],[.96+.04*crown,.95+.045*crown,.94+.045*crown,1]];
    });
    outer.push(row);
    throat.push([front,.48,-.12,-.52].map((u,j)=>{
      const p=localOpening(m,dir,i,u,[1,.99,.94,.80][j]);
      if(foot)p[1]=ground(p[0],p[2]);
      const c=cliff?[.95,.90,.84,1]:soil(start,.25+h*.15);
      return [p,c.map((v,k)=>k===3?v:v*[.93,.80,.58,.32][j])];
    }));
  }
  if(interior){
    const cap=throat.map((row,i)=>{
      const p=row[0][0],t=i/(opening.length-1),z=p[2],h=p[1]-m.y;
      return [[p,soil(m.x,.38,.87)],[[p[0]-dir*.19,m.y+h+.25*Math.sin(t*Math.PI),m.z+(z-m.z)*1.43],soil(m.x,.48,.86)],
        [[p[0]-dir*.44,m.y+h+.42*Math.sin(t*Math.PI),m.z+(z-m.z)*1.87],soil(m.x,.32,.72)]];
    });
    return {shell:combine(loft(throat,i=>arcHint(i,true)),loft(cap,()=>[dir,0,0])),rows:throat};
  }
  const shell=loft(outer,(i,j)=>{const n=arcHint(i);return [-dir*(j===0?.95:.05),Math.max(.40,n[1]),n[2]];},true),
    recess=loft(throat,i=>arcHint(i,true));
  // Close the far aperture with a rounded, underlit bore. It is safely
  // beyond the portal, while the surrounding lip remains normally lit.
  const center=recess.point([m.x+dir*.71,m.y+.80,m.z+.06],[.15,.135,.16,1],[.5,.5]),n=throat[0].length;
  for(let i=0;i<opening.length;i++){const a=i*n+n-1,c=((i+1)%opening.length)*n+n-1;recess.indices.push(center,a,c);}
  // Retain a solid curved end below the terrain surface even when the
  // receding bore crosses a steep terrain triangle.
  const base=recess.point([m.x+dir*.52,m.y-.42,m.z],[.12,.11,.12,1],[.5,.0]);
  recess.indices.push(center,n-1,base,center,base,(opening.length-1)*n+n-1);
  return {shell,rows:outer,recess,cliff};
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
  // Smooth a small number of authored control points into broad continuous
  // roots; the six-sided tube keeps its chunky silhouette. Clamp curved
  // segments at their endpoints so no loop or unsupported tip is created.
  paths=paths.map(path=>{
    const out=[path[0]];
    for(let i=1;i<path.length;i++){
      const a=path[Math.max(0,i-2)],b=path[i-1],c=path[i],d=path[Math.min(path.length-1,i+1)],n=Math.min(4,Math.max(1,Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1],c[2]-b[2])/.42)));
      for(let j=1;j<=n;j++){
        const t=j/n,f=t*t,k=t*f;
        out.push(b.map((v,q)=>q===3?lerp(v,c[q],smooth(t)):.5*((2*v)+(-a[q]+c[q])*t+(2*a[q]-5*v+4*c[q]-d[q])*f+(-a[q]+3*v-3*c[q]+d[q])*k)));
      }
    }
    return out;
  });
  const g=rootShape(paths);let base=0;
  // rootShape's six-sided ring winds the opposite direction of the
  // rock loft; correct the tube winding before adding outward caps.
  for(let i=0;i<g.indices.length;i+=3)[g.indices[i+1],g.indices[i+2]]=[g.indices[i+2],g.indices[i+1]];
  for(const path of paths){
    for(let k=0;k<path.length;k++)for(let j=0;j<6;j++){
      const i=(base+k*6+j)*4,l=.84+.14*Math.sin(j*1.65+k*.72);
      g.colors[i]=Math.min(1,.84*l);g.colors[i+1]=.51*l;g.colors[i+2]=.32*l;
    }
    for(let j=1;j<5;j++)g.indices.push(base,base+j,base+j+1,base+(path.length-1)*6,base+(path.length-1)*6+j+1,base+(path.length-1)*6+j);
    base+=path.length*6;
  }
  return g;
}
function sideRoots(side){
  const paths=[],runners=[],wall=sideRows(side,true);
  function wallContact(x,height){
    let i=1;while(i<stations.length-1&&stations[i]<x)i++;
    const t=clamp((x-stations[i-1])/(stations[i]-stations[i-1]),0,1),
      at=j=>wall[i-1][j][0].map((v,k)=>lerp(v,wall[i][j][0][k],t)),y=hollowSection(x).y+height;
    if(height<=cut)return [x,y,hollowSection(x).center+side*(hollowSection(x).width+.015)];
    let j=1;while(j<8&&at(j)[1]<y)j++;
    const a=at(j-1),b=at(j),f=clamp((y-a[1])/Math.max(.001,b[1]-a[1]),0,1);
    return a.map((v,k)=>lerp(v,b[k],f));
  }
  // A handful of root systems, rather than evenly spaced decorative ribs.
  for(const [x,r,bend] of side<0?[[163.6,.22,1],[166.15,.31,-1],[172.3,.25,1],[175.45,.17,-1]]:[[162.45,.20,1],[166.8,.28,1],[170.9,.23,-1],[174.1,.29,1]]){
    const p=(xx,h,offset,r)=>{
      const s=hollowSection(xx);
      if(h<=.25)return [xx,s.y+h,s.center+side*(s.width+offset),r];
      const contact=wallContact(xx,h);
      // Half of each root is embedded in the actual inner surface. The
      // ends taper into the earth, without disconnected sharp root caps.
      return [xx,contact[1],contact[2]+side*(offset*.36-r*.12),r];
    };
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
    const sign=i<5.5?-1:1;
    if(n[1]+n[2]*sign*.8<0)n=n.map(x=>-x);
    const len=Math.hypot(...n)||1,offset=r*(.28+lift*.55);
    return [...p.map((x,k)=>x+n[k]/len*offset),r];
  });
}
function exteriorRoots(m,dir,rows){
  const paths=[],ground=(x,z)=>terrainHeight(x,z);
  if(Number.isFinite(m.treeX)){
    // Two actual buttress roots begin inside the living trunk, spread
    // across the bank and taper into the soil on opposite sides.
    const tx=m.treeX,tz=m.treeZ,ty=ground(tx,tz);
    for(const side of [-1,1]){
      const L=i=>side<0?i:11-i;
      const branch=bankRoot(rows,[[L(4.9),6.1,.27,.16],[L(4.55),4.35,.26,.25],[L(4.05),2.65,.24,.33],
        [L(3.25),.55,.22,.35],[L(2.23),.65,.18,.30],[L(1.27),1.45,.11,.23],[L(.35),4.2,.018,-.75]]);
      const first=branch[0],bridge=[];
      // Connect to the true oak rather than making a free-standing crown.
      for(const [t,r] of [[0,.35],[.25,.30],[.52,.27],[.77,.26]]){
        const x=lerp(tx,first[0],t),z=lerp(tz+side*.24,first[2],t),
          y=lerp(ty+.22,first[1],smooth(t));
        bridge.push([x,Math.max(ground(x,z)-r*.12,y),z,r]);
      }
      paths.push([...bridge,...branch]);
      paths.push(bankRoot(rows,[[L(4.55),4.35,.16,.28],[L(3.5),4.7,.13,.22],[L(2.6),5.5,.08,.20],[L(1.2),6.35,.055,.12],[L(.25),6.9,.012,-.75]]));
    }
  }else{
    // Roots run down the actual rocky shoulder, not across the doorway.
    paths.push(bankRoot(rows,[[4.6,5.0,.14,-.75],[3.85,4.4,.21,.20],[3.15,3.45,.18,.28],[2.65,2.4,.13,.28],[1.62,2.6,.075,.02],[.34,4.7,.009,-.75]]));
    paths.push(bankRoot(rows,[[7.9,5.2,.13,-.75],[8.6,4.45,.17,.15],[8.85,3.55,.15,.24],[9.6,2.8,.08,.12],[10.65,4.1,.008,-.7]]));
  }
  return bark(paths);
}
function patchMoss(rows,pockets,palettes,displace,normal){
  const b=builder();
  for(const [i,j,ri,rj] of pockets)for(let k=0;k<4;k++){
    const angle=k*2.4,ii=i+Math.cos(angle)*ri*(k?.45:0),jj=j+Math.sin(angle)*rj*(k?.42:0),rad=k?.37:.58;
    const n=b.positions.length/3,col=palettes[k%palettes.length],point=(u,v,offset,c)=>{
      const p=bankPoint(rows,u,v);displace(p,offset);b.point(p,c,[0,0]);
    };
    point(ii,jj,.025,col);
    for(let t=0;t<9;t++){const a=t*Math.PI*2/9;point(ii+Math.cos(a)*ri*rad*(.90+.10*Math.cos(3*a+k)),jj+Math.sin(a)*rj*rad,.016,mixColor(col,palettes[0],.3));}
    for(let t=0;t<9;t++){
      const a=n+1+t,c=n+1+(t+1)%9,p=b.positions,dx=p[a*3]-p[n*3],dy=p[a*3+1]-p[n*3+1],dz=p[a*3+2]-p[n*3+2],ex=p[c*3]-p[n*3],ey=p[c*3+1]-p[n*3+1],ez=p[c*3+2]-p[n*3+2];
      const dot=(dz*ey-dy*ez)*normal[0]+(dx*ez-dz*ex)*normal[1]+(dy*ex-dx*ey)*normal[2];
      b.indices.push(n,dot<0?c:a,dot<0?a:c);
    }
  }
  return b;
}
function wallMoss(side){
  // Patchy darker growth around damp root contacts, principally within
  // reach of either doorway. Project onto the already sculpted wall.
  return patchMoss(sideRows(side,true),side<0?[[1.55,1.12,.53,.48],[3.4,.74,.40,.35],[9.32,.93,.56,.44]]:
    [[1.22,.67,.50,.45],[4.8,.72,.35,.30],[8.7,1.05,.50,.47],[10.14,.65,.42,.34]],
    [[.29,.46,.32,1],[.39,.57,.37,1],[.49,.64,.40,1]],(p,d)=>p[2]-=side*d,[0,0,-side]);
}
// Share the painted terrain mask; the mouth sits in the forest rather
// than on a floating ground patch. No authoritative terrain changes.
export function paintHollowApproaches(painted,hollow){
  if(!hollow)return painted;
  const step=terrainExtent*2/dirtMaskSize,index=v=>Math.max(0,Math.min(dirtMaskSize-1,Math.floor((v+terrainExtent)/step)));
  for(const [m,dir] of [[hollow.upper,1],[hollow.lower,-1]]){
    for(let j=index(m.z-2.8);j<=index(m.z+2.8);j++)for(let i=index(m.x-3.1);i<=index(m.x+3.1);i++){
      const u=((i+.5)*step-terrainExtent-m.x)*dir,v=(j+.5)*step-terrainExtent-m.z;
      const d=Math.hypot((u+.65)/1.96,v/1.47)+.07*Math.sin(u*3.1+v*3.3),amount=.94*(1-smooth((d-.53)/.48)),k=j*dirtMaskSize+i;
      const rock=dir===-1?(1-smooth((Math.hypot((u-1.12)/2.25,v/2.45)-.55)/.44))*.99:0;
      painted.dirt[k]=Math.max(painted.dirt[k],Math.round(255*Math.max(amount,rock)));
      if(dir===-1)painted.rock[k]=Math.min(painted.dirt[k],Math.max(painted.rock[k],Math.round(rock*255)));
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
export function createHollowView(scene,hollow,dirtTexture,layout,cliffTexture,terrainBankMaterial){
  const B=BABYLON,root=new B.TransformNode("root hollow",scene),entrance=new B.TransformNode("root hollow mouths",scene),floors=new Set(),groups=[],mouths=[],vistas=[];
  root.setEnabled(false);entrance.setEnabled(false);
  if(!hollow)return {root,entrance,isFloor:()=>false,setSpace(){},cutaway(){},exteriorCutaway(){},visible:()=>true};
  function material(name,texture=null){
    const m=new B.StandardMaterial(name,scene);m.diffuseColor.set(1,1,1);m.diffuseTexture=texture;m.specularColor.set(.045,.038,.035);m.backFaceCulling=false;opaqueCutaway(m);return m;
  }
  const earth=material("root hollow earth",dirtTexture),wood=material("root hollow bark"),cliff=material("root hollow recessed rock",cliffTexture);

  earth.emissiveColor.set(.018,.014,.023);wood.emissiveColor.set(.025,.016,.020);
  function mesh(name,geo,mat,parent,pick=false){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(geo.positions,geo.indices,normals);
    Object.assign(data,{positions:geo.positions,indices:geo.indices,normals,colors:geo.colors,uvs:geo.uvs});data.applyToMesh(m);
    m.material=mat;m.parent=parent;m.isPickable=pick;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  for(const [name,m,dir] of [["upper",hollow.upper,1],["lower",hollow.lower,-1]]){
    const hs=hollow.outdoor.filter(h=>h.id.startsWith("hollow:"+name+":"));
    const bank=entranceGeometry(m,dir),surface=bank.cliff?cliff:earth,bankMaterial=terrainBankMaterial?.(bank.cliff?2:1)??surface;
    if(bankMaterial!==surface)opaqueCutaway(bankMaterial);
    const shell=mesh(name+" terrain-matched bank",bank.shell,bankMaterial,entrance),
      rootGeo=exteriorRoots(m,dir,bank.rows),roots=mesh(name+" embedded buttress roots",rootGeo,wood,entrance),
      recess=mesh(name+" shaded curved bore",bank.recess,surface,entrance);
    recess.metadata={noShadow:true};
    const geo=[bank.shell,rootGeo,bank.recess],probes=geo.flatMap(g=>occlusionRanges(g.positions,g.indices,[[0,g.indices.length]]));
    mouths.push({m,hs,meshes:[shell,roots,recess],probes,amount:0,target:0,scan:0,hold:0});
  }
  let built=false;
  function build(){
    if(built)return;built=true;
    floors.add(mesh("root hollow physical floor",hollowFloorShape(),earth,root,true));
    const lowEarth=[passageFloorSeal(stations,hollowSection,x=>soil(x,.14,.78))],lowDetails=[organicDebris(),mossCushions(),earthFragments()];
    for(const side of [-1,1]){
      lowEarth.push(sideShape(side,false));
      const upper=mesh("continuous earth wall "+side,sideShape(side,true),earth,root);
      const systems=sideRoots(side),roots=mesh("branching embedded oak roots and moss "+side,combine(systems.upper,wallMoss(side)),wood,root);
      lowDetails.push(systems.lower);
      groups.push({hs:hollow.interior.filter(h=>h.face===side),meshes:[upper,roots],amount:0,target:0,side});
    }
    mesh("continuous soil apron",combine(...lowEarth),earth,root);
    const vault=hollowVaultShape();
    const roof=mesh("continuous vaulted ceiling",vault,earth,root);
    roof.metadata={caveOpacity:0};
    groups.push({roof:true,hs:[],meshes:[roof],amount:1,target:1,probes:occlusionRanges(vault.positions,vault.indices,[[0,vault.indices.length]])});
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
        float w=mix(.95,.12,smoothstep(1.66,2.40,h));
        if(h<-.05||h>2.40||abs(hit.z)>w)discard;
        gl_FragColor=vec4(vc.rgb*tint,1.);
      }
    `;
    for(const [name,x,m,dir] of [["upper",start,hollow.upper,-1],["lower",end,hollow.lower,1]]){
      const y=hollowSection(x).y,local={x,z:0,y},mat=new B.ShaderMaterial(name+" real woodland vista",scene,{vertex:"hollowVista",fragment:"hollowVista"},{attributes:["position","color"],uniforms:["world","worldViewProjection","eye","tint","aperture"]});
      mat.backFaceCulling=false;mat.setVector3("aperture",new B.Vector3(x,y,dir));
      const eye=new B.Vector3(x-dir*3,y+2,0),tint=new B.Vector3(.9,.9,.82);mat.setVector3("eye",eye);mat.setVector3("tint",tint);
      mesh(name+" woodland beyond opening",caveVista(layout,m,{origin:x+dir*.65,base:y+.025,direction:dir}),mat,root,false);
      const shell=mesh(name+" sculpted root vestibule",entranceGeometry(local,dir,true).shell,earth,root);
      // Overlap the existing physical floor by .045m, then extend a dark
      // rounded foundation beneath the vestibule so no floating platform
      // is exposed when its upper half cuts away.
      const throat=builder(),rows=[[-.045,1.02,0],[.30,1.04,.01],[.76,1.08,.015],[1.12,1.10,.025]].map(([u,w,h])=>
        [-1,-.76,0,.76,1].map(t=>[[x+dir*u,y+h-(Math.abs(t)>.9?.055:0),t*w],soil(x,.35,.92)]));
      ribbon(throat,rows,dir<0);
      const apron=builder();
      for(const side of [-1,1])ribbon(apron,rows.map(row=>{
        const p=row[side<0?0:row.length-1][0];return [[[p[0],p[1]-.025,p[2]-side*.10],shade],[[p[0],p[1]-.07,p[2]+side*.62],shade],[[p[0],p[1]-.49,p[2]+side*1.55],[.12,.10,.14,1]]];
      }),side*dir<0);
      mesh(name+" continuous earth threshold",combine(throat,apron),earth,root);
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
        g.scan=(g.scan??0)-dt;
        if(g.scan<=0){g.scan=.055;
          g.coverage=g.roof?Number(eye.y>hollowSection(eye.x).y+2.62||playerObstructed(g.probes,eye,actor)):
            g.side?caveSideCoverage(g.hs,eye,actor,hollowSection):Math.max(0,...g.hs.map(h=>foregroundWallAmount(h,eye,actor)));
        }
        fade(g,g.coverage??0,dt);
      }
      for(const v of vistas){v.eye.set(eye.x,eye.y,eye.z);v.tint.set(.13+.87*day,.16+.84*day,.22+.78*day);v.mat.setVector3("eye",v.eye);v.mat.setVector3("tint",v.tint);}
    },
    exteriorCutaway(eye,actor,dt){
      if(!actor)return;
      for(const g of mouths){
        g.scan-=dt;
        if(g.scan<=0){
          g.scan=.055;g.blocked=Math.hypot(actor.x-g.m.x,actor.z-g.m.z)<3.6&&playerObstructed(g.probes,eye,actor);
        }
        g.hold=g.blocked?.16:Math.max(0,g.hold-dt);
        fade(g,Number(g.hold>0),dt);
      }
    },
    visible(h,y){if(!h.render)return false;const g=[...groups,...mouths].find(g=>g.hs.includes(h));return !g||g.amount<.58||y<=hollowSection(h.x).y+cut+.04;}
  };
}
