import {foliageLayers,foliagePoint} from "../src/environment/foliage-shape.js";
import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,generateCampLayout} from "../src/game/layout.js";
import {oakGrowth,hazelGrowth,elderGrowth,treeSpecies,woodGeometry,woodFamilies,treeDimensions} from "../src/environment/wood-geometry.js";
const canopyAt=(crowns,x,z)=>crowns.some(p=>{
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw),dx=x-p.x,dz=z-p.z;
  return ((dx*c-dz*s)/(p.width*.48))**2+((dx*s+dz*c)/(p.depth*.48))**2<=1;
});
test("oak growth profiles vary the trunk and crown, not just uniform scale",()=>{
  const ages=Object.entries(oakGrowth),extent=[];
  for(const [age,growth] of ages){
    const h=(growth.height[0]+growth.height[1])/2,d=h*(growth.width[0]+growth.width[1])/2,
      spec={species:"oak",age,form:"spreading",family:"honey",seed:37,height:h,diameter:d,length:h,x:0,z:0,yaw:0,roll:0};
    const g=woodGeometry(spec);assert(g.crowns.every(c=>c.foliage==="oak"&&c.layers===growth.layers));
    extent.push(Math.max(...g.crowns.map(c=>Math.hypot(c.center[0],c.center[2])+c.width*.48)));
  }
  for(let i=1;i<extent.length;i++)assert(extent[i]>extent[i-1],extent.join(","));
  assert(oakGrowth.elder.width[0]>oakGrowth.adult.width[1]-.001);
  assert(treeSpecies.oak.growth===oakGrowth);
});
test("forest canopy overlaps around camp while the fire clearing and trails stay usable",()=>{
  const world=generateLayout(0),camp=generateCampLayout(0);assert(camp.trees.length>=55&&world.trees.length>=245);
  const crowns=world.treeCrowns;let near=0,nearCover=0,far=0,farCover=0;
  for(let x=-46;x<=46;x+=1)for(let z=-46;z<=46;z+=1){
    const r=Math.hypot(x,z);if(r<5.5)continue;
    const hit=canopyAt(crowns,x,z);
    if(r<20){near++;nearCover+=+hit;}else{far++;farCover+=+hit;}
  }
  // This is an approximate geometric footprint, not a claim about lighting.
  assert(nearCover/near>.53);assert(farCover/far>.32);
  assert(world.trees.filter(t=>t.species==="oak").length>world.trees.length*.5);
  assert(world.trees.filter(t=>t.species==="hazel").length>world.trees.length*.2);
  assert(world.trees.filter(t=>t.species==="elder").length>world.trees.length*.08);
  assert(world.trees.every(t=>t.family===t.species));
  assert(camp.trees.some(t=>t.species==="elder"&&Math.hypot(t.x,t.z)<15));
  assert(!world.treeHulls.some(h=>Math.hypot(h.x,h.z)<h.radius+3.5));
});

test("hazel grows from slender shoots into a multi-stem coppice with its own palette",()=>{
  for(const [age,growth] of Object.entries(hazelGrowth)){
    const height=(growth.height[0]+growth.height[1])/2,spec={species:"hazel",family:"hazel",age,form:"spreading",seed:37,height,diameter:height*growth.width[0],length:height,x:0,z:0,yaw:0,roll:0};
    const g=woodGeometry(spec);
    assert(g.stemCount>=growth.stems[0]&&g.stemCount<=growth.stems[1]);
    assert(g.crowns.every(c=>c.foliage==="hazel"));
    assert(g.collisionPositions.every(p=>p[1]<=1.80));
    if(age==="elder")assert(g.surfaces.includes("cut"));
  }
  assert.equal(woodFamilies.oak.bark,"#C9824D");assert.equal(woodFamilies.hazel.bark,"#C29B67");
  assert.equal(woodFamilies.elder.bark,"#918B80");assert.equal(treeSpecies.elder.leaf,"#529F89");
});

test("hazel form creates stout low stools and distinctly narrow tall silhouettes",()=>{
  const wide=treeDimensions("hazel","adult","spreading",()=>.5),tall=treeDimensions("hazel","adult","upright",()=>.5);
  assert(wide.height<tall.height*.80&&wide.diameter/wide.height>tall.diameter/tall.height*1.35);
  const spec={species:"hazel",age:"adult",form:"spreading",seed:19,...wide,length:wide.height,x:0,z:0,yaw:0,roll:0};
  const g=woodGeometry(spec);assert(g.stemCount>=5);assert(g.crowns.length>=5);
  const heights=g.crowns.map(c=>c.center[1]);assert(Math.max(...heights)-Math.min(...heights)>.3);
});

test("elder has five distinct crooked silhouettes, its own canopy and stable decorative phases",()=>{
  const phases=new Set(),widths=[],ages=Object.keys(elderGrowth);
  for(const age of ages){
    const {height,diameter}=treeDimensions("elder",age,"crooked",()=>.5),spec={species:"elder",family:"elder",age,form:"crooked",seed:37,height,diameter,length:height,x:0,z:0,yaw:0,roll:0};
    const g=woodGeometry(spec);assert(g.crowns.every(c=>c.foliage==="elder"&&c.height<c.width*.48));
    assert(g.crowns.length>=2&&g.crowns.length<=9);
    assert(g.collisionPositions.every(p=>p[1]<=1.67));
    const extent=Math.max(...g.crowns.map(c=>Math.hypot(c.center[0],c.center[2])+c.width*.48));widths.push(extent);
    if(age==="elder"){assert(g.hollow&&g.surfaces.includes("inner"));assert(g.surfaces.includes("cut"));}
    assert.deepEqual(woodGeometry(spec,3).crowns,g.crowns);
    for(let seed=0;seed<40;seed++){
      const tree=woodGeometry({...spec,seed}),decor=tree.crowns.filter(c=>c.decoration);
      assert(decor.length<=2);assert(new Set(decor.map(c=>c.decoration)).size<=1);
      if(age==="sapling"||age==="young")assert.equal(decor.length,0);
      for(const c of decor)phases.add(c.decoration);
    }
  }
  assert(widths[4]>widths[0]*2.1);assert.deepEqual(phases,new Set(["flowers","elderberries"]));
});

test("elder branches fork lower and the thick low limbs belong to the collision envelope",()=>{
  for(const age of ["adult","elder"]){
    const {height,diameter}=treeDimensions("elder",age,"crooked",()=>.5);
    const spec={species:"elder",family:"elder",age,form:"crooked",seed:37,height,diameter,length:height,x:0,z:0,yaw:0,roll:0};
    const g=woodGeometry(spec);
    assert(g.crowns[0].center[1]<height*.67);
    assert(g.trunkVertices===g.positions.length/3);
    assert(g.trunkIndices===g.indices.length);
    assert(g.collisionPositions.every(p=>p[1]<=1.67));
    assert.deepEqual(woodGeometry(spec,3).collisionPositions,g.collisionPositions);
  }
});

test("tree cards stay broad, shallow and tightly layered with smooth upward normals",()=>{
  for(const foliage of ["oak","hazel","elder"]){
    const b={x:0,y:5,z:0,width:3,depth:2.7,height:1.5,layers:5,yaw:0,seed:37,foliage};
    const layers=foliageLayers(b);
    assert(layers.at(-1).rx>=layers[2].rx*.79);
    for(let i=0;i<layers.length;i++){
      const row=layers[i],center=foliagePoint(row,.5,.5,true),rim=foliagePoint(row,1,.5,true);
      assert(center.y-rim.y>0&&center.y-rim.y<.5*b.height);
      assert(Math.abs(center.normal[1])>.96);
      assert(rim.normal.every(Number.isFinite)&&rim.normal[1]>0);
      if(i)assert(row.rise-layers[i-1].rise<b.height*.17);
    }
  }
});

test("foliage receives smooth radial normals even on the coarsest card grid",()=>{
  const examples=[
    {x:0,y:5,z:0,width:3,depth:2.7,height:1.5,layers:5,yaw:.7,seed:37,foliage:"oak"},
    {x:0,z:0,width:1.5,depth:1.25,height:.9,layers:5,yaw:.3,seed:12}
  ];
  for(const bush of examples)for(const row of foliageLayers(bush)){
    const center=foliagePoint(row,.5,.5,true);
    for(const [u,v] of [[0,.5],[1,.5],[.5,0],[.5,1]]){
      const point=foliagePoint(row,u,v,true),{normal,...geometry}=point;
      assert.deepEqual(geometry,foliagePoint(row,u,v,false));
      assert(Math.abs(Math.hypot(...normal)-1)<1e-8);
      assert(normal[1]>0&&normal[1]<center.normal[1]-.02);
      assert(normal[0]*(point.x-center.x)+normal[2]*(point.z-center.z)>0,"rim lights toward the outer side");
    }
  }
});
