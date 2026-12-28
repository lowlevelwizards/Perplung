import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,profiles} from "../src/game/layout.js";
import {leafLitterGeometry,leafLitterVariant,leafLitterVariantCount} from "../src/objects/dowsing.js";
import {litterCanopies} from "../src/game/dowsing.js";
import {ecologyAnchors} from "../src/environment/ecology.js";
import {createWorld} from "../src/game/world.js";
import {clearOfWater,surfaceAt} from "../src/environment/terrain.js";
test("fallen leaves have shallow relief and upward-wound faces, not intersecting stone blobs",()=>{
  const {positions,indices,colors}=leafLitterGeometry(),heights=positions.filter((_,i)=>i%3===1);
  assert(Math.max(...heights)-Math.min(...heights)<.04);
  assert.equal(colors.length,positions.length/3*4);
  assert(indices.length/3<=180);
  // Measurable oversized silhouettes, not realistic flecks. Projected area
  // is the sum of cards before overlap; no small particle-style details.
  let area=0;
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3).map(n=>positions.slice(n*3,n*3+3));
    const up=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
    assert(up>1e-7,"left-handed upward winding");area+=up/2;
  }
  assert(area>1.25);
  // A muted mix of olive and dry tan without saturated orange.
  let warm=0,cool=0;for(let i=0;i<colors.length;i+=4){const [r,g,b]=colors.slice(i,i+3);assert(r-g<.12&&r-b<.25);if(r>g)warm++;if(g>r)cool++;}
  assert(warm>0&&cool>0);
  assert(profiles.leafLitter.receiveShadows&&profiles.leafCache.receiveShadows);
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

test("varied litter includes singles, pairs and clumps within the previous triangle budget",()=>{
  const l=generateLayout(0),rows=l.placements.leafLitter;
  const variants=Array.from({length:leafLitterVariantCount},(_,i)=>leafLitterGeometry(i)),used=new Set(rows.map(p=>leafLitterVariant(p.x,p.z,p.leafSpecies)));
  const counts=new Set(variants.map(v=>v.count));assert.deepEqual([...counts].sort((a,b)=>a-b),[1,2,4,6,7]);
  assert(used.size===leafLitterVariantCount);
  assert(rows.filter(p=>leafLitterVariant(p.x,p.z,p.leafSpecies)===0).length>20,"cache arrangement has ordinary decoys");
  const triangles=rows.reduce((n,p)=>n+leafLitterGeometry(leafLitterVariant(p.x,p.z,p.leafSpecies),p.leafSpecies,p.leafNeighbor).indices.length/3,0);
  assert(triangles<20500,"keep the static woodland budget close to the previous 19,415 triangles");
});


test("litter follows tree species, with occasional mixing only under overlapping crowns",()=>{
  const l=generateLayout(0),parents=new Map(l.treeHulls.map((h,i)=>[h.id,l.trees[i].species])),canopies=litterCanopies(l.treeCrowns);
  const counts={oak:0,hazel:0,elder:0},decoys=new Set();
  for(const p of l.placements.leafLitter){
    assert.equal(p.leafSpecies,parents.get(p.anchorId));
    const variant=leafLitterVariant(p.x,p.z,p.leafSpecies);
    counts[p.leafSpecies]+=leafLitterGeometry(variant,p.leafSpecies,p.leafNeighbor).count;
    if(variant===0)decoys.add(p.leafSpecies);
    if(p.leafNeighbor){const over=canopies(p.x,p.z);assert.notEqual(p.leafNeighbor,p.leafSpecies);assert(over.has(p.leafSpecies)&&over.has(p.leafNeighbor));}
  }
  assert(counts.oak>counts.hazel+counts.elder&&counts.hazel>counts.elder&&counts.elder>0);
  for(const p of l.placements.leafCache){
    assert.equal(p.leafSpecies,parents.get(p.id.slice("leaf-cache:".length)));
    assert(decoys.has(p.leafSpecies));assert.equal(l.items.find(i=>i.id===p.id).leafSpecies,undefined,"cosmetic metadata must not enter saved state");
  }
  const oak=leafLitterGeometry(0,"oak"),hazel=leafLitterGeometry(0,"hazel"),elder=leafLitterGeometry(0,"elder");
  assert(oak.indices.length>hazel.indices.length&&hazel.indices.length>elder.indices.length);
  assert.notDeepEqual(leafLitterGeometry(6,"oak","hazel"),leafLitterGeometry(6,"oak"));
  assert.deepEqual(leafLitterGeometry(0,"oak","hazel"),oak,"cache decoys are always single-species");
  const crown={x:0,z:0,y:4,width:4,depth:4,height:2,yaw:0,layers:4,seed:1,foliage:"oak"};
  const overlap=litterCanopies([crown,{...crown,x:2,foliage:"hazel"}]);
  assert.deepEqual([...overlap(-1,0)],["oak"]);assert.deepEqual(new Set(overlap(1,0)),new Set(["oak","hazel"]));
  assert.deepEqual([...overlap(3,0)],["hazel"]);assert.equal(overlap(10,0).size,0);
});
