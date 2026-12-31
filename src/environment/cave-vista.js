import {builder,caveExitX} from "./cave-shape.js";
import {caveFloor} from "../game/spaces.js";
import {terrainHeight} from "./terrain.js";
import {woodFamilies,treeSpecies} from "./wood-geometry.js";
import {clamp,lerp,smooth} from "../math.js";
import {randomStream} from "./generation.js";
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const color=(c,scale=1)=>[...c.map(v=>clamp(v*scale,0,1)),1];
// A tiny perspective vista constructed from the real nearby terrain, tree
// and bush placements. It is NOT another simulated or rendered forest:
// one static vertex-colored batch behind the aperture, with parallax as
// the player moves. No portal render texture, duplicate actors or shadows.
export function caveVista(layout,mouth,options={}){
  const b=builder(),rng=randomStream((layout.seed^0x39eaa559)>>>0),origin=options.origin??caveExitX+1.15,base=options.base??caveFloor(caveExitX)+.035,dir=options.direction??1,worldStart=mouth.x+dir*1.65,datum=terrainHeight(worldStart,mouth.z);
  const height=(x,z)=>base+(terrainHeight(worldStart+x*dir,mouth.z+z)-datum)*smooth(x/.85);
  const grass=rgb("#9CDF76"),dirt=rgb("#B5AA78"),sky=rgb("#7FD4E9"),distant=rgb("#78BDA6");
  const rows=14,cols=14,length=13.5,wide=8.6;
  for(let i=0;i<=rows;i++){
    const u=i/rows*length,w=lerp(1.10,wide,smooth(u/2.65));
    for(let j=0;j<=cols;j++){
      const z=(j/cols*2-1)*w,y=height(u,z),path=(1-smooth((Math.abs(z)-.68)/.46))*(1-smooth((u-.4)/3.6)),patch=.90+.10*Math.sin(u*1.7+z*2.2),fog=smooth((u-6)/5)*.29;
      const shade=options.entranceShade?lerp(.52,1,smooth(u/2.35)):1;
      const c=grass.map((v,k)=>lerp(lerp(v*patch,dirt[k],path),distant[k],fog)*shade);
      b.point([origin+u,y,z],color(c),[u*.15,z*.15]);
    }
  }
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,c=a+cols+1;b.quad(a,c,c+1,a+1);}
  // Sky and a distant, soft green horizon are beyond the real miniature
  // terrain, not a luminous color pasted on the doorway itself.
  const z0=-10,z1=10,x=origin+length+.015,y0=base-10,y1=base+9,skyStart=b.positions.length/3;
  for(const [y,c] of [[y0,distant],[base-.5,distant],[base+2.5,rgb("#B1DCD1")],[y1,sky]])for(const z of [z0,z1])b.point([x,y,z],color(c),[0,0]);
  for(let i=0;i<3;i++){const a=skyStart+i*2;b.quad(a,a+2,a+3,a+1);}
  function taperedTrunk(x,z,y,h,r,bark,lean=.1){
    const start=b.positions.length/3,sides=6;
    for(const [dy,rad,shift] of [[0,r*1.25,0],[h*.12,r,0],[h*.68,r*.72,lean*.6],[h,r*.44,lean]]){
      for(let i=0;i<sides;i++){const a=i/sides*Math.PI*2,p=[x+shift+Math.cos(a)*rad,y+dy,z+Math.sin(a)*rad];b.point(p,color(bark,.78+.22*Math.cos(a-.8)),[i/sides,dy]);}
    }
    for(let row=1;row<4;row++)for(let i=0;i<sides;i++){const a=start+(row-1)*sides+i,c=start+(row-1)*sides+(i+1)%sides;b.quad(a,c,c+sides,a+sides);}
  }
  // Low poly, layered leaf silhouettes (not opaque spheres). Face into
  // the aperture; a second crossed card gives shallow parallax volume.
  function leaves(x,y,z,w,h,c,seed,angle=0){
    const n=16,center=b.point([x,y,z],color(c,1.06),[.5,.5]),indices=[];
    for(let i=0;i<n;i++){
      const a=i/n*Math.PI*2,lobe=.88+.12*Math.sin(a*5+seed),u=Math.cos(a)*w*lobe,v=Math.sin(a)*h*(.94+.06*Math.cos(a*3+seed));
      indices.push(b.point([x+u*Math.sin(angle),y+v,z+u*Math.cos(angle)],color(c,.81+.22*(Math.sin(a)+1)/2),[(Math.cos(a)+1)/2,(Math.sin(a)+1)/2]));
    }
    for(let i=0;i<n;i++)b.indices.push(center,indices[(i+1)%n],indices[i]);
  }
  const near=(x,z)=>(x-worldStart)*dir>=.35&&(x-worldStart)*dir<length&&Math.abs(z-mouth.z)<wide;
  const trees=layout.trees.filter(t=>near(t.x,t.z)).sort((a,b)=>Math.hypot(a.x-worldStart,(a.z-mouth.z)*1.4)-Math.hypot(b.x-worldStart,(b.z-mouth.z)*1.4)).slice(0,6);
  for(const t of trees){
    const u=(t.x-worldStart)*dir,z=t.z-mouth.z,x=origin+u,y=height(u,z),family=woodFamilies[t.species]??woodFamilies.oak,spec=treeSpecies[t.species]??treeSpecies.oak,bark=rgb(family.bark),leaf=rgb(spec.leaf);
    const h=t.height*.80,r=t.diameter*.35;
    taperedTrunk(x,z,y,h,r,bark,(rng()-.5)*.42);
    const crowns=(layout.treeCrowns??[]).filter(c=>Math.hypot(c.windTree.x-t.x,c.windTree.z-t.z)<.02).sort((a,b)=>a.y-b.y).slice(0,2);
    if(!crowns.length){for(let j=0;j<3;j++)leaves(x-.08*j,y+h*(.64+j*.12),z,h*(.30-.04*j),h*.21,leaf,j+.5,j*.42);}
    else for(const c of crowns){const xx=origin+(c.x-worldStart)*dir,zz=c.z-mouth.z,yy=y+(c.y-terrainHeight(t.x,t.z))*.82;
      for(let j=0;j<3;j++){const palette=rgb(spec.leafColors[(j+1)%spec.leafColors.length]);leaves(xx+(j-1)*.17,yy+(j-1)*c.height*.23,zz+(j-1)*c.width*.06,c.width*.50*(1-.08*j),c.height*.36,palette,c.seed+j,j*.26);}
    }
  }
  const bushes=(layout.bushes??[]).filter(t=>near(t.x,t.z)).sort((a,b)=>Math.abs(a.z-mouth.z)-Math.abs(b.z-mouth.z)).slice(0,7);
  for(const t of bushes){const u=(t.x-worldStart)*dir,z=t.z-mouth.z,x=origin+u,y=height(u,z),c=rgb(t.width>1.2?"#5DAE87":"#8DBA58");
    leaves(x,y+t.height*.52,z,t.width*.52,t.height*.55,c,t.seed,.1);
    leaves(x+.12,y+t.height*.67,z+.08,t.width*.40,t.height*.44,c,t.seed+1,-.5);
  }
  for(let i=0;i<25;i++){const u=.7+rng()*8,z=(rng()-.5)*8;if(Math.abs(z)<1.0&&u<4)continue;
    const x=origin+u,y=height(u,z),s=.15+rng()*.23,c=color(rgb(i%2?"#79B969":"#93D66F")),start=b.positions.length/3;
    for(const [dz,h] of [[-.17,0],[-.10,s*.75],[-.025,s*.32],[.04,s],[.12,s*.50],[.16,0]])b.point([x,y+h,z+dz],c,[0,0]);
    for(let j=1;j<5;j++)b.indices.push(start,start+j,start+j+1);
  }
  // Keep every vista vertex behind the vestibule seam. A close model
  // canopy may otherwise project a few centimetres into the arch.
  for(let i=0;i<b.positions.length;i+=3)b.positions[i]=origin+dir*(Math.max(origin,b.positions[i])-origin);
  return b;
}
