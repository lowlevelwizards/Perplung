import test from "node:test";
import assert from "node:assert/strict";
import {terrainHeight,terrainNormal,terrainTileDescriptors,terrainTileData,terrainBackdropData,groundY,terrainExtent,terrainCells,reliefAt,steepTerrain,waterAt,surfaceAt,trailSegments,dirtCoverage,clearOfTrails,tiltVector,seatTerrain} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {bushRadius} from "../src/environment/ecology.js";

test("varied terrain has one render/placement height and a level camp",()=>{
  const meshes=[...terrainTileDescriptors().map(t=>terrainTileData(t)),terrainBackdropData()];
  let low=Infinity,high=-Infinity,steep=0,oldSlope=0;
  for(const mesh of meshes){const p=mesh.positions;for(let k=0;k<mesh.indices.length;k+=3){
    const [a,b,c]=mesh.indices.slice(k,k+3).map(i=>p.slice(i*3,i*3+3));
    const [x,y,z]=a.map((v,i)=>v*.23+b[i]*.32+c[i]*.45);
    assert(Math.abs(terrainHeight(x,z)-(y+groundY))<1e-8);
    low=Math.min(low,y);high=Math.max(high,y);const tilt=Math.acos(terrainNormal(x,z)[1]);steep=Math.max(steep,tilt);if(Math.abs(reliefAt(x,z))<.001)oldSlope=Math.max(oldSlope,tilt);
  }}
  assert(high-low>5&&steep>1.0&&oldSlope<.75); // actual ravines and bluff faces
  for(let x=-3;x<=3;x+=.3)for(let z=-3;z<=3;z+=.3)if(Math.hypot(x,z)<3.5)assert.equal(terrainHeight(x,z),groundY);
  assert.equal(meshes.length,(terrainExtent*2/12)**2+1);
  assert.equal(meshes.slice(0,-1).reduce((n,m)=>n+m.indices.length/3,0),terrainCells*terrainCells*2);
  for(const s of trailSegments){
    const x=(s.a[0]+s.b[0])/2,z=(s.a[1]+s.b[1])/2;assert(dirtCoverage(x,z)>.5&&!steepTerrain(x,z));const water=waterAt(x,z);assert(water?water.depth<.18:surfaceAt(x,z).kind==="dirt");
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

test("terrain tile boundaries retain identical vertices, normals and UVs at every supported LOD",()=>{
  const tiles=terrainTileDescriptors();
  function edge(mesh,axis,value){
    const points=[];
    for(let i=0;i<mesh.positions.length/3;i++)if(mesh.positions[i*3+axis]===value)
      points.push([...mesh.positions.slice(i*3,i*3+3),...mesh.normals.slice(i*3,i*3+3),...mesh.uvs.slice(i*2,i*2+2)]);
    return points.sort((a,b)=>a[axis===0?2:0]-b[axis===0?2:0]);
  }
  for(const t of tiles){
    const detail=terrainTileData(t);
    for(const lod of [2,4,8]){
      const coarse=terrainTileData(t,lod);
      for(const [axis,coord] of [[0,t.bounds.minX],[0,t.bounds.maxX],[2,t.bounds.minZ],[2,t.bounds.maxZ]])
        assert.deepEqual(edge(coarse,axis,coord),edge(detail,axis,coord));
      let area=0;
      for(let i=0;i<coarse.indices.length;i+=3){
        const [a,b,c]=coarse.indices.slice(i,i+3).map(j=>coarse.positions.slice(j*3,j*3+3));
        const cross=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
        assert(cross>0);area+=cross*.5;
      }
      assert(Math.abs(area-144)<1e-8);assert(coarse.indices.length<detail.indices.length);
    }
    for(const neighbor of tiles){
      if(neighbor.x===t.x+1&&neighbor.z===t.z)
        assert.deepEqual(edge(detail,0,t.bounds.maxX),edge(terrainTileData(neighbor,4),0,t.bounds.maxX));
      if(neighbor.z===t.z+1&&neighbor.x===t.x)
        assert.deepEqual(edge(detail,2,t.bounds.maxZ),edge(terrainTileData(neighbor,4),2,t.bounds.maxZ));
    }
  }
  const backdrop=terrainBackdropData();
  for(const tile of tiles){
    const detail=terrainTileData(tile);
    for(const [axis,coord,lo,hi] of [[0,tile.bounds.minX,tile.bounds.minZ,tile.bounds.maxZ],[0,tile.bounds.maxX,tile.bounds.minZ,tile.bounds.maxZ],[2,tile.bounds.minZ,tile.bounds.minX,tile.bounds.maxX],[2,tile.bounds.maxZ,tile.bounds.minX,tile.bounds.maxX]]){
      if(Math.abs(coord)!==terrainExtent)continue;
      assert.deepEqual(edge(backdrop,axis,coord).filter(p=>p[axis===0?2:0]>=lo&&p[axis===0?2:0]<=hi),edge(detail,axis,coord));
    }
  }
});
