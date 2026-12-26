import { seatTerrain } from "./terrain.js";
const stoneOutline = [
    [-0.46, -0.06], [-0.32, -0.29], [0.07, -0.34],
    [0.40, -0.18], [0.44, 0.10], [0.15, 0.31], [-0.29, 0.25]
  ];
const stoneRings = [
    [-0.23, 0.73, -0.015, 0.015],
    [-0.025, 1, 0, 0],
    [0.23, 0.68, 0.055, -0.035]
  ];

// One loft for loose stones and authored, differently shaped boulder families.
export function stoneGeometry(outline=stoneOutline,rings=stoneRings){
  const positions=rings.flatMap(([y,scale,dx,dz,tx=0,tz=0])=>
    outline.flatMap(([x,z])=>[x*scale+dx,y+x*tx+z*tz,z*scale+dz]));
  const indices=[],sides=outline.length;
  for(let ring=0;ring<rings.length-1;ring++)for(let j=0;j<sides;j++){
    const a=ring*sides+j,b=ring*sides+(j+1)%sides,c=b+sides,d=a+sides;
    indices.push(a,b,c,a,c,d);
  }
  const top=(rings.length-1)*sides;
  for(let j=1;j<sides-1;j++)indices.push(0,j+1,j,top,top+j,top+j+1);
  return {positions,indices,sides,rings};
}

// Shape is authored through silhouettes and offset/tilted cross sections, not
// unrestricted vertex noise. The original loose-stone loft uses this same builder.
export const rockGeometry={
  round: stoneGeometry(
    [[-.46,-.10],[-.29,-.35],[.04,-.43],[.36,-.29],[.48,.04],[.28,.35],[-.04,.42],[-.37,.27]],
    [[-.25,.59,0,0],[-.12,.98,-.015,.01],[.11,.96,.02,0],[.25,.52,.035,-.025]]),
  stepping: stoneGeometry(
    [[-.49,-.12],[-.32,-.38],[.12,-.43],[.46,-.24],[.49,.13],[.23,.40],[-.24,.39],[-.46,.18]],
    [[-.25,.77,0,0],[-.13,1,0,0],[.13,.98,0,0],[.19,.86,.012,-.009]]),
  slab: stoneGeometry(
    [[-.49,-.23],[-.23,-.35],[.26,-.32],[.49,-.10],[.40,.25],[-.02,.32],[-.43,.22]],
    [[-.085,.86,0,0],[-.045,1,0,0],[.014,.97,-.006,.006],[.085,.85,.025,-.018,.025,-.018]]),
  upright: stoneGeometry(
    [[-.34,-.20],[-.08,-.32],[.28,-.25],[.39,.03],[.14,.31],[-.28,.26]],
    [[-.32,.76,0,0],[-.14,1,-.04,.01],[.18,.84,.035,.02],[.32,.47,.065,-.05,.07,.02]]),
  fractured: stoneGeometry(
    [[-.48,-.12],[-.21,-.39],[.28,-.27],[.49,.02],[.13,.36],[-.40,.25]],
    [[-.22,.84,0,0],[-.065,1,0,0],[.025,.94,-.025,.018,.15,-.04],[.23,.69,-.07,.035,.20,-.13]]),
  irregular: stoneGeometry(
    [[-.47,-.05],[-.34,-.32],[.12,-.39],[.30,-.22],[.49,.07],[.30,.26],[-.15,.37],[-.42,.24]],
    [[-.23,.74,-.025,.018],[-.09,1,0,0],[.10,.85,-.07,.04,.10,.04],[.23,.50,-.10,.04,-.07,.05]])
};

// A compact masonry kit, using the same low-poly loft and mineral atlas
// as natural rocks. Dimensions are normalized to a one-unit stone.
const blockOutline=[[-.43,-.50],[.43,-.50],[.50,-.43],[.50,.43],[.43,.50],[-.43,.50],[-.50,.43],[-.50,-.43]];
const octagon=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4)*.5,Math.sin(i*Math.PI/4)*.5]);
const masonryRings=[[-.50,.97,0,0],[-.44,1,0,0],[.44,1,0,0],[.50,.96,0,0]];
export const masonryGeometry={
  fieldstone:stoneGeometry([[-.50,-.28],[-.40,-.49],[.30,-.49],[.50,-.31],[.48,.30],[.30,.49],[-.35,.46],[-.50,.27]],
    [[-.50,.91,0,0],[-.37,.99,-.01,0],[.34,1,.012,.01],[.50,.91,.015,-.012]]),
  block:stoneGeometry(blockOutline,masonryRings),
  wedge:stoneGeometry(blockOutline,[[-.50,.70,0,0],[-.42,.74,0,0],[.42,1,0,0],[.50,.96,0,0]]),
  standingSlab:stoneGeometry([[-.48,-.32],[-.20,-.49],[.38,-.43],[.50,-.07],[.37,.44],[-.28,.48],[-.50,.19]],
    [[-.50,.92,0,0],[-.41,1,0,0],[.29,.94,.015,0],[.50,.78,.035,-.025,.13,-.065]]),
  capstone:stoneGeometry([[-.49,-.33],[-.33,-.49],[.34,-.46],[.50,-.24],[.47,.30],[.21,.49],[-.38,.43],[-.50,.16]],
    [[-.50,.86,0,0],[-.30,1,0,0],[.30,.97,.01,-.01],[.50,.82,-.025,.012]]),
  column:stoneGeometry(octagon,[[-.50,.92,0,0],[-.42,1,0,0],[.42,.86,0,0],[.50,.80,0,0]])
};
Object.assign(rockGeometry,masonryGeometry);

// Same yaw/pitch/roll and burial as the placed rigid mesh. Pure world-space
// vertices support collision footprints and ecology surface anchors.
export function rockWorldVertices(rock,surface=0){
  const [pitch,yaw,roll]=rock.rotation,[sx,sy,sz]=rock.scale;
  const cp=Math.cos(pitch),sp=Math.sin(pitch),cy=Math.cos(yaw),sn=Math.sin(yaw),cr=Math.cos(roll),sr=Math.sin(roll);
  const vertices=(rockGeometry[rock.shape]??rockGeometry.round).positions,points=[];
  let min=Infinity,max=-Infinity;
  for(let i=0;i<vertices.length;i+=3){
    const x=vertices[i]*sx,y=vertices[i+1]*sy,z=vertices[i+2]*sz;
    const a=x*cr-y*sr,b=x*sr+y*cr,c=b*sp+z*cp,h=b*cp-z*sp;
    points.push({x:rock.x+a*cy+c*sn,y:h,z:rock.z-a*sn+c*cy});
    min=Math.min(min,h);max=Math.max(max,h);
  }
  const lift=rock.fixedY??seatTerrain(points,rock.x,rock.z,surface,.002+(max-min)*(rock.burial??0)).lift;
  for(const p of points)p.y+=lift;
  return points;
}

// Select a point on an actual top-cap triangle, away from its corners.
export function sampleRockTop(rock,surface,random,points=rockWorldVertices(rock,surface)){
  const geo=rockGeometry[rock.shape]??rockGeometry.round;
  const top=(geo.rings.length-1)*geo.sides,j=1+Math.floor(random()*(geo.sides-2));
  const [a,b,c]=[points[top],points[top+j],points[top+j+1]];
  const u=.16+random()*.56,v=(1-u)*(.18+random()*.64),w=1-u-v;
  return {x:a.x*u+b.x*v+c.x*w,y:a.y*u+b.y*v+c.y*w,z:a.z*u+b.z*v+c.z*w};
}

// Retain authored widest/bottom/top cross sections and sample the original
// silhouette rather than inventing a new rock or changing collision.
export function rockDetailGeometry(geo,detail=0){
  if(!detail)return geo;
  const sourceSides=geo.sides,n=geo.rings.length;
  const rings=[0,1,n-1];
  const wanted=detail===1?sourceSides:Math.max(4,Math.ceil(sourceSides*(detail===2?.75:.60)));
  const sectors=Array.from({length:wanted},(_,i)=>Math.floor(i*sourceSides/wanted));
  const positions=rings.flatMap(k=>sectors.flatMap(j=>geo.positions.slice((k*sourceSides+j)*3,(k*sourceSides+j+1)*3)));
  const indices=[],sides=wanted;
  for(let k=0;k<rings.length-1;k++)for(let j=0;j<sides;j++){
    const a=k*sides+j,b=k*sides+(j+1)%sides,c=b+sides,d=a+sides;indices.push(a,b,c,a,c,d);
  }
  const top=(rings.length-1)*sides;
  for(let j=1;j<sides-1;j++)indices.push(0,j+1,j,top,top+j,top+j+1);
  return {positions,indices,sides,rings:rings.map(k=>geo.rings[k]),sectors,sourceSides};
}
