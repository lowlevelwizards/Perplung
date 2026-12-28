import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,cells} from "../src/game/layout.js";
import {terrainHeight,terrainSlope,reliefAt,dirtCoverage,dirtMaskForLayout,clearOfWater,clearOfTrails} from "../src/environment/terrain.js";
import {reliefDetails,reliefGeometry} from "../src/environment/terrain-detail.js";

test("cliff details use real exposed relief and rooted lips without changing the world",()=>{
  for(const seed of [0,2]){
    const l=generateLayout(seed),mask=dirtMaskForLayout(l),before=JSON.stringify(l.items),grass=l.grass.tufts.length,
      d=reliefDetails(l,mask,cells);
    assert.equal(JSON.stringify(l.items),before);assert.equal(l.grass.tufts.length,grass);
    assert.deepEqual(d,reliefDetails(l,mask,cells));
    assert(d.roots.length>12&&d.roots.length<90);assert(d.rocks.length>40&&d.rocks.length<150);
    assert(d.grass.length>100&&d.grass.length<grass*.08);
    for(const r of d.rocks){assert(dirtCoverage(r.x,r.z,mask)>.62);assert(Math.hypot(...terrainSlope(r.x,r.z))>.55);assert(Math.abs(reliefAt(r.x,r.z))>.17);assert(r.size<.55);}
    for(const r of d.roots){
      if(!r.branch)assert(dirtCoverage(r.x,r.z,mask)<.48);
      for(const p of r.points)assert(clearOfWater(p.x,p.z,.08)&&clearOfTrails(p.x,p.z,.08));
      for(let i=1;i<r.points.length;i++)assert(terrainHeight(r.points[i].x,r.points[i].z)<=terrainHeight(r.points[i-1].x,r.points[i-1].z)+.035);
    }
    for(const g of d.grass){assert(dirtCoverage(g.x,g.z,mask)<=.63);assert(cells.includes(g.cell));assert(clearOfWater(g.x,g.z,.10));}
    const geometry=reliefGeometry([...d.roots,...d.rocks]);
    assert(geometry.indices.length/3<8500,"bounded static world triangle budget");
    assert(geometry.positions.every(Number.isFinite));assert(geometry.colors.every(Number.isFinite));
    assert.equal(geometry.colors.length,geometry.positions.length/3*4);
    assert(geometry.indices.every(i=>i>=0&&i<geometry.positions.length/3));
    for(const r of d.roots){
      const {positions,indices}=reliefGeometry([r]);
      for(let i=0;i<indices.length;i+=3){
        const [a,b,c]=indices.slice(i,i+3).map(j=>positions.slice(j*3,j*3+3));
        assert((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0])>0,"root faces point out of slope");
      }
    }
  }
});
