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

export const ruinKinds=["fieldstone","hewn","megalithic"];
const palettes={
  fieldstone:[stonePalette.gray,stonePalette.dustyTan,stonePalette.gray,stonePalette.olive],
  hewn:[stonePalette.dustyTan,stonePalette.dustyTan,stonePalette.dustyTan,stonePalette.dustyTan,stonePalette.gray,stonePalette.chalk],
  megalithic:[stonePalette.slate,stonePalette.gray,stonePalette.gray,stonePalette.olive]
};
const hints=[[-12,-26],[-32,8],[28,25]],radii=[4.75,5.25,4.25];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

// The same pieces compose deliberately uneven courses, snapped hewn
// masonry and monumental stones. Each group has real exterior triangles
// and a convex footprint (never span a doorway with a wall hull).
export function composeRuin(site,seed){
  const r=randomStream(seed),parts=[],groups=new Map(),c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  const world=(x,z)=>({x:site.x+x*c+z*s,z:site.z-x*s+z*c});
  const y=site.foundation;
  function piece(group,shape,x,z,bottom,width,height,depth,{yaw=0,pitch=0,roll=0,moss=r()<.56,exposed=true,overhead=false}={}){
    const p=world(x,z),id=site.id+":stone-"+parts.length;
    if(bottom<=0&&Math.abs(roll)<.05&&Math.abs(pitch)<.05){
      // Extend buried foundations to the lowest terrain corner while
      // leaving the authored upper course exactly level.
      const floor=Math.min(terrainHeight(p.x,p.z),...[-1,1].flatMap(a=>[-1,1].map(b=>{
        const q=world(x+a*width*.48,z+b*depth*.48);return terrainHeight(q.x,q.z);
      })))-.07;
      const gap=Math.max(0,y+bottom-floor);bottom-=gap;height+=gap;
    }
    // For rotated arch voussoirs bottom means centered in the radial ring;
    // their precise world vertices use the same mesh transform as rendering.
    const spec={...p,id,ruinId:site.id,shape,scale:[width,height,depth],rotation:[pitch,site.yaw+yaw,roll],fixedY:y+bottom+height*.5,
      burial:0,color:palettes[site.kind][Math.floor(r()*palettes[site.kind].length)],bands:false,moss,mossTufts:exposed&&r()<.24};
    if(bottom<0&&Math.abs(roll)>.05)delete spec.fixedY;
    parts.push(spec);
    let g=groups.get(group);if(!g)groups.set(group,g={parts:[],overhead});
    g.parts.push(spec);return spec;
  }
  function wall(group,x,z,length,rows,yaw,rough){
    const n=Math.max(2,Math.round(length/(rough?.76:.87))),w=length/n,h=rough?.40:.43;
    for(let k=0;k<rows;k++){
      // Stagger the joins but keep the footprint straight and do not
      // leave an unsupported block on a broken wall top.
      const last=n-(k===rows-1&&rows>1?1:0);
      for(let j=0;j<last;j++){
        const along=(j-(n-1)/2)*w+(k%2?w*.17:0);
        const px=x+Math.cos(yaw)*along,pz=z-Math.sin(yaw)*along,top=k===rows-1||j>=n-1;
        piece(group,rough?"fieldstone":"block",px,pz,k*h-.16,w*(rough?1.06:1.01),h*(rough?(.93+r()*.14):1.02),rough?.66:.70,
          {yaw:yaw+(rough?(r()-.5)*.12:0),moss:r()<(top?.64:.34),exposed:top});
      }
    }
  }
  function pier(group,x,z,rough,height=2.35){
    const rows=rough?5:5,h=height/rows;
    for(let i=0;i<rows;i++)piece(group,rough?"fieldstone":"block",x+(rough?(r()-.5)*.055:0),z,i*h-.15,rough?.79:.78,h*1.04,.82,
      {yaw:(rough?(r()-.5)*.10:0),exposed:i===rows-1,moss:r()<.40});
  }
  if(site.kind==="fieldstone"){
    wall("back",0,1.95,4.8,3,0,true);
    wall("west",-2.25,.15,3.2,2,Math.PI/2,true);
    wall("east",2.25,.65,2.35,2,Math.PI/2,true);
    pier("gate-left",-1.05,-1.65,true);pier("gate-right",1.05,-1.65,true);
    piece("lintel","capstone",0,-1.65,2.18,2.98,.47,.88,{overhead:true,moss:true});
    piece("fallen","fieldstone",2.03,-1.62,-.11,.88,.50,.72,{yaw:.3,moss:true});
    site.cache=world(-1.38,1.10);site.entry=world(0,-2.65);site.interior=world(0,.02);
  }else if(site.kind==="hewn"){
    wall("back",0,2.13,5.5,3,0,false);
    wall("west",-2.56,.45,3.12,2,Math.PI/2,false);
    wall("east",2.56,.98,2.20,1,Math.PI/2,false);
    // Low side terrace and broad step make the ruin a physical play space.
    piece("step","block",1.40,.45,-.10,1.14,.38,.83,{moss:false});
    piece("terrace","block",1.40,1.21,-.12,1.32,.72,.83,{moss:true});
    pier("gate-left",-1.34,-1.82,false,2.35);pier("gate-right",1.34,-1.82,false,2.35);
    const radius=1.34,spring=2.21,n=7,outer=radius+.22;
    for(let j=0;j<n;j++){
      const theta=-Math.PI/2+(j+.5)*Math.PI/n;
      piece("arch","wedge",Math.sin(theta)*radius,-1.82,spring+Math.cos(theta)*radius-.22,
        2*outer*Math.sin(Math.PI/(2*n))*.995,.44,.83,{roll:-theta,overhead:true,moss:j===2||j===4,exposed:j===3});
    }
    piece("column-base","capstone",-1.40,1.05,-.13,.83,.32,.83,{moss:true});
    piece("column","column",-1.40,1.05,.17,.66,1.03,.66,{moss:false});
    piece("fallen-column","column",1.96,-.95,-.24,.63,1.18,.63,{roll:Math.PI/2,moss:true});
    site.cache=world(-1.85,.16);site.entry=world(0,-2.92);site.interior=world(0,.05);
  }else{
    // An old trilithon and incomplete circle, not a second stone house.
    for(const [i,x,z,h] of [[0,-1.2,-1.45,2.70],[1,1.2,-1.45,2.70],[2,-2.5,.45,1.85],[3,-1.45,2.25,2.45],[4,.94,2.6,2.55],[5,2.48,.92,1.72]]){
      piece("monolith-"+i,"standingSlab",x,z,-.17,.85+r()*.15,h,.79+r()*.14,{yaw:(r()-.5)*.45,moss:i%2===0});
    }
    piece("lintel","capstone",0,-1.45,2.40,3.30,.58,.94,{overhead:true,moss:true});
    piece("altar","capstone",0,1.27,-.12,1.36,.43,.96,{moss:true,yaw:.14});
    piece("fallen","standingSlab",2.00,-.66,-.27,.78,1.42,.72,{roll:Math.PI*.47,yaw:.42,moss:true});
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
export function generateRuins(seed,occupied=[]){
  const sites=[],parts=[],hulls=[];
  for(let i=0;i<ruinKinds.length;i++){
    const kind=ruinKinds[i],radius=radii[i],hint=hints[i],rng=randomStream(coordinateSeed(seed,i,0,0x7a190));
    const candidates=trailSegments.map((segment,index)=>({segment,index,rank:Math.hypot((segment.a[0]+segment.b[0])*.5-hint[0],(segment.a[1]+segment.b[1])*.5-hint[1])+rng()*.65})).sort((a,b)=>a.rank-b.rank);
    let placed=null;
    for(const {segment,index} of candidates){
      const dx=segment.b[0]-segment.a[0],dz=segment.b[1]-segment.a[1],len=Math.hypot(dx,dz)||1;
      const mx=(segment.a[0]+segment.b[0])*.5,mz=(segment.a[1]+segment.b[1])*.5;
      for(const gap of [1.10,2.0,3.0])for(const side of [i%2?1:-1,i%2?-1:1]){
        if(placed)continue;
        const d=radius+segment.width+gap,x=mx+dz/len*d*side,z=mz-dx/len*d*side;
        if(Math.max(Math.abs(x),Math.abs(z))<campExtent+radius+.15||Math.max(Math.abs(x),Math.abs(z))+radius+.8>playableExtent||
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
