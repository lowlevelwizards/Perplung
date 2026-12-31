import test from "node:test";
import assert from "node:assert/strict";
import {regionalCrossings} from "../src/environment/terrain-relief.js";
import {terrainHeight,clearOfSteepTerrain,limitTerrainWalk,terrainTileDescriptors,terrainTileHasRelief,terrainTileData,dirtCoverage} from "../src/environment/terrain.js";
import {generateLayout,spawn} from "../src/game/layout.js";
import {bodyRadius,hullContains,resolveMove,clearUnder} from "../src/game/collision.js";
import {nearbyHulls,around} from "../src/game/spatial.js";
import {createMotion,advanceMotion} from "../src/game/motor.js";

const {escarpment,gorge}=regionalCrossings;
const layouts=[0,7,42].map(seed=>generateLayout(seed));
const horizontal=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// Conservative walk-only route measurement on the actual heightfield and
// solid hulls. A half-metre four-neighbour grid deliberately avoids claiming
// this is the precise shortest possible analog-input path.
function walkRoutes(layout){
  const step=.5,N=191,offset=-47.5,points=new Array(N*N),free=new Uint8Array(N*N),hulls=layout.solidHulls;
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const p={x:offset+i*step,z:offset+j*step},k=j*N+i;p.y=terrainHeight(p.x,p.z);points[k]=p;
    free[k]=clearOfSteepTerrain(p.x,p.z,.10)&&!nearbyHulls(hulls,around(p.x,p.z,bodyRadius*2))
      .some(h=>hullContains(h,p.x,p.z,bodyRadius)&&!clearUnder(h,p.y))?1:0;
  }
  function nearest(p){
    let best=Infinity,k=-1;
    for(let i=0;i<points.length;i++)if(free[i]){
      const q=points[i],d=Math.hypot(q.x-p[0],q.z-p[1]);if(d<best){best=d;k=i;}
    }
    assert(best<=.40,"actual endpoint has clear approach");return k;
  }
  return (from,to)=>{
    const a=nearest(from),b=nearest(to),dist=new Float64Array(N*N).fill(Infinity),queue=[a];dist[a]=0;
    for(let n=0;n<queue.length;n++){
      const k=queue[n],p=points[k];if(k===b)return dist[k];
      for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const i=k%N+di,j=Math.floor(k/N)+dj,v=j*N+i;
        if(i<0||i>=N||j<0||j>=N||!free[v]||dist[v]!==Infinity)continue;
        const next=points[v];if(limitTerrainWalk(p,next)!==next||resolveMove(hulls,p,next,bodyRadius,false)!==next)continue;
        dist[v]=dist[k]+step;queue.push(v);
      }
    }
    return Infinity;
  };
}
test("high woodland and gorge offer substantial detours, both high regions are reachable and the floor has a natural exit",()=>{
  for(const layout of layouts){
    const route=walkRoutes(layout),low=escarpment.lower,high=escarpment.upper,north=gorge.north,south=gorge.south;
    const cliff=route(low,high),cross=route(north,south),floor=route([-32,-6],[-13,-3]);
    assert(terrainHeight(...high)-terrainHeight(...low)>5.5);
    assert(cliff>horizontal(low,high)*6&&cliff<65,cliff);
    assert(cross>horizontal(north,south)*2&&cross<50,cross);
    assert(floor<35,"gorge exit must not be blocked by seed-specific props: "+floor);
    assert(layout.landmarks.length===3);
    for(const site of layout.landmarks.filter(s=>s.kind!=="megalithic")){
      assert(site.foundation>4.3);
      assert(route([spawn.x,spawn.z],[site.entry.x,site.entry.z])<110,"reachable elevated ruin");
    }
    assert(layout.campsites.some(s=>s.y>4.3)&&layout.campsites.some(s=>s.y<1),"rest destinations at both elevations");
    for(const p of [low,high,north,south])assert(dirtCoverage(...p)>.5,"trailhead connects to dirt route");
    console.log("Seed",layout.seed,"cliff detour",cliff,"gorge detour",cross,"gorge outlet",floor);
  }
});
function drive(from,to,{strength=1,jump=0,seconds=4}={}){
  const m=createMotion(...from,0),dx=to[0]-from[0],dz=to[1]-from[1],d=Math.hypot(dx,dz),dir={x:dx/d*strength,z:dz/d*strength},frames=[];
  m.yaw=Math.atan2(-dir.x,-dir.z);
  for(let i=0;i<seconds*60;i++){
    advanceMotion(m,1/60,dir,false,null,undefined,null,layouts[0].solidHulls,jump,true,true,true);
    frames.push(structuredClone(m));assert(m.position.y>=terrainHeight(m.position.x,m.position.z)-.035);
  }
  return frames;
}
test("the new escarpment cannot be bypassed by running/jumping, but intentional descent slides and settles",()=>{
  const high=terrainHeight(...escarpment.upper),low=terrainHeight(...escarpment.lower);
  for(const jump of [0,1]){
    const frames=drive(escarpment.lower,escarpment.upper,{jump});
    assert(Math.max(...frames.map(m=>m.position.y))<low+1.45);
  }
  const quiet=drive(escarpment.upper,escarpment.lower,{strength:.44});
  assert(quiet.every(m=>!m.traversal?.slopeSlide&&m.position.y>high-.65));
  const descent=drive(escarpment.upper,escarpment.lower);
  assert(descent.some(m=>m.traversal?.slopeSlide)&&descent.some(m=>m.traversal?.slideExit));
  assert(Math.min(...descent.map(m=>m.position.y))<low+.1);
  assert(!descent.at(-1).traversal);
  // A normal running jump cannot span the actual gorge.
  const cross=drive(gorge.north,gorge.south,{jump:1,seconds:5});
  assert(cross.some(m=>m.position.y<2)&&cross.at(-1).position.z<gorge.south[1]-1);
});
test("only pronounced grades stay full-resolution; raised flat tiles retain correct vertical bounds",()=>{
  const tiles=terrainTileDescriptors();
  assert(tiles.some(t=>t.minY>3&&!terrainTileHasRelief(t)));
  for(const t of tiles){
    const mesh=terrainTileData(t);
    for(let i=1;i<mesh.positions.length;i+=3){
      const y=terrainHeight(mesh.positions[i-1],mesh.positions[i+1]);assert(y>=t.minY-1e-8&&y<=t.maxY+1e-8);
    }
  }
});
