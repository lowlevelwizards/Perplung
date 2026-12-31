import {hollowSpace,forestSpace,hollowOrigin,hollowLength,hollowSections,hollowSection} from "../game/spaces.js";
import {builder,rootShape,caveCutawayTarget,caveSideCoverage,passageFloorSeal} from "./cave-shape.js";
import {occlusionRanges,playerObstructed} from "./cutaway.js";
import {opaqueCutaway} from "./cave-render.js";
import {caveVista} from "./cave-vista.js";
import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {rockGeometry,rockWorldVertices} from "./rock-geometry.js";
import {leafLitterGeometry} from "../objects/dowsing.js";
import {terrainExtent,dirtMaskSize,terrainHeight,terrainNormal} from "./terrain.js";
import {hollowBankProfile,halfWidth,mouthRise} from "./hollow-bank.js";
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
const shade=[.35,.27,.34,1];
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
// Derive the complete section from the same floor chart, including the
// two short vestibules. Adjacent surfaces share vertices at their seams.
const vestibule=1.36,passageStations=[start-vestibule,start-.90,start-.45,...stations,end+.45,end+.90,end+vestibule];
function sectionAt(x){
  if(x>=start&&x<=end)return hollowSection(x);
  const s=hollowSection(x<start?start:end),t=Math.min(1,Math.abs(x-(x<start?start:end))/vestibule);
  return {...s,center:lerp(s.center,0,t),width:lerp(s.width,1.01,t),y:s.y-.025*t};
}
const wallBands=[[cut,0],[.77,.045],[1.06,.11],[1.39,.16],[1.73,.15],[2.05,.09],[2.34,-.03],[2.55,-.20],[2.68,-.42]];
function sideRows(side,upper){
  return passageStations.map(x=>{
    const s=sectionAt(x),u=x-start,facing=clamp((Math.min(x-start,end-x)+vestibule)/vestibule,0,1),
      inner=wallBands.map(([h,w],i)=>{
        const f=smooth((h-cut)/1.7),ripple=facing*f*(.09*Math.sin(u*.81+side*.7)+.05*Math.sin(u*1.85+i*.59)),
          rise=facing*f*(.12*Math.sin(u*.68+side*.8)+.065*Math.cos(u*1.4));
        const layer=.5+.5*Math.cos((h+.12*Math.sin(u*.82))*8.5),c=soil(x,clamp(.22+h*.19,0,1),.92+.095*layer);
        return [[x,s.y+cut+(h-cut)*(.76+.24*facing)+rise,s.center+side*(s.width+w+ripple)],c];
      });
    const top=inner.at(-1)[0],outer=s.center+side*(s.width+1.00+.12*Math.sin(u*.48)),
      rim=[x,s.y+cut-.025,outer],base=[x,s.y-.54,outer];
    if(upper)return [...inner,[[x,top[1]+.20,top[2]+side*.32],soil(x,.50,.69)],
      [[x,s.y+1.84,outer],shade],[rim,shade]];
    // Exposed cut face is an opaque thick cross-section, not a flat
    // disconnected exterior apron. It cannot disappear with the wall.
    return [[[x,s.y-.10,s.center+side*(s.width-.065)],soil(x,.06,.63)],
      [[x,s.y+.10,s.center+side*(s.width+.01)],soil(x,.15,.81)],inner[0],
      [[x,s.y+cut-.011,s.center+side*(s.width+.18)],soil(x,.42,.68)],
      [rim,shade],[base,[.15,.12,.16,1]],[[x,s.y-.60,s.center+side*(s.width-.03)],[.15,.12,.16,1]]];
  });
}
function capRows(b,rows,upper){
  // Seal the solid wall cross-section at both mouths. The aperture stays
  // open, and the vestibule now has the exact same wall shape as the tunnel.
  for(const i of [0,rows.length-1]){
    const ring=rows[i],points=ring.map(([p,c])=>b.point(p,mixColor(c,shade,.78),[p[2]*.3,p[1]*.3])),
      n=points.length;
    // The wall cross-section is concave at its inner edge. Use a fan
    // anchored at the outer cut rim so no triangle crosses the passage.
    const anchor=upper?points[n-1]:points[5];
    const walk=upper?points.slice(0,-1):[points[6],...points.slice(0,5)];
    for(let j=1;j<walk.length;j++){
      const a=anchor,c=walk[j-1],d=walk[j];
      if(a===c||a===d)continue;
      const p=b.positions,uy=p[c*3+1]-p[a*3+1],uz=p[c*3+2]-p[a*3+2],
        vy=p[d*3+1]-p[a*3+1],vz=p[d*3+2]-p[a*3+2];
      b.indices.push(...((uz*vy-uy*vz)*(i===0?-1:1)>=0?[a,c,d]:[a,d,c]));
    }
  }
  return b;
}
function sideShape(side,upper,part=null){
  const b=builder(),all=sideRows(side,upper),rows=part==="main"?all.slice(1,-1):part==="start"?all.slice(0,2):part==="end"?all.slice(-2):all;
  ribbon(b,rows,side<0);
  if(upper)ribbon(b,rows.map(row=>[row.at(-1),row[0]]),side<0);
  // The vestibule owns the one shared end cap. Do not emit a
  // coincident cap on the adjoining main wall.
  return part==="main"?b:capRows(b,rows,upper);
}
function vaultRows(extended=false){
  const left=sideRows(-1,true),right=sideRows(1,true),selected=extended?passageStations:stations;
  return selected.map(x=>{
    const i=passageStations.indexOf(x),a=left[i][8][0],c=right[i][8][0],s=sectionAt(x);
    return Array.from({length:9},(_,j)=>{
      const t=j/8,h=Math.sin(t*Math.PI),z=lerp(a[2],c[2],t),
        y=lerp(a[1],c[1],t)+h*(.18+.09*Math.sin((x-start)*.52));
      return [[x,y,z],mixColor(soil(x,.52,.76),shade,.12+.16*h)];
    });
  });
}
export function hollowVaultShape(){
  const b=builder();ribbon(b,vaultRows(),true);return b;
}
function solidVaultShape(part="main"){
  const b=builder(),all=vaultRows(true),inner=part==="start"?all.slice(0,2):part==="end"?all.slice(-2):all.slice(1,-1),outer=inner.map(row=>row.map(([p,c],j)=>[[p[0],p[1]+.20,p[2]+(j<4?-1:j>4?1:0)*.05],mixColor(c,shade,.38)]));
  ribbon(b,inner,true);ribbon(b,outer);
  for(const j of [0,8])ribbon(b,inner.map((row,i)=>[row[j],outer[i][j]]),j===0);
  if(part!=="main")for(const i of [0,inner.length-1])ribbon(b,[inner[i],outer[i]],i!==0);
  return b;
}
function thresholdShape(){
  const b=builder();
  for(const part of [passageStations.slice(0,4),passageStations.slice(-4)]){
    const rows=part.map(x=>{const s=sectionAt(x);return [-1,-.75,0,.75,1].map(t=>[[x,s.y,s.center+s.width*t],soil(x,.36,.90)]);});
    ribbon(b,rows);
  }
  return b;
}
function solidFloorFoundation(){
  const b=builder();
  const rows=passageStations.map(x=>{
    const s=sectionAt(x),c=[.23,.19,.24,1];
    return [[ [x,s.y-.60,s.center-s.width+.03],c ],[[x,s.y-.60,s.center+s.width-.03],c]];
  });
  ribbon(b,rows,true);
  for(const i of [0,rows.length-1]){
    const x=passageStations[i],s=sectionAt(x),c=soil(x,.18,.73);
    // A single opaque end slice under the full opening. Both sides
    // meet the lower wall cross-section at floor height, no black slot.
    ribbon(b,[[[[x,s.y-.60,s.center-s.width],shade],[[x,s.y-.60,s.center+s.width],shade]],
      [[[x,s.y,s.center-s.width],c],[[x,s.y,s.center+s.width],c]]],i===0);
  }
  return b;
}
// Both entrance patches replace a small, lattice-aligned area of the
// heightfield. Every outer edge meets the untouched terrain exactly.
function facingQuad(b,a,c,d,e,hint){
  const p=b.positions,dx=p[c*3]-p[a*3],dy=p[c*3+1]-p[a*3+1],dz=p[c*3+2]-p[a*3+2],
    ex=p[e*3]-p[a*3],ey=p[e*3+1]-p[a*3+1],ez=p[e*3+2]-p[a*3+2];
  b.quad(a,c,d,e,(dz*ey-dy*ez)*hint[0]+(dx*ez-dz*ex)*hint[1]+(dy*ex-dx*ey)*hint[2]<0);
}
function loft(rows,hint,terrainUV=false){
  const b=builder(),n=rows[0].length;
  for(const row of rows)for(const [p,c] of row)b.point(p,c,terrainUV?[(p[0]+100)/200,(p[2]+100)/200]:[p[2]*.27+p[0]*.14,p[1]*.28]);
  for(let i=0;i<rows.length-1;i++)for(let j=0;j<n-1;j++){
    const a=i*n+j,c=a+n;facingQuad(b,a,c,c+1,a+1,hint(i,j));
  }
  return b;
}
const white=[1,1,1,1];
export function entranceGeometry(m,dir,profile=hollowBankProfile(m,dir)){
  const {bounds,front,approach,rear,cliff,zs,xs,rows,apronRows,approachXs,contact}=profile;
  const shell=combine(loft(rows,()=>[0,1,0],true),loft(apronRows,()=>[0,1,0],true));
  // A continuous front soil face is attached to the same roof edge.
  // Its scalloped inner edge is the actual aperture, not a dark decal.
  const faceRows=zs.map((z,j)=>{
    const v=z-m.z,g=apronRows.at(-1)[j][0][1],top=rows[0][j][0][1],h=mouthRise(v),
      bottom=Math.min(top,g+h),thickness=clamp((top-bottom)/.35,0,1),
      over=h>0?(.18+.12*Math.sin(v*4.1))*smooth(h/.7):0,
      lip=[front+dir*over,bottom,z];
    const innerColor=cliff?[.95,.95,.96,1]:[1,.88,.77,1];
    return [[lip,innerColor],[[front-dir*(.075+.11*Math.sin(v*4.6+.5))*thickness,lerp(bottom,top,.52),z],innerColor],[rows[0][j][0],white]];
  });
  const face=loft(faceRows,()=>[-dir,0,0],true);
  const aperture=zs.map((z,j)=>({v:z-m.z,p:faceRows[j][0][0]})).filter(q=>Math.abs(q.v)<=halfWidth+1e-6);
  const throat=aperture.map(({v,p},j)=>[0,.28,.65,1].map((t,k)=>{
    const x=lerp(p[0],m.x+dir*.73,t),z=m.z+v*lerp(1,.91,t),
      g=lerp(terrainHeight(front,m.z+v),m.y-.025,t),y=g+(p[1]-terrainHeight(front,m.z+v))*lerp(1,.95,t),
      c=cliff?[.72,.73,.75,1]:[.80,.68,.59,1],l=[.71,.53,.32,.18][k];
    return [[x,y,z],c.map((n,i)=>i===3?n:n*l)];
  }));
  const recess=loft(throat,i=>{
    const v=(aperture[i].v+aperture[i+1].v)/2;return [0,-1,-v*.68];
  });
  const n=throat[0].length,center=recess.point([m.x+dir*.74,m.y+.57,m.z],[.10,.085,.10,1],[.5,.5]);
  for(let i=0;i<aperture.length;i++){const a=i*n+n-1,c=((i+1)%aperture.length)*n+n-1;recess.indices.push(center,a,c);}
  // Preserve a supporting ground surface under the roof. It shares the
  // exact boundary of the removed terrain cells and stays when cut away.
  const allXs=[...approachXs.slice(0,-1),...xs];
  const foundationRows=allXs.map((x,i)=>zs.map((z,j)=>{
    const base=terrainHeight(x,z);
    // The real walkable approach stays at its original height. Behind
    // the transfer plane the dark lining may recess into the hillside.
    const t=clamp((x-m.x)*dir/.8,0,1),recessed=cliff&&Math.abs(z-m.z)<halfWidth+.1?lerp(base,Math.min(base,m.y-.03),t):base;
    return [[x,recessed-(i===0||i===allXs.length-1||j===0||j===zs.length-1?0:.045),z],white];
  }));
  const foundation=loft(foundationRows,()=>[0,1,0],true);
  // The narrow shaded ground strip guides the eye into the real dark
  // bore. Its height follows the existing walkable approach.
  const floorRows=[0,.20,.46,.72,1].map((t,i)=>aperture.map(({v})=>{
    const x=lerp(front-dir*.10,m.x+dir*.74,t),z=m.z+v*lerp(1,.91,t),base=terrainHeight(x,z),
      y=(cliff?lerp(base,Math.min(base,m.y-.03),smooth((x-m.x)*dir/.8)):base)+.015,
      shade=lerp(.74,.18,smooth(t));
    return [[x,y,z],[shade,shade*.92,shade*.91,1]];
  }));
  const boreFloor=loft(floorRows,()=>[0,1,0]);

  return {bounds,front,rear,approach,shell,face,recess,foundation,boreFloor,rows,apronRows,cliff,contact,aperture};
}
export function hollowTerrainPatches(hollow){
  return hollow?[entranceGeometry(hollow.upper,1),entranceGeometry(hollow.lower,-1)]:[];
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
function bark(paths,seat=null){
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
    if(seat)for(const p of out)seat(p);
    return out;
  });
  const g=rootShape(paths);let base=0;
  // rootShape's six-sided ring winds the opposite direction of the
  // rock loft; correct the tube winding before adding outward caps.
  for(let i=0;i<g.indices.length;i+=3)[g.indices[i+1],g.indices[i+2]]=[g.indices[i+2],g.indices[i+1]];
  for(const path of paths){
    for(let k=0;k<path.length;k++)for(let j=0;j<6;j++){
      const i=(base+k*6+j)*4,l=.84+.14*Math.sin(j*1.65+k*.72);
      g.colors[i]=Math.min(1,.75*l);g.colors[i+1]=.47*l;g.colors[i+2]=.31*l;
    }
    for(let j=1;j<5;j++)g.indices.push(base,base+j,base+j+1,base+(path.length-1)*6,base+(path.length-1)*6+j+1,base+(path.length-1)*6+j);
    base+=path.length*6;
  }
  return g;
}
function sideRoots(side){
  const paths=[],runners=[],wall=sideRows(side,true);
  function wallContact(x,height){
    let i=1;while(i<passageStations.length-1&&passageStations[i]<x)i++;
    const t=clamp((x-passageStations[i-1])/(passageStations[i]-passageStations[i-1]),0,1),
      at=j=>wall[i-1][j][0].map((v,k)=>lerp(v,wall[i][j][0][k],t)),y=hollowSection(x).y+height;
    if(height<=cut)return [x,y,hollowSection(x).center+side*(hollowSection(x).width+.015)];
    let j=1;while(j<8&&at(j)[1]<y)j++;
    const a=at(j-1),b=at(j),f=clamp((y-a[1])/Math.max(.001,b[1]-a[1]),0,1);
    return a.map((v,k)=>lerp(v,b[k],f));
  }
  // A handful of root systems, rather than evenly spaced decorative ribs.
  for(const [x,r,bend] of side<0?[[163.6,.16,1],[166.15,.23,-1],[172.3,.18,1]]:[[162.45,.15,1],[170.9,.18,-1],[174.1,.20,1]]){
    const p=(xx,h,offset,r)=>{
      const s=hollowSection(xx);
      if(h<=.25)return [xx,s.y+h,s.center+side*(s.width+offset),r];
      const contact=wallContact(xx,h);
      // Half of each root is embedded in the actual inner surface. The
      // ends taper into the earth, without disconnected sharp root caps.
      return [xx,contact[1],contact[2]+side*(offset*.55+r*.20),r];
    };
    const q=(dx,h,o,rr)=>p(clamp(x+dx*bend,start+.12,end-.12),h,o,rr);
    paths.push([q(-1.14,2.62,.50,r*.56),q(-.84,2.46,.10,r),q(-.50,2.02,.045,r*.88),q(-.04,1.49,.065,r*.79),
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
function exteriorRoots(m,dir,bank){
  if(!Number.isFinite(m.treeX))return bark([]);
  const paths=[],tx=m.treeX,tz=m.treeZ;
  // Begin under actual bark, then follow the terrain to either shoulder.
  // Most of the tube is buried; never bridge an open gap or wrap a rim.
  const root=(x,z,r,buried=.30)=>[x,bank.contact(x,z)-r*buried,z,r];
  for(const side of [-1,1]){
    const branchZ=m.z+side*1.26,endX=bank.front-dir*.20,
      a=root(tx,tz+side*.17,.31,.60),b=root(lerp(tx,m.x,.32),lerp(tz,branchZ,.36),.24,.10),
      c=root(lerp(tx,m.x,.66),branchZ+side*.23,.20,.16),d=root(m.x+dir*.12,branchZ,.14,.43),
      e=root(lerp(m.x,endX,.75),branchZ+side*.30,.085,.62),f=root(endX,branchZ+side*.66,.014,1.6);
    paths.push([a,b,c,d,e,f]);
    paths.push([b,root(lerp(tx,m.x,.49),branchZ+side*1.08,.13,.44),
      root(lerp(tx,m.x,.72),branchZ+side*1.46,.065,.68),root(m.x,branchZ+side*1.60,.012,1.5)]);
  }
  paths.push([root(tx,tz,.33,.72),root(lerp(tx,m.x,.28),lerp(tz,m.z,.28),.26,.12),
    root(lerp(tx,m.x,.64),lerp(tz,m.z,.66),.21,.04),
    root(m.x+.06*dir,m.z-.15,.15,.10),
    root(bank.front+dir*.30,m.z-.60,.075,.48),
    root(bank.front+dir*.19,m.z-.95,.013,1.6)]);
  // Re-seat the interpolated tubes, including between authored knots;
  // interpolation through a concave bank cannot create a floating span.
  return bark(paths,p=>{p[1]=Math.min(p[1],bank.contact(p[0],p[2])+p[3]*.035);});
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
export function paintHollowApproaches(painted,hollow,patches=hollowTerrainPatches(hollow)){
  if(!hollow)return painted;
  const step=terrainExtent*2/dirtMaskSize,index=v=>Math.max(0,Math.min(dirtMaskSize-1,Math.floor((v+terrainExtent)/step)));
  for(const [m,dir] of [[hollow.upper,1],[hollow.lower,-1]]){
    for(let j=index(m.z-2.8);j<=index(m.z+2.8);j++)for(let i=index(m.x-3.1);i<=index(m.x+3.1);i++){
      const u=((i+.5)*step-terrainExtent-m.x)*dir,v=(j+.5)*step-terrainExtent-m.z;
      const d=Math.hypot((u+.65)/1.96,v/1.47)+.07*Math.sin(u*3.1+v*3.3),amount=.94*(1-smooth((d-.53)/.48)),k=j*dirtMaskSize+i;
      const rock=dir===-1?(1-smooth((Math.hypot((u-1.18)/1.70,v/1.72)-.43)/.57))*.94:0;
      painted.dirt[k]=Math.max(painted.dirt[k],Math.round(255*Math.max(amount,rock)));
      if(dir===-1)painted.rock[k]=Math.min(painted.dirt[k],Math.max(painted.rock[k],Math.round(rock*255)));
    }
  }
  // Repaint only the terrain that is actually raised around the opening.
  // A dirt path must not travel up the roof of the burrow. Mineral faces
  // blend into the existing cliff and retain existing natural ground.
  for(const bank of patches){
    const b=bank.bounds;
    for(let j=index(b.minZ);j<=index(b.maxZ);j++)for(let i=index(b.minX);i<=index(b.maxX);i++){
      const x=(i+.5)*step-terrainExtent,z=(j+.5)*step-terrainExtent,
        amount=smooth((bank.contact(x,z)-terrainHeight(x,z)-.035)/.28),k=j*dirtMaskSize+i;
      if(bank.cliff){
        painted.dirt[k]=Math.max(painted.dirt[k],Math.round(255*amount));
        painted.rock[k]=Math.max(painted.rock[k],Math.round(255*amount));
      }else{
        painted.dirt[k]=Math.round(painted.dirt[k]*(1-amount));
        painted.rock[k]=Math.min(painted.dirt[k],painted.rock[k]);
      }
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
export function createHollowView(scene,hollow,dirtTexture,layout,cliffTexture,terrainBankMaterial,patches=hollowTerrainPatches(hollow),terrainSurface=null){
  const B=BABYLON,root=new B.TransformNode("root hollow",scene),entrance=new B.TransformNode("root hollow mouths",scene),floors=new Set(),groups=[],mouths=[],vistas=[];
  root.setEnabled(false);entrance.setEnabled(false);
  if(!hollow)return {root,entrance,isFloor:()=>false,setSpace(){},cutaway(){},exteriorCutaway(){},visible:()=>true};
  function material(name,texture=null){
    const m=new B.StandardMaterial(name,scene);m.diffuseColor.set(1,1,1);m.diffuseTexture=texture;m.specularColor.set(.025,.020,.022);m.backFaceCulling=false;opaqueCutaway(m);return m;
  }
  const earth=material("root hollow earth",dirtTexture),wood=material("root hollow bark"),cliff=material("root hollow recessed rock",cliffTexture);

  earth.emissiveColor.set(.018,.014,.023);wood.emissiveColor.set(.028,.018,.026);
  function mesh(name,geo,mat,parent,pick=false){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(geo.positions,geo.indices,normals);
    Object.assign(data,{positions:geo.positions,indices:geo.indices,normals,colors:geo.colors,uvs:geo.uvs});data.applyToMesh(m);
    m.material=mat;m.parent=parent;m.isPickable=pick;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  for(const [index,[name,m,dir]] of [["upper",hollow.upper,1],["lower",hollow.lower,-1]].entries()){
    const hs=hollow.outdoor.filter(h=>h.id.startsWith("hollow:"+name+":")),bank=patches[index],
      surface=bank.cliff?cliff:earth,bankMaterial=terrainBankMaterial?.(bank.cliff?2:1)??surface;
    if(bankMaterial!==surface)opaqueCutaway(bankMaterial);
    const foundation=mesh(name+" connected ground below entrance",bank.foundation,terrainSurface??bankMaterial,entrance,true);
    foundation.metadata={terrain:true,noShadow:true};foundation.receiveShadows=true;
    const shell=mesh(name+" integrated terrain crown",bank.shell,bankMaterial,entrance),face=mesh(name+" recessed entrance face",bank.face,bankMaterial,entrance),
      rootGeo=exteriorRoots(m,dir,bank),recess=mesh(name+" curved bore liner",bank.recess,surface,entrance);
    shell.receiveShadows=face.receiveShadows=true;
    // Keep lattice normals along the seam with unchanged terrain tiles.
    const normals=shell.getVerticesData(B.VertexBuffer.NormalKind);
    for(let i=0;i<bank.shell.positions.length;i+=3){
      const [x,y,z]=bank.shell.positions.slice(i,i+3),b=bank.bounds;
      if(Math.abs(y-terrainHeight(x,z))<1e-6&&(Math.abs(x-bank.rear)<1e-6||Math.abs(x-bank.approach)<1e-6||Math.abs(z-b.minZ)<1e-6||Math.abs(z-b.maxZ)<1e-6)){const n=terrainNormal(x,z);for(let j=0;j<3;j++)normals[i+j]=n[j];}
    }
    shell.setVerticesData(B.VertexBuffer.NormalKind,normals);
    recess.metadata={noShadow:true};
    const boreFloor=mesh(name+" shaded earthen passage floor",bank.boreFloor,earth,entrance);boreFloor.metadata={noShadow:true};
    const meshes=[shell,face,recess,boreFloor],geo=[bank.shell,bank.face,bank.recess];
    if(rootGeo.indices.length){const roots=mesh(name+" buried oak buttresses",rootGeo,wood,entrance);roots.receiveShadows=true;meshes.push(roots);geo.push(rootGeo);}
    const probes=geo.flatMap(g=>occlusionRanges(g.positions,g.indices,[[0,g.indices.length]]));
    mouths.push({m,dir,hs,meshes,probes,amount:0,target:0,scan:0,hold:0});
  }
  let built=false;
  function build(){
    if(built)return;built=true;
    floors.add(mesh("root hollow physical floor",hollowFloorShape(),earth,root,true));
    const lowEarth=[passageFloorSeal(passageStations,sectionAt,x=>soil(x,.14,.78)),thresholdShape(),solidFloorFoundation()],lowDetails=[organicDebris(),mossCushions(),earthFragments()];
    for(const side of [-1,1]){
      lowEarth.push(sideShape(side,false));
      const upperGeo=sideShape(side,true,"main"),upper=mesh("continuous earth wall "+side,upperGeo,earth,root);
      const systems=sideRoots(side),roots=mesh("branching embedded oak roots and moss "+side,combine(systems.upper,wallMoss(side)),wood,root);
      lowDetails.push(systems.lower);
      groups.push({hs:hollow.interior.filter(h=>h.face===side),meshes:[upper,roots],amount:0,target:0,side,probes:occlusionRanges(upperGeo.positions,upperGeo.indices,[[0,upperGeo.indices.length]])});
    }
    mesh("continuous soil apron",combine(...lowEarth),earth,root);
    const vault=solidVaultShape();
    const roof=mesh("continuous vaulted ceiling",vault,earth,root);
    roof.metadata={caveOpacity:0};
    groups.push({roof:true,hs:[],meshes:[roof],amount:1,target:1,probes:occlusionRanges(vault.positions,vault.indices,[[0,vault.indices.length]])});
    // A complete, short arch remains around each actual opening even
    // when the high isometric camera removes the chamber ceiling.
    for(const [part,x] of [["start",start],["end",end]]){
      const g=combine(sideShape(-1,true,part),sideShape(1,true,part),solidVaultShape(part)),
        hood=mesh(part+" continuous entrance rim",g,earth,root);
      groups.push({hood:true,x,hs:[],meshes:[hood],amount:0,target:0,probes:occlusionRanges(g.positions,g.indices,[[0,g.indices.length]])});
    }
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
        float w=mix(1.11,.65,smoothstep(1.74,2.34,h));
        if(h<-.035||h>2.47||abs(hit.z)>w)discard;
        gl_FragColor=vec4(vc.rgb*tint,1.);
      }
    `;
    for(const [name,x,m,dir] of [["upper",start,hollow.upper,-1],["lower",end,hollow.lower,1]]){
      const plane=x+dir*vestibule,y=sectionAt(plane).y,mat=new B.ShaderMaterial(name+" woodland vista",scene,{vertex:"hollowVista",fragment:"hollowVista"},{attributes:["position","color"],uniforms:["world","worldViewProjection","eye","tint","aperture"]});
      mat.backFaceCulling=false;mat.setVector3("aperture",new B.Vector3(plane,y,dir));
      const eye=new B.Vector3(x-dir*3,y+2,0),tint=new B.Vector3(.9,.9,.82);mat.setVector3("eye",eye);mat.setVector3("tint",tint);
      mesh(name+" woodland beyond opening",caveVista(layout,m,{origin:plane+dir*.005,base:y+.002,direction:dir,entranceShade:true}),mat,root,false);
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
      const roof=groups.find(g=>g.roof),sides=groups.filter(g=>g.side);
      for(const g of sides){
        g.scan=(g.scan??0)-dt;
        if(g.scan<=0){g.scan=.075;
          g.coverage=Math.max(caveSideCoverage(g.hs,eye,actor,hollowSection),Number(playerObstructed(g.probes,eye,actor)));
        }
        fade(g,g.coverage??0,dt);
      }
      roof.scan=(roof.scan??0)-dt;
      if(roof.scan<=0){roof.scan=.075;roof.coverage=Number(eye.y>sectionAt(clamp(eye.x,start-vestibule,end+vestibule)).y+2.45||playerObstructed(roof.probes,eye,actor));}
      fade(roof,Math.max(roof.coverage??0,...sides.map(g=>g.target)),dt);
      for(const g of groups)if(g.hood){
        g.scan=(g.scan??0)-dt;
        if(g.scan<=0){g.scan=.075;g.coverage=Number(Math.abs(actor.x-g.x)<3.25&&playerObstructed(g.probes,eye,actor));}
        fade(g,g.coverage??0,dt);
      }
      for(const v of vistas){v.eye.set(eye.x,eye.y,eye.z);v.tint.set(.13+.87*day,.16+.84*day,.22+.78*day);v.mat.setVector3("eye",v.eye);v.mat.setVector3("tint",v.tint);}
    },
    exteriorCutaway(eye,actor,dt){
      if(!actor)return;
      for(const g of mouths){
        g.scan-=dt;
        if(g.scan<=0){
          g.scan=.055;const inFront=(actor.x-g.m.x)*g.dir<-.30&&(eye.x-g.m.x)*g.dir<-.30;
          g.blocked=!inFront&&Math.hypot(actor.x-g.m.x,actor.z-g.m.z)<3.8&&playerObstructed(g.probes,eye,actor);
        }
        g.hold=g.blocked?.16:Math.max(0,g.hold-dt);
        fade(g,Number(g.hold>0),dt);
      }
    },
    visible(h,y){if(!h.render)return false;const g=[...groups,...mouths].find(g=>g.hs.includes(h));return !g||g.amount<.58||y<=(g.m?.y??hollowSection(h.x).y)+cut+.04;}
  };
}
