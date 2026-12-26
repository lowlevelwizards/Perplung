import test from "node:test";
import assert from "node:assert/strict";
import {landforms,reliefWorld,reliefLocal} from "../src/environment/terrain-relief.js";
import {terrainHeight,steepTerrain,clearOfSteepTerrain,limitTerrainWalk,surfaceAt,reliefAt,rockMask,dirtMask,terrainTileDescriptors,terrainTileHasRelief,terrainOrbitLimit,trailSegments} from "../src/environment/terrain.js";
import {createMotion,advanceMotion} from "../src/game/motor.js";
import {generateLayout} from "../src/game/layout.js";
import {bodyRadius,hullContains,resolveMove} from "../src/game/collision.js";
import {nearbyHulls,around} from "../src/game/spatial.js";
const [ravine,bluff]=landforms,layout=generateLayout(0);
function drive(f,u,v,du,dv,seconds,jumpAt=-1,strength=1){
  const p=reliefWorld(f,u,v),dir={x:(du*f.c+dv*f.s)*strength,z:(-du*f.s+dv*f.c)*strength},m=createMotion(p.x,p.z,Math.atan2(-dir.x,-dir.z));
  let min=m.position.y,max=min;
  for(let i=0;i<seconds*60;i++){
    advanceMotion(m,1/60,dir,false,null,undefined,null,[],jumpAt>=0&&i>=jumpAt?1:0,true,true,true);
    min=Math.min(min,m.position.y);max=Math.max(max,m.position.y);
    assert(m.position.y>=terrainHeight(m.position.x,m.position.z)-.035);
  }
  return {m,min,max,...reliefLocal(f,m.position.x,m.position.z)};
}
test("landforms have distinct physical profiles and no steep trail cuts",()=>{
  assert(terrainHeight(bluff.x,bluff.z)>2.5);
  assert(terrainHeight(ravine.x,ravine.z)<-2.2);
  assert(reliefAt(landforms[2].x,landforms[2].z)>.1);
  assert(reliefAt(landforms[3].x,landforms[3].z)<-1.4);
  assert(landforms.every(f=>Math.abs(reliefAt(f.x,f.z))>.08));
  assert(rockMask.some(v=>v>220));
  for(let i=0;i<rockMask.length;i++)assert(rockMask[i]<=dirtMask[i]);
  assert(terrainTileDescriptors().filter(terrainTileHasRelief).length<32); // broad regions retain LOD on at least half the world
  assert(trailSegments.every(s=>!steepTerrain((s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2)));
  assert(layout.items.filter(i=>i.supportId==="ground").every(i=>!steepTerrain(i.x,i.z)));
});
test("ravine banks guard relaxed walking, deliberate jumping or downhill input can descend",()=>{
  const edge=drive(ravine,4,0,-1,0,5,-1,.44);
  assert(edge.u>1.9&&edge.min>-.3&&!edge.m.traversal);
  const intentional=drive(ravine,4,0,-1,0,5);assert(intentional.min<-2.2&&!intentional.m.traversal);
  const floor=drive(ravine,0,-11,0,1,5);
  assert(floor.min<-2.2);
  const leap=drive(ravine,4,0,-1,0,6,60);
  assert(leap.min<-2.2&&!leap.m.traversal&&!steepTerrain(leap.m.position.x,leap.m.position.z));
});
test("bluff cannot be walked or jumped through but the gentle alternate ramp reaches its crown",()=>{
  const face=drive(bluff,5,0,-1,0,5);
  assert(face.u>2.6&&face.max<.2);
  const jump=drive(bluff,5,0,-1,0,6,60);
  assert(jump.u>2.5&&jump.max<1.0&&!jump.m.traversal);
  const ramp=drive(bluff,-9,0,1,0,5);
  assert(ramp.max>2.7&&ramp.m.position.y>2.5);
});
// Find a real, collision-free walkaround in the generated world rather
// than assuming the authored profiles remain unblocked by trees or rocks.
function detour(f,from,to){
  const step=.4,N=60,U=40,key=(i,j)=>j*(U+1)+i,point=(i,j)=>reliefWorld(f,(i-U/2)*step,(j-N/2)*step);
  const hulls=layout.solidHulls,free=new Map();
  function can(i,j){
    const k=key(i,j);if(free.has(k))return free.get(k);
    const p=point(i,j),ok=clearOfSteepTerrain(p.x,p.z,.10)&&!nearbyHulls(hulls,around(p.x,p.z,bodyRadius*2)).some(h=>hullContains(h,p.x,p.z,bodyRadius));
    free.set(k,ok);return ok;
  }
  function nearest(p){let best=Infinity,result=null;for(let i=0;i<=U;i++)for(let j=0;j<=N;j++){
    const q=point(i,j),d=Math.hypot(q.x-p.x,q.z-p.z);if(d<best&&can(i,j)){best=d;result=[i,j];}
  }return result;}
  const a=nearest(reliefWorld(f,...from)),b=nearest(reliefWorld(f,...to)),queue=[a],seen=new Map([[key(...a),0]]);
  for(let n=0;n<queue.length;n++){
    const [i,j]=queue[n],k=key(i,j),p=point(i,j);if(i===b[0]&&j===b[1])return seen.get(k)*step;
    for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=i+di,z=j+dj,next=key(x,z);if(x<0||x>U||z<0||z>N||seen.has(next)||!can(x,z))continue;
      const q=point(x,z);if(limitTerrainWalk(p,q)!==q||resolveMove(hulls,{...p,y:surfaceAt(p.x,p.z).y},q,bodyRadius,false)!==q)continue;
      seen.set(next,seen.get(k)+1);queue.push([x,z]);
    }
  }
  return Infinity;
}
test("actual default-world cliffs create useful shortcut opportunities without sealing routes",()=>{
  const across=detour(ravine,[3.7,0],[-3.7,0]),up=detour(bluff,[4.7,0],[0,0]);
  assert(across>18&&across<40,across);
  assert(up>12&&up<30,up);
  console.log("Walkaround distances, ravine/bluff",across,up);
});

test("orbit pitch keeps the eye and sightline above a ravine bank",()=>{
  const p=reliefWorld(ravine,0,0),target={...p,y:terrainHeight(p.x,p.z)+.63};
  for(let i=0;i<16;i++){const a=i*Math.PI/8,r=5,beta=terrainOrbitLimit(target,a,r);
    const horiz=r*Math.sin(beta),rise=r*Math.cos(beta);
    for(let d=.35;d<=horiz;d+=.1){
      const y=target.y-.40+rise*d/horiz;
      assert(y>=terrainHeight(p.x+Math.cos(a)*d,p.z+Math.sin(a)*d)-.03,[a,beta,d,y]);
    }
  }
  assert(terrainOrbitLimit({x:0,y:.5,z:0},0,2)>1.5);
});
