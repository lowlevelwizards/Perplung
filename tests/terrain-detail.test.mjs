import test from "node:test";
import assert from "node:assert/strict";
import {landforms,reliefWorld,regionalRelief} from "../src/environment/terrain-relief.js";
import {generateLayout,cells} from "../src/game/layout.js";
import {terrainHeight,terrainSlope,reliefAt,dirtCoverage,dirtMaskForLayout,dirtMaskSize,terrainExtent,rockMask,waterAt,clearOfWater,clearOfTrails} from "../src/environment/terrain.js";
import {reliefDetails,reliefGeometry,continuousReliefPaint} from "../src/environment/terrain-detail.js";

test("cliff details use real exposed relief and rooted lips without changing the world",()=>{
  for(const seed of [0,2]){
    const l=generateLayout(seed),mask=continuousReliefPaint(l).dirt,before=JSON.stringify(l.items),grass=l.grass.tufts.length,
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


test("render-only continuity removes narrow grass stripes on exposed berms while retaining green summits and gullies",()=>{
  const l=generateLayout(0),original=dirtMaskForLayout(l),copy=original.slice(),rockCopy=rockMask.slice(),painted=continuousReliefPaint(l),base=dirtMaskForLayout(l,false);
  assert.deepEqual(original,copy);assert.deepEqual(rockMask,rockCopy);
  const berm=landforms.find(f=>f.kind==="berm");
  // This is the actual north berm beside the matching mossy upright
  // and bare round rock in the user's scene. The ridge cap is green;
  // the zero-crossing of signed relief and the ditch floor stay bare.
  for(const v of [-3,-1,0,1,3]){
    const point=u=>{const {x,z}=reliefWorld(berm,u+.32*Math.sin(v*.8),v);return [x,z];};
    for(const u of [-1.20,-.95,-.75])assert(dirtCoverage(...point(u),painted.dirt)<.15,"green ridge cap");
    for(const u of [-2,-1.7,-.25,0,.25,.75,1.25,1.75,2])assert(dirtCoverage(...point(u),painted.dirt)>.90,"continuous exposed side and cut");
    assert(dirtCoverage(...point(2.75),painted.dirt)<.15,"green ground beyond the cut");
  }
  for(const p of [[-17,10],[-32,20],[0,8],[0,0]])assert.equal(dirtCoverage(...p,painted.dirt),dirtCoverage(...p,original));
  let filled=0;
  for(let i=0;i<original.length;i++){
    assert(painted.dirt[i]>=base[i]);assert(painted.rock[i]<=painted.dirt[i]);
    if(rockMask[i]>180&&painted.dirt[i]<original[i]){
      const x=((i%dirtMaskSize+.5)/dirtMaskSize*2-1)*terrainExtent,z=((Math.floor(i/dirtMaskSize)+.5)/dirtMaskSize*2-1)*terrainExtent;
      assert(Math.abs(regionalRelief(x,z))<.65,"berm cap cannot climb unrelated regional cliff");
    }
    if(original[i]>=128||painted.dirt[i]<128)continue;
    filled++;const x=((i%dirtMaskSize+.5)/dirtMaskSize*2-1)*terrainExtent,z=((Math.floor(i/dirtMaskSize)+.5)/dirtMaskSize*2-1)*terrainExtent;
    assert(!waterAt(x,z));
  }
  assert(filled>4000&&filled<45000,"bounded visual correction, not a world-wide dirt expansion");
});
