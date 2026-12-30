import {caveSections,caveOrigin,caveSection,caveFloor} from "../game/spaces.js";
import {caveWetSeams} from "../game/dungeon-layout.js";
import {clamp,lerp,smooth} from "../math.js";
import {terrainExtent,dirtMaskSize,terrainHeight} from "./terrain.js";
// Surface recipes only. The same authoritative cave cross sections and
// hulls own contacts; sculpted overhangs stay above the usable body space.
export const caveDepthLight=x=>smooth((x-(caveOrigin+8.1))/5.5);
// Mineral stains follow two seepage seams, widening at their feet.
export const caveWetness=(x,z)=> {
  const s=caveSection(x),edge=s.center+s.width;
  return Math.max(...caveWetSeams.map(u=>1-smooth(Math.hypot((x-u)/1.05,(z-edge)/1.40))));
};
const bands=[[-.10,0],[.12,.015],[.40,.025],[.69,.018],[1.12,.065],[1.58,.115],[2.02,.13],[2.45,.10],[2.87,-.13],[3.23,-.30]];
const capLevel=2;
export const caveCutHeight=.40;
const tone=(x,t,shade=1)=>{
  const entrance=caveDepthLight(x),base=.79+.12*entrance,low=1-.24*(1-t),warm=.055*t+.045*entrance;
  return [(base*low+warm)*shade,(base*low+.005+warm*.33)*shade,(base*low+.095*(1-t)-warm*.26)*shade,1];
};
export function builder(){
  const positions=[],colors=[],uvs=[],indices=[];
  return {positions,colors,uvs,indices,point(p,c,uv){const i=positions.length/3;positions.push(...p);colors.push(...c);uvs.push(...uv);return i;},
    quad(a,b,c,d,flip=false){if(flip)indices.push(a,c,b,a,d,c);else indices.push(a,b,c,a,c,d);}};
}
function wallPoint(x,side,row){
  const s=caveSection(x),[height,offset]=bands[row],u=x-caveOrigin;
  const ripple=.055*Math.sin(u*2.02+side*.81+row*.64)+.03*Math.cos(u*3.34-row*.91);
  const rise=height>1.5?(.20*Math.sin(u*.82+side*.65)+.10*Math.cos(u*1.7))*smooth((height-1.5)/1.3):.025*Math.sin(u*1.6+row*.8)*row;
  const edge=s.center+side*s.width;
  // No protruding visual rock at foot/arm height inside the collision face.
  const shift=row<4?Math.max(0,offset+ripple*.23):offset+ripple;
  return [x,s.y+height+rise,edge+side*shift];
}
function wallColor(x,side,row){
  const h=bands[row][0],u=x-caveOrigin,shape=.94+.055*Math.sin(u*.88+side*.7)+.045*Math.cos(u*1.86+row*.42);
  const c=tone(x,smooth((h+.1)/2.9),shape);
  if(side>0){
    const streak=Math.max(...caveWetSeams.map(u=>1-smooth(Math.abs(x-u-.09*Math.sin(h*2.4))/.68)));
    const blend=streak*(.42+.25*smooth(h/1.8));
    for(let i=0;i<3;i++)c[i]=lerp(c[i],[.88,.84,.72][i],blend);
  }
  return c;
}
function wallStations(min=caveOrigin,max=caveOrigin+14){
  const stations=[min];
  for(let i=1;i<caveSections.length;i++){
    const a=Math.max(min,caveOrigin+caveSections[i-1][0]),b=Math.min(max,caveOrigin+caveSections[i][0]);
    if(b<=a)continue;
    const n=Math.max(2,Math.ceil((b-a)/.35));
    for(let j=1;j<=n;j++)stations.push(lerp(a,b,j/n));
  }
  return stations;
}
export function sideWall(h,upper){
  const side=h.face,stations=wallStations(h.minX,h.maxX),n=stations.length-1,first=upper?capLevel:0,last=upper?bands.length-1:capLevel,b=builder(),cols=last-first+1;
  for(let i=0;i<=n;i++){
    const x=stations[i];
    for(let row=first;row<=last;row++){
      const p=wallPoint(x,side,row);b.point(p,wallColor(x,side,row),[x*.29,p[1]*.29+side*.23]);
    }
  }
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){
    const a=i*cols+j,c=(i+1)*cols+j;b.quad(a,a+1,c+1,c,side>0);
  }
  return b;
}
// The outside of a side wall is a real thick ridge, closing all the
// way down into the low continuous apron instead of a hanging top strip.
function sideRidge(x,side,upper){
  const p=wallPoint(x,side,upper?bands.length-1:capLevel),base=wallPoint(x,side,capLevel);
  return [p,
    [x,p[1]-.08+.05*Math.sin(x*2.7),p[2]+side*.72],
    [x,lerp(p[1],base[1],.53),base[2]+side*1.35],
    [x,base[1]-.36,base[2]+side*1.70]];
}
export function sideRim(h,upper){
  const side=h.face,stations=wallStations(h.minX,h.maxX),b=builder(),cols=4;
  for(const x of stations){
    const points=sideRidge(x,side,upper);
    for(let j=0;j<cols;j++){const p=points[j];b.point(p,tone(x,.34-j*.07,.69-j*.11),[x*.28,p[2]*.28]);}
  }
  for(let i=1;i<stations.length;i++)for(let j=0;j<cols-1;j++){const a=(i-1)*cols+j,c=i*cols+j;b.quad(a,c,c+1,a+1,side<0);}
  if(upper)for(const x of [stations[0],stations.at(-1)]){
    const outline=[];for(let row=capLevel;row<bands.length;row++)outline.push(wallPoint(x,side,row));
    outline.push(...sideRidge(x,side,true).slice(1));
    const start=b.positions.length/3;
    for(const p of outline)b.point(p,tone(x,.25,.56),[p[2]*.28,p[1]*.28]);
    for(let i=1;i<outline.length-1;i++)b.indices.push(start,start+i,start+i+1);
  }
  return b;
}
export function floorShape(){
  const b=builder(),columns=8;
  // Include every authored station so the render surface has precisely the
  // same piecewise slope as the physical floor. Cross-strips add pigment,
  // not a second terrain height or hidden collision bump.
  const stations=[caveSections[0][0]];
  for(let i=1;i<caveSections.length;i++){const a=caveSections[i-1][0],z=caveSections[i][0],n=Math.ceil((z-a)/.5);for(let j=1;j<=n;j++)stations.push(lerp(a,z,j/n));}
  for(const u of stations){
    const x=caveOrigin+u,s=caveSection(x),near=caveDepthLight(x);
    for(let j=0;j<=columns;j++){
      const f=j/columns*2-1,z=s.center+f*s.width,edge=smooth(Math.abs(f)),patch=.04*Math.sin(x*1.23+z*1.8)+.035*Math.cos(x*.81-z*2.2);
      const value=.84+.12*near-.25*edge+patch-.17*caveWetness(x,z);
      b.point([x,s.y,z],[value+.03+.03*near,value-.015,value+.035*(1-near),1],[x*.24,z*.24]);
    }
  }
  for(let i=1;i<stations.length;i++)for(let j=0;j<columns;j++){const a=(i-1)*(columns+1)+j,c=i*(columns+1)+j;b.quad(a,c,c+1,a+1);}
  return b;
}
// The entrance's asymmetrical arch, not a post-and-lintel. Existing
// side/roof hulls surround this opening, preserving the tested passage.
const arch=[[-.88,-.13],[-.98,.58],[-.94,1.35],[-.76,2.02],[-.46,2.44],[-.10,2.59],[.34,2.47],[.70,2.13],[.94,1.50],[.99,.64],[.88,-.13]];
export function mouthShapes(mouth){
  const {x,z,y}=mouth,n=arch.length,shell=builder(),columns=7;
  for(let i=0;i<n;i++){
    const [u,v]=arch[i],t=i/(n-1),bulge=.11*Math.sin(i*1.51+.7),sign=Math.sign(u||.01);
    const widen=.38+.19*Math.abs(Math.cos(t*Math.PI)),raise=.50*Math.sin(t*Math.PI)+.08*Math.sin(i*2.3);
    const front=[x+1.48+.10*Math.sin(i*1.7),y+v,z+u],
      outer=[x+1.31+bulge,y+v+raise-.45*Math.abs(Math.cos(t*Math.PI))**3,z+u+sign*widen],
      shoulder=[x-.35+bulge*.55,y+v+raise+.12*Math.sin(t*Math.PI)-.44*Math.abs(Math.cos(t*Math.PI))**3,z+u+sign*(widen+.21)],
      bankZ=z+u+sign*(widen+.10),bankX=x-2.75+.14*Math.cos(i*.8),
      bank=[bankX,terrainHeight(bankX,bankZ)-.23,bankZ],
      transitionX=x-1.53+.12*Math.sin(i*1.3),transitionZ=lerp(shoulder[2],bankZ,.55),
      transition=[transitionX,Math.max(terrainHeight(transitionX,transitionZ)-.10,lerp(shoulder[1],bank[1],.47)),transitionZ];
    const inner=[x-.56,y+v*.98,z+u*.93],lip=[lerp(front[0],outer[0],.45)-.07,lerp(front[1],outer[1],.47),lerp(front[2],outer[2],.47)];
    // One arch loft with continuous normals. Its outside extends into the
    // actual hillside, so there is no separate visible rear closure card.
    const rows=[[inner,.34,0],[front,.72,0],[lip,.93,.15],[outer,.99,.43],[shoulder,.91,.60],[transition,.86,.55],[bank,.78,.40]];
    for(let j=0;j<columns;j++){
      const [p,shade,coating]=rows[j];
      // The two feet remain embedded in terrain at every depth.
      if(i===0||i===n-1)p[1]=Math.min(p[1],terrainHeight(p[0],p[2])-.23);
      const groundTint=smooth((p[1]-y+.2)/1.3),top=smooth((p[1]-y-1.7)/1.1),moss=.14*(1-groundTint)+coating*top*(.45+.40*Math.sin(i*1.65+.5)**2),value=shade*(.96+.045*Math.sin(i*1.64));
      shell.point(p,[lerp(value,value*.48,moss),lerp(value,value*.92,moss),lerp(value,value*.60,moss),1],[p[2]*.43+(p[0]-x)*.24,p[1]*.43]);
    }
  }
  for(let i=0;i<n-1;i++)for(let j=0;j<columns-1;j++){const a=i*columns+j,c=(i+1)*columns+j;shell.quad(a,c,c+1,a+1,true);}
  // The recess is a closed curved bore extending *behind* the threshold,
  // not a black card in front of the mouth. Rings taper into the bank;
  // the inside is still rock, but pigment darkens progressively.
  const dark=builder(),rings=[[-.56,.93,.98,.42],[-.79,.72,.83,.24],[-1.04,.43,.53,.12]];
  for(const [depth,width,height,shade] of rings)for(const [u,v] of arch){
    const p=[x+depth,y+v*height,z+u*width+(depth===-.56?0:.045*Math.sin(depth*5))];
    dark.point(p,[shade*.80,shade*.87,shade,1],[p[2]*.33,p[1]*.33+depth*.21]);
  }
  for(let r=1;r<rings.length;r++)for(let i=0;i<n;i++){const j=(i+1)%n,a=(r-1)*n+i,b=(r-1)*n+j;dark.quad(a,b,b+n,a+n,true);}
  const center=dark.point([x-1.25,y+.51,z+.04],[.075,.086,.11,1],[z*.33,(y+.51)*.33]);
  for(let i=0;i<n;i++)dark.indices.push(center,(rings.length-1)*n+i,(rings.length-1)*n+(i+1)%n);
  // Ground the mouth's shade on the actual heightfield. Only a shaded
  // surface is drawn, above the terrain, without a second physics floor.
  const shade=builder(),rows=24,cols=10;
  for(let i=0;i<=rows;i++){
    const u=lerp(-1.24,1.48,i/rows),w=lerp(.76,.87,i/rows);
    for(let j=0;j<=cols;j++){
      const f=j/cols*2-1,xx=x+u,zz=z+f*w,v=.22+.54*smooth((u+.35)/1.7);
      shade.point([xx,terrainHeight(xx,zz)+.037,zz],[v*.86,v*.90,v,Math.min(1,(1-smooth(Math.abs(f)**4))*1.4)*(1-smooth((u-.8)/.68))],[xx*.32,zz*.32]);
    }
  }
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,b=a+cols+1;shade.quad(a,b,b+1,a+1);}
  return {shell,dark,shade};
}
export const caveExitX=caveOrigin+14;
export const exitAperture=Object.freeze({bottom:-.07,top:2.64,shoulder:1.35,width:1.035,tip:.12,lean:.04});
export function visibleThroughExit(eye,point){
  const dx=point.x-eye.x;if(eye.x>=caveExitX||dx<=.0001)return false;
  const t=(caveExitX-eye.x)/dx;if(t>1)return false;
  const h=lerp(eye.y,point.y,t)-caveFloor(caveExitX),z=lerp(eye.z,point.z,t),a=exitAperture;
  const w=lerp(a.width,a.tip,smooth((h-a.shoulder)/(a.top-a.shoulder)));
  return h>=a.bottom&&h<=a.top&&Math.abs(z+a.lean*h/a.top)<=w;
}
export function exitTunnelShape(){
  const x=caveExitX,y=caveFloor(x),n=arch.length,b=builder(),floor=builder();
  // An open arched cross section at the end of the collision chart.
  // Low inner walls continue into a short sunlit vestibule.
  const rings=[[x-.13,1.03,1.0],[x+.22,1.0,1.0],[x+1.14,1.10,1.02]];
  for(let k=0;k<rings.length;k++)for(let i=0;i<n;i++){
    const [xx,w,height]=rings[k],[u,v]=arch[i],p=[xx,y+v*height,u*w],t=.78+.07*k+.025*Math.sin(i*1.7);
    b.point(p,[t,t*.99,t*1.08,1],[p[2]*.29,p[1]*.29+xx*.13]);
  }
  for(let k=1;k<rings.length;k++)for(let i=0;i<n-1;i++){const a=(k-1)*n+i,c=k*n+i;b.quad(a,c,c+1,a+1);}
  // Thick sculpted rock around the opening, not a luminous planar image.
  const edge=b.positions.length/3;
  for(let i=0;i<n;i++){
    const [u,v]=arch[i],t=i/(n-1),p=[x+.015+.08*Math.sin(i*.87),y+v+.52*Math.sin(t*Math.PI)-.28*Math.abs(Math.cos(t*Math.PI))**3,u+Math.sign(u||.01)*.43];
    b.point(p,tone(x,.58,.86),[p[2]*.30,p[1]*.30]);
  }
  for(let i=0;i<n-1;i++)b.quad(i,edge+i,edge+i+1,i+1,true);
  for(let i=0;i<=5;i++){const xx=x+i*.23,w=lerp(1.03,1.10,i/5);for(const z of [-w,0,w])floor.point([xx,y+.035*i/5,z],[.80,.82,.82,1],[xx*.24,z*.24]);}
  for(let i=0;i<5;i++)for(let j=0;j<2;j++){const a=i*3+j,c=a+3;floor.quad(a,c,c+1,a+1);}
  return {arch:b,floor};
}
export function paintCaveApproach(painted,mouth){
  if(!mouth)return painted;
  // Renderer-only stamp on the actual terrain mask: no floating decal,
  // overlapping triangles, extra draw call or changed outdoor height.
  const {x,z}=mouth,step=terrainExtent*2/dirtMaskSize,toIndex=v=>Math.max(0,Math.min(dirtMaskSize-1,Math.floor((v+terrainExtent)/step)));
  for(let j=toIndex(z-2.1);j<=toIndex(z+2.1);j++)for(let i=toIndex(x-2.7);i<=toIndex(x+3.05);i++){
    const wx=(i+.5)*step-terrainExtent,wz=(j+.5)*step-terrainExtent,u=wx-x,v=wz-z;
    const d=Math.hypot((u-.55)/2.4,v/1.5)+.07*Math.sin(u*4+v*3.4)+.06*Math.cos(v*5-u*3);
    const apron=1-smooth((d-.62)/.40),bankD=Math.hypot((u+1.03)/1.63,v/1.89)+.075*Math.sin(v*4.5+u*2),bank=(1-smooth((bankD-.62)/.43))*.92,amount=Math.max(apron,bank),rock=Math.max(apron*(.50+.42*(1-smooth((u-.3)/1.6))),bank*.94);
    if(amount<=0)continue;
    const k=j*dirtMaskSize+i;painted.dirt[k]=Math.max(painted.dirt[k],Math.round(amount*255));painted.rock[k]=Math.min(painted.dirt[k],Math.max(painted.rock[k],Math.round(rock*255)));
  }
  return painted;
}
// Camera-space classification: unlike a narrow line cutout, a whole near
// section recedes while the floor silhouette and far rock remain readable.
export function foregroundWallAmount(h,eye,actor){
  if(!actor)return 0;
  const dx=eye.x-actor.x,dz=eye.z-actor.z,d=Math.hypot(dx,dz),wx=h.x-actor.x,wz=h.z-actor.z,r=Math.hypot(wx,wz);
  if(d<.03||r>Math.max(3.4,d+2.0))return 0;
  const forward=(wx*dx+wz*dz)/d,side=Math.abs(wx*dz-wz*dx)/d;
  // Feather across adjacent sections as the player moves. No on/off
  // classification at the edge of the camera-facing half of the cave.
  const width=1.55+Math.max(0,forward)*.75;
  const coverage=smooth((forward+.42)/.64)*(1-smooth((side-width+.24)/.75))*(1-smooth((r-d-1.1)/.9));
  // The exact body intersection guarantees clearance even on a steep orbit.
  return Math.max(coverage,hullObstructsBody(h,eye,actor)?1:0);
}
// Use a dead band so a player hovering near a panel boundary cannot
// repeatedly reverse its fade. Settled walls are fully opaque or hidden.
export const caveCutawayTarget=(coverage,hidden=false)=>hidden?Number(coverage>.30):Number(coverage>=.68);
// A continuous side is the unit of presentation, never individual hulls.
// Only its actual obstruction or a camera on that side opens the ridge.
export function caveSideCoverage(hulls,eye,actor,section=caveSection){
  if(!hulls.length)return 0;
  if(hulls.some(h=>hullObstructsBody(h,eye,actor)))return 1;
  const side=hulls[0].face,sec=section(eye.x);
  if(side*(eye.z-sec.center)<sec.width*.72)return 0;
  return Math.max(...hulls.map(h=>foregroundWallAmount(h,eye,actor)));
}
export const foregroundWall=(h,eye,actor)=>foregroundWallAmount(h,eye,actor)>.5;
function endWallPoint(x,side,s,f,row){
  const z=s.center+f*(s.width+.18),[height,offset]=bands[row];
  return [x+side*(offset+.065*Math.abs(Math.sin(z*2.7+row*.62))),s.y+height+.12*Math.sin(f*3.4)*smooth(height/2),z];
}
export function endWall(h,upper){
  const back=h.id==="cave:back",x=caveOrigin+(back?0:14),s=caveSection(x),side=back?-1:1,b=builder(),first=upper?capLevel:0,last=upper?bands.length-1:capLevel,cols=last-first+1,n=8;
  for(let i=0;i<=n;i++){
    const f=i/n*2-1,z=s.center+f*(s.width+.18);
    for(let row=first;row<=last;row++){
      const [height]=bands[row],p=endWallPoint(x,side,s,f,row);
      b.point(p,tone(x,smooth(height/3),.88+.08*Math.cos(z*2.1+row*.63)),[z*.31,p[1]*.31]);
    }
  }
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,c=(i+1)*cols+j;b.quad(a,c,c+1,a+1,!back);}
  return b;
}
export function endRim(h,upper){
  const back=h.id==="cave:back",x=caveOrigin+(back?0:14),s=caveSection(x),side=back?-1:1,b=builder(),row=upper?bands.length-1:capLevel,n=8,cols=4;
  for(let i=0;i<=n;i++){
    const f=i/n*2-1,p=endWallPoint(x,side,s,f,row),base=endWallPoint(x,side,s,f,capLevel),z=p[2];
    for(const [j,q] of [[0,p],[1,[p[0]+side*.65,p[1]-.05,z]],[2,[base[0]+side*1.35,lerp(p[1],base[1],.55),z]],[3,[base[0]+side*1.70,base[1]-.36,z]]])
      b.point(q,tone(x,.34-j*.07,.69-j*.11),[q[0]*.30,q[2]*.30]);
  }
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,c=(i+1)*cols+j;b.quad(a,c,c+1,a+1,!back);}
  return b;
}
// Deliberate, chunky tapered roots in one batch, unlit pigment detail
// receives the same cave and torch lights as the rocks.
export function rootShape(paths){
  const b=builder(),sides=6;
  for(const path of paths){
    const start=b.positions.length/3;
    for(let i=0;i<path.length;i++){
      const [x,y,z,r]=path[i],a=path[Math.max(0,i-1)],c=path[Math.min(path.length-1,i+1)],dx=c[0]-a[0],dy=c[1]-a[1],dz=c[2]-a[2],l=Math.hypot(dx,dy,dz)||1;
      const tx=dx/l,ty=dy/l,tz=dz/l,n=Math.hypot(tz,tx)||1,ux=tz/n,uz=-tx/n,vy=tz*ux-tx*uz,vx=ty*uz,vz=-ty*ux;
      for(let j=0;j<sides;j++){const a=j/sides*Math.PI*2,t=j/sides,p=[x+r*(ux*Math.cos(a)+vx*Math.sin(a)),y+r*vy*Math.sin(a),z+r*(uz*Math.cos(a)+vz*Math.sin(a))],shade=.78+.15*Math.sin(a+.5);
        b.point(p,[.47*shade,.32*shade,.24*shade,1],[t,i*.2]);}
    }
    for(let i=1;i<path.length;i++)for(let j=0;j<sides;j++){const a=start+(i-1)*sides+j,c=start+i*sides+j,k=(j+1)%sides;b.quad(a,start+(i-1)*sides+k,start+i*sides+k,c);}
  }
  return b;
}

export function hullObstructsBody(h,eye,actor){
  for(const y of [actor.y+.72,actor.y+1.35]){
    const dx=eye.x-actor.x,dz=eye.z-actor.z,dy=eye.y-y;
    let enter=.015,exit=.98;
    for(const e of h.edges){
      const n=e.nx*dx+e.nz*dz,v=e.offset-actor.x*e.nx-actor.z*e.nz;
      if(Math.abs(n)<1e-7){if(v<0){enter=2;break;}continue;}
      const t=v/n;if(n>0)exit=Math.min(exit,t);else enter=Math.max(enter,t);if(enter>exit)break;
    }
    if(enter>exit)continue;
    const lo=Math.min(y+dy*enter,y+dy*exit),hi=Math.max(y+dy*enter,y+dy*exit);
    if(lo<h.maxY+.035&&hi>h.minY-.035)return true;
  }
  return false;
}

// One continuous dark rock mass underneath all variable-height cutaways.
// The seam between two adjacent wall panels is a solid cut face, never
// a black slot into the void. Leave the exit aperture physically clear.
export function continuousRockApron(){
  const b=builder(),path=[];
  // Start at one side of the entrance, wrap around the cave back and
  // finish on the other side. The continuous strip intentionally stays
  // open across the threshold so the vestibule floor joins the chamber.
  for(const side of [-1,1]){
    const stations=wallStations();
    const uvs=side<0?stations.reverse():stations;
    for(const x of uvs){
      const p=wallPoint(x,side,capLevel),d=[0,side];
      path.push({p,d});
    }
    if(side<0){
      const s=caveSection(caveOrigin);
      for(let i=0;i<=8;i++){const f=i/8*2-1,p=endWallPoint(caveOrigin,-1,s,f,capLevel);path.push({p,d:[-1,0]});}
    }
  }
  const rings=4;
  for(const {p,d} of path){
    const shake=.08*Math.sin(p[0]*1.9+p[2]*2.7);
    for(const [r,drop,c] of [[-.025,0,[.54,.55,.61,1]],[.48,.08,[.38,.40,.48,1]],[1.25,.24,[.20,.22,.29,1]],[2.0,.72,[.07,.083,.12,1]]]){
      const q=[p[0]+d[0]*(r+shake*r),p[1]-drop,p[2]+d[1]*(r+shake*r)];
      b.point(q,c,[q[0]*.28,q[2]*.28]);
    }
  }
  for(let i=1;i<path.length;i++)for(let j=0;j<rings-1;j++){const a=(i-1)*rings+j,c=i*rings+j;b.quad(a,c,c+1,a+1);}
  return b;
}
// An opaque recessed skirt closes the sub-centimetre gaps between the
// walkable floor and irregular wall feet, including the cave back.
// It is not a second walk surface: it starts just underneath floor level.
export function passageFloorSeal(stations,section,color=x=>tone(x,.05,.79)){
  const b=builder();
  for(const side of [-1,1]){
    const start=b.positions.length/3;
    for(const x of stations){const s=section(x),edge=s.center+side*s.width;for(const r of [-.055,.25]){const z=edge+side*r;b.point([x,s.y-.018,z],color(x),[x*.24,z*.24]);}}
    for(let i=1;i<stations.length;i++){const a=start+(i-1)*2,c=a+2;b.quad(a,c,c+1,a+1,side<0);}
  }
  return b;
}
export function floorSeal(){
  const b=passageFloorSeal(wallStations(),caveSection);
  const start=b.positions.length/3,s=caveSection(caveOrigin);
  for(const x of [caveOrigin-.26,caveOrigin+.055])for(const z of [s.center-s.width-.23,s.center+s.width+.23])b.point([x,s.y-.018,z],tone(x,.05,.79),[x*.24,z*.24]);
  b.quad(start,start+2,start+3,start+1);
  return b;
}
// Flowstone lips and blunt stalactites on the far wall, attached to its
// own rock. They occupy overhead/nonwalkable space and are visual only.
export function caveDripContact(x){
  const sec=caveSection(x);
  return {x,z:sec.center+sec.width-.23,y:sec.y+1.76,floor:sec.y};
}
export function wallFormations(h){
  const b=builder();if(h.face!==1)return b;
  for(const u of caveWetSeams){
    if(u<h.minX||u>=h.maxX)continue;
    // A ribbed tongue of limestone at each seepage seam, irregular but
    // contiguous and attached to the actual rock instead of floating cones.
    for(let k=0;k<3;k++){
      const x=u+(k-1)*.30,s=caveSection(x),edge=s.center+s.width,
        start=b.positions.length/3,n=7,base=s.y+2.82,tip=s.y+(k===1?1.76:2.08+.12*k);
      const rings=[[base+.20,.28],[base-.11,.27],[lerp(base,tip,.52),.19],[tip,.045]];
      for(let j=0;j<rings.length;j++){
        const [y,r]=rings[j];
        for(let i=0;i<n;i++){
          const a=i/n*Math.PI*2,p=[x+Math.cos(a)*r,y+.018*Math.sin(i*2),edge+.03-.11*j+Math.sin(a)*r*.72],
            v=.82+.045*Math.cos(i*1.7)+j*.025;
          b.point(p,[v*1.05,v*.99,v*.88,1],[p[0]*.29,p[1]*.29]);
        }
      }
      for(let j=1;j<rings.length;j++)for(let i=0;i<n;i++){
        const a=start+(j-1)*n+i,bj=start+(j-1)*n+(i+1)%n;b.quad(a,bj,bj+n,a+n);
      }
      const last=start+(rings.length-1)*n;for(let i=1;i<n-1;i++)b.indices.push(last,last+i+1,last+i);
    }
  }
  return b;
}
