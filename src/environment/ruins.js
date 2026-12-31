// Authored local prefab compositions; one deterministic site selection,
// one material/geometry family, and one immutable solid hull per
// contiguous architectural segment. No live object physics or scene data.
import { masonryGeometry,rockWorldVertices } from "./rock-geometry.js";
import { stonePalette } from "../game/catalog.js";
import { randomStream } from "./generation.js";
import { coordinateSeed } from "./landscape.js";
import { terrainHeight,terrainSlope,clearOfTrails,clearOfWater,trailSegments,campExtent,playableExtent } from "./terrain.js";
import { solidHull } from "../game/collision.js";
import { chunkAt } from "../game/spatial.js";
import {referenceGeography} from "./world-geography.js";

export const ruinKinds=["fieldstone","hewn","megalithic"];
// Each precinct reads as one local stone source. Individual blocks vary
// subtly through pigment, not alternating unrelated minerals.
const palettes={fieldstone:stonePalette.gray,hewn:stonePalette.dustyTan,megalithic:stonePalette.slate};
// Deliberate destinations: the gorge divides two elevated precincts,
// while the megalithic clearing stays in the lower eastern woodland.
const suitable=(rule,x,z,y)=>(rule.minX==null||x>=rule.minX)&&
  (rule.minZ==null||z>=rule.minZ)&&(rule.maxZ==null||z<=rule.maxZ)&&
  (rule.minY==null||y>=rule.minY)&&(rule.minDistance==null||Math.hypot(x,z)>=rule.minDistance);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

// The same pieces compose deliberately uneven courses, snapped hewn
// masonry and monumental stones. Each group has real exterior triangles
// and a convex footprint (never span a doorway with a wall hull).
export function composeRuin(site,seed){
  const r=randomStream(seed),parts=[],groups=new Map(),c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  const world=(x,z)=>({x:site.x+x*c+z*s,z:site.z-x*s+z*c});
  const y=site.foundation;
  function piece(group,shape,x,z,bottom,width,height,depth,{yaw=0,pitch=0,roll=0,moss=r()<.56,exposed=true,overhead=false,burial=.18}={}){
    const p=world(x,z),id=site.id+":stone-"+parts.length,grounded=bottom<=0;
    if(bottom<=0&&Math.abs(roll)<.05&&Math.abs(pitch)<.05){
      // Extend buried foundations to the lowest terrain corner while
      // leaving the authored upper course exactly level.
      const floor=Math.min(terrainHeight(p.x,p.z),...[-1,1].flatMap(a=>[-1,1].map(b=>{
        const q=world(x+a*width*.48,z+b*depth*.48);return terrainHeight(q.x,q.z);
      })))-.14;
      const gap=Math.max(0,y+bottom-floor);bottom-=gap;height+=gap;
    }
    // For rotated arch voussoirs bottom means centered in the radial ring;
    // their precise world vertices use the same mesh transform as rendering.
    const spec={...p,id,ruinId:site.id,shape,scale:[width,height,depth],rotation:[pitch,site.yaw+yaw,roll],fixedY:y+bottom+height*.5,
      burial:0,grounded,ruinBase:y,pigment:.96+r()*.08,color:palettes[site.kind],bands:false,moss,mossTufts:exposed&&r()<.24};
    if(grounded&&(Math.abs(roll)>.05||Math.abs(pitch)>.05)){delete spec.fixedY;spec.burial=burial;}
    parts.push(spec);
    let g=groups.get(group);if(!g)groups.set(group,g={parts:[],overhead});
    g.parts.push(spec);return spec;
  }
  // Variable-sized neighboring stones share a course, with offset joints
  // and enough overlap to read as masonry rather than individual pebbles.
  function wall(group,x,z,length,rows,yaw,rough){
    const h=rough?.37:.42;
    for(let k=0;k<rows;k++){
      const start=-length*.5+(k===rows-1&&rows>1?(rough?.22:.12):0);
      const end=length*.5-(k===rows-1&&rows>1?(rough?.92:.63):0);
      const n=Math.max(2,Math.round((end-start)/(rough?1.06:.91)));
      const weights=Array.from({length:n},(_,j)=>.82+r()*.36+(j===0?(k%2?.31:-.12):0));
      const total=weights.reduce((sum,w)=>sum+w,0);let cursor=start;
      for(let j=0;j<n;j++){
        const w=(end-start)*weights[j]/total,along=cursor+w*.5;cursor+=w;
        const px=x+Math.cos(yaw)*along,pz=z-Math.sin(yaw)*along,top=k===rows-1||j===n-1;
        piece(group,rough?"fieldstone":"block",px,pz,k*h-.18,w*(rough?1.14:1.045),h*(rough?1.06+r()*.08:1.045),
          (rough?.80:.73)*(k===0?1.13:1),
          {yaw:yaw+(rough?(r()-.5)*.075:0),moss:r()<(top?.62:.15),exposed:top});
      }
    }
  }
  function pier(group,x,z,rough,height=2.35){
    const rows=6,h=height/rows;
    for(let i=0;i<rows;i++){
      const bottom=i*h-.18,wide=(rough?1.08:.85)*(i===0?1.16:1),depth=rough?1.0:.84;
      // Alternate full tie stones and two overlapping masonry blocks;
      // occasional offsets keep the joints from forming vertical seams.
      if(rough&&i%2===1&&i<rows-1){
        const split=.46+r()*.10;
        for(const [left,right] of [[-wide*.5,-wide*.5+wide*split],[-wide*.5+wide*split,wide*.5]])
          piece(group,"fieldstone",x+(left+right)*.5,z,bottom,(right-left)*1.15,h*1.09,depth,{moss:false,exposed:false});
      }else piece(group,rough?"fieldstone":"block",x+(r()-.5)*.035,z,bottom,wide,h*1.075,depth,
        {yaw:rough?(r()-.5)*.06:0,exposed:i===rows-1,moss:i===rows-1||i===0&&r()<.65});
    }
  }
  const rubble=(group,x,z,w,h,d,yaw=0)=>piece(group,"fieldstone",x,z,-.12,w,h,d,{yaw,roll:.15,pitch:.08,moss:true,burial:.27});
  if(site.kind==="fieldstone"){
    wall("back",0,1.95,4.8,3,0,true);
    wall("west",-2.25,.15,3.2,2,Math.PI/2,true);
    wall("east",2.25,.65,2.35,2,Math.PI/2,true);
    pier("gate-left",-1.17,-1.65,true);pier("gate-right",1.17,-1.65,true);
    piece("lintel","capstone",0,-1.65,2.16,3.52,.49,1.05,{overhead:true,moss:true});
    rubble("fallen",2.08,-1.59,1.08,.39,.76,.30);
    // This fallen stone is embedded in the low end of the west course.
    // It is the same contiguous support, not a second blocking hull.
    rubble("west",-2.2,-1.09,.68,.27,.51,-.28);
    rubble("rubble-east",2.72,-.69,.63,.29,.49,.70);
    site.cache=world(-1.38,1.10);site.entry=world(0,-2.65);site.interior=world(0,.02);
  }else if(site.kind==="hewn"){
    wall("back",0,2.13,5.5,3,0,false);
    wall("west",-2.56,.45,3.12,2,Math.PI/2,false);
    wall("east",2.56,.98,2.20,1,Math.PI/2,false);
    // Continuous stair run, each riser sits on the ground and touches
    // the next; no isolated levitating treads.
    for(let i=0;i<3;i++)piece("stair","block",1.60,.15+i*.49,-.15,1.43,.42+i*.27,.55,
      {moss:i===2,exposed:true});
    pier("gate-left",-1.34,-1.82,false,2.39);pier("gate-right",1.34,-1.82,false,2.39);
    const radius=1.34,spring=2.21,n=7,outer=radius+.22;
    for(let j=0;j<n;j++){
      const theta=-Math.PI/2+(j+.5)*Math.PI/n;
      piece("arch","wedge",Math.sin(theta)*radius,-1.82,spring+Math.cos(theta)*radius-.22,
        2*outer*Math.sin(Math.PI/(2*n))*1.012,.44,.85,{roll:-theta,overhead:true,moss:j===2||j===4,exposed:j===3});
    }
    piece("column-base","capstone",-1.40,1.05,-.13,.94,.32,.89,{moss:true});
    piece("column","column",-1.40,1.05,.17,.73,.91,.69,{moss:false});
    piece("fallen-column","column",1.96,-.95,-.24,.63,1.18,.63,{roll:Math.PI/2,moss:true,burial:.20});
    rubble("fallen-block",-2.13,-1.10,.69,.32,.56,.42);
    site.cache=world(-1.85,.16);site.entry=world(0,-2.92);site.interior=world(0,.05);
  }else{
    // Heavier gate stones and an intentionally incomplete circle with
    // distinct squat, leaning, broad and tall silhouettes.
    for(const [i,x,z,w,h,d,roll,yaw] of [
      [0,-1.24,-1.45,1.15,2.72,.82,0,-.06],
      [1,1.24,-1.45,1.12,2.72,.86,0,.08],
      [2,-2.55,.45,1.35,1.54,.66,-.13,.36],
      [3,-1.53,2.20,.96,2.38,.72,.12,-.22],
      [4,.88,2.50,1.46,1.98,.72,-.08,.28],
      [5,2.52,.91,1.18,1.12,.83,.17,-.35]
    ]){
      piece("monolith-"+i,"standingSlab",x,z,-.18,w,h,d,{yaw,roll,moss:i!==1,burial:.13});
    }
    piece("lintel","capstone",0,-1.45,2.40,3.57,.57,1.04,{overhead:true,moss:true});
    piece("altar","capstone",0,1.25,-.18,1.45,.43,1.08,{moss:true,yaw:.14});
    piece("fallen","standingSlab",2.04,-.65,-.27,.98,1.68,.66,{roll:Math.PI*.47,yaw:.42,moss:true,burial:.32});
    rubble("chip",-2.02,-.72,.74,.30,.59,.32);
    site.cache=world(-1.67,.84);site.entry=world(0,-2.60);site.interior=world(0,0);
  }
  const hulls=[];
  for(const [name,g] of groups){
    const points=[],indices=[];
    for(const p of g.parts){
      const start=points.length;points.push(...rockWorldVertices(p,terrainHeight(p.x,p.z)));indices.push(...masonryGeometry[p.shape].indices.map(i=>i+start));
    }
    const x=g.parts.reduce((a,p)=>a+p.x,0)/g.parts.length,z=g.parts.reduce((a,p)=>a+p.z,0)/g.parts.length;
    const h=solidHull(points,x,z,{id:site.id+":"+name,indices});
    h.kind="ruin";h.ruinId=site.id;if(g.overhead)h.overhead=true;
    hulls.push(h);
  }
  return {site,parts,hulls};
}

// Reserve three small precincts near actual trails, before outer woodland
// proposals. Camp geometry remains unchanged; no route or water is blocked.
export function generateRuins(seed,occupied=[],geography=referenceGeography){
  const sites=[],parts=[],hulls=[];
  for(let i=0;i<ruinKinds.length;i++){
    const kind=ruinKinds[i],rule=geography.ruins[kind],{radius,hint}=rule,rng=randomStream(coordinateSeed(seed,i,0,0x7a190));
    const candidates=trailSegments.map((segment,index)=>({segment,index,rank:Math.hypot((segment.a[0]+segment.b[0])*.5-hint[0],(segment.a[1]+segment.b[1])*.5-hint[1])+rng()*.65})).sort((a,b)=>a.rank-b.rank);
    let placed=null;
    for(const {segment,index} of candidates){
      const dx=segment.b[0]-segment.a[0],dz=segment.b[1]-segment.a[1],len=Math.hypot(dx,dz)||1;
      const mx=(segment.a[0]+segment.b[0])*.5,mz=(segment.a[1]+segment.b[1])*.5;
      for(const gap of [1.10,2.0,3.0])for(const side of [i%2?1:-1,i%2?-1:1]){
        if(placed)continue;
        const d=radius+segment.width+gap,x=mx+dz/len*d*side,z=mz-dx/len*d*side;
        const elevation=terrainHeight(x,z);
        if(!suitable(rule,x,z,elevation)||
          Math.max(Math.abs(x),Math.abs(z))<campExtent+radius+.15||Math.max(Math.abs(x),Math.abs(z))+radius+.8>playableExtent||
          !clearOfWater(x,z,radius+.35)||!clearOfTrails(x,z,radius+.08)||Math.hypot(...terrainSlope(x,z))>.19||
          [...occupied,...sites].some(o=>distance(o,{x,z})<o.radius+radius+.30)||sites.some(o=>distance(o,{x,z})<14))continue;
        const heights=[];for(const a of [0,Math.PI/2,Math.PI,Math.PI*1.5])for(const d of [radius*.48,radius*.75])heights.push(terrainHeight(x+Math.cos(a)*d,z+Math.sin(a)*d));
        if(Math.max(...heights)-Math.min(...heights)>.55)continue;
        // Entrance local -Z faces the path; retain slight seeded variation.
        const yaw=Math.atan2(x-mx,z-mz)+(rng()-.5)*.20;
        const site={id:"ruin-"+kind,kind,x,z,radius,yaw,foundation:Math.max(terrainHeight(x,z),...heights)-.07,chunk:chunkAt(x,z),trail:index};
        placed=composeRuin(site,coordinateSeed(seed,i,index,0x6b31));
      }
      if(placed)break;
    }
    if(!placed)continue;
    sites.push(placed.site);parts.push(...placed.parts);hulls.push(...placed.hulls);
  }
  return {sites,parts,hulls};
}
