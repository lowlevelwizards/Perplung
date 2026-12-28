import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,profiles} from "../src/game/layout.js";
import {leafLitterGeometry} from "../src/objects/dowsing.js";
import {ecologyAnchors} from "../src/environment/ecology.js";
import {createWorld} from "../src/game/world.js";
import {clearOfWater,surfaceAt} from "../src/environment/terrain.js";
test("fallen leaves have shallow relief and upward-wound faces, not intersecting stone blobs",()=>{
  const {positions,indices,colors}=leafLitterGeometry(),heights=positions.filter((_,i)=>i%3===1);
  assert(Math.max(...heights)-Math.min(...heights)<.04);
  assert.equal(colors.length,positions.length/3*4);
  assert(indices.length/3<=160);
  // Measurable oversized silhouettes, not realistic flecks. Projected area
  // is the sum of cards before overlap; no small particle-style details.
  let area=0;
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3).map(n=>positions.slice(n*3,n*3+3));
    const up=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
    assert(up>1e-7,"left-handed upward winding");area+=up/2;
  }
  assert(area>1.25);
  // A living-forest palette: no homogeneous orange-brown piles.
  assert(colors.filter((_,i)=>i%4===1).every((g,i)=>g>colors[i*4]-.03));
  assert(profiles.leafCache.surfaceClearance>0&&profiles.leafLitter.surfaceClearance===profiles.leafCache.surfaceClearance);
});
test("ordinary leaf litter covers woodland anchors but is never a collectible",()=>{
  for(const seed of [0,2]){
    const l=generateLayout(seed),rows=l.placements.leafLitter,trees=new Set(l.treeHulls.map(h=>h.id));
    assert(rows.length>150&&rows.length<650);
    assert(rows.length>l.placements.leafCache.length*25);
    assert.equal(profiles.leafLitter.collectible,false);
    assert(!l.items.some(i=>i.kind==="leafLitter"));
    assert(!Object.values(createWorld(seed,l).items).some(i=>i.kind==="leafLitter"));
    const a=ecologyAnchors(l.placements.boulder,l.bushes,l.rockHulls,l.woodHulls,l.treeHulls,l.ruinHulls);
    for(const p of rows){assert(trees.has(p.anchorId));assert(clearOfWater(p.x,p.z,p.scale[0]*1.03));assert(a.clear(p.x,p.z,p.scale[0]*1.03));assert.equal(surfaceAt(p.x,p.z).kind,"grass");}
    assert.deepEqual(rows,generateLayout(seed).placements.leafLitter);
  }
});
