import test from "node:test";
import assert from "node:assert/strict";
import {terrainHeight,terrainNormal,terrainMeshData,groundY,surfaceAt,trailSegments,dirtCoverage,clearOfTrails,tiltVector,seatTerrain} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {bushRadius} from "../src/environment/ecology.js";

test("gentle terrain has one render/placement height and a level camp",()=>{
  const mesh=terrainMeshData(true),p=mesh.positions;
  let low=Infinity,high=-Infinity,steep=0;
  for(let k=0;k<mesh.indices.length;k+=3){
    const [a,b,c]=mesh.indices.slice(k,k+3).map(i=>p.slice(i*3,i*3+3));
    const [x,y,z]=a.map((v,i)=>v*.23+b[i]*.32+c[i]*.45);
    assert(Math.abs(terrainHeight(x,z)-(y+groundY))<1e-8);
    low=Math.min(low,y);high=Math.max(high,y);steep=Math.max(steep,Math.acos(terrainNormal(x,z)[1]));
  }
  assert(high-low>1&&steep<.47);
  for(let x=-3;x<=3;x+=.3)for(let z=-3;z<=3;z+=.3)if(Math.hypot(x,z)<3.5)assert.equal(terrainHeight(x,z),groundY);
  const pathMesh=terrainMeshData(false);
  assert(pathMesh.indices.length<mesh.indices.length*.35);
  for(const s of trailSegments){
    const x=(s.a[0]+s.b[0])/2,z=(s.a[1]+s.b[1])/2;assert(dirtCoverage(x,z)>.5&&surfaceAt(x,z).kind==="dirt");
  }
});
test("paths remain open and aligned surface seating contacts terrain",()=>{
  for(let seed=0;seed<15;seed++){
    const l=generateLayout(seed);
    assert(l.solidHulls.every(h=>clearOfTrails(h.x,h.z,Math.max(0,h.radius-.04))));
    assert(l.bushes.every(b=>clearOfTrails(b.x,b.z,bushRadius(b))));
  }
  const x=4.8,z=2.4,n=terrainNormal(x,z),v=tiltVector(0,1,0,n);
  assert(v.every((value,i)=>Math.abs(value-n[i])<1e-8));
  const points=[[-.32,0,-.08],[.32,0,.08],[0,.1,0]].map(p=>{
    const [a,b,c]=tiltVector(...p,n);return {x:x+a,y:b,z:z+c};
  });
  const surface=surfaceAt(x,z).y,{lift}=seatTerrain(points,x,z,surface,.01);
  const minimum=Math.min(...points.map(p=>p.y+lift-terrainHeight(p.x,p.z)));
  assert(Math.abs(minimum-(surface-terrainHeight(x,z)-.01))<1e-8);
});
