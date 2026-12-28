import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout,surfaceAt,profiles } from "../src/game/layout.js";
import { ecologyAnchors,createCrownSampler,reachableCrown } from "../src/environment/ecology.js";
import { placedWood,woodForms } from "../src/environment/wood-geometry.js";
import { bodyRadius } from "../src/game/collision.js";
import { createWorld,joinPlayer,execute } from "../src/game/world.js";
import { createMotion } from "../src/game/motor.js";
import { pickupReach } from "../src/game/actions.js";

test("seeded habitats favor their anchors without spawning props inside them",()=>{
  const counts={};let topped=0,edge=0,meadow=0,grassTop=0;
  for(let seed=0;seed<40;seed++){
    const layout=generateLayout(seed),{placements,bushes,grass,rockHulls}=layout;
    const anchors=ecologyAnchors(placements.boulder,bushes,rockHulls,layout.woodHulls,layout.treeHulls);
    assert.equal([...placements.stick,...placements.forkedStick,...placements.branch].filter(p=>/^(stick|branch)-/.test(p.id)).length,profiles.stick.count);
    assert(placements.stick.length>profiles.stick.count);
    assert.equal(placements.stone.filter(p=>!p.id).length,profiles.stone.count);
    assert(placements.stone.length>profiles.stone.count);
    for(const [kind,rows] of [...Object.entries(placements),["grass",grass.tufts]]){
      if(kind==="boulder")continue;
      const count=counts[kind]??={};
      for(const p of rows){
        count[p.habitat]=(count[p.habitat]??0)+1;
        if(p.habitat==="bushFruit"){
          assert(["berry","unripeBerry"].includes(kind));assert(p.supportId.startsWith("bush:"));
          assert(p.surfaceY>surfaceAt(p.x,p.z).y);continue;
        }
        if(p.habitat==="rockTop"||p.habitat==="woodTop"){
          assert(["mushroom","grass"].includes(kind));
          assert((p.habitat==="woodTop"?layout.woodHulls:rockHulls).some(r=>r.edges.every(e=>p.x*e.nx+p.z*e.nz<e.offset)));
          if(kind==="mushroom"){
            topped++;assert(p.surfaceY>surfaceAt(p.x,p.z).y);
          }else{grassTop++;assert(Number.isFinite(p.rootY));}
          continue;
        }
        const radius=kind==="grass"?p.width*.5+Math.abs(p.bend)+Math.abs(p.lean):
          kind==="pot"?.62:(kind==="branch"||kind==="forkedStick")?.13:kind==="stick"?p.scale[0]*.75:Math.max(p.scale[0],p.scale[2])*.50;
        assert(anchors.clear(p.x,p.z,radius),`seed ${seed}: ${kind} intersects anchor`);
        if(["rock","wood","tree","bush"].includes(p.habitat)){
          const distance=Math.min(...anchors[p.habitat].map(a=>a.edges?
            Math.max(...a.edges.map(e=>p.x*e.nx+p.z*e.nz-e.offset)):Math.hypot(p.x-a.x,p.z-a.z)-a.radius));
          assert(distance-radius<=((kind==="branch"||kind==="forkedStick")?.75:.31),`seed ${seed}: ${kind} floats too far from ${p.habitat}`);
        }
        if(kind==="grass"){
          assert.equal(surfaceAt(p.x,p.z).kind,"grass");
          if(p.habitat==="edge"){edge++;assert(p.height<.37);}
          if(p.habitat==="meadow")meadow++;
        }
      }
    }
  }
  for(const kind of ["stone","pebble"])assert(counts[kind].rock+counts[kind].dirt>(counts[kind].meadow??0)*4);
  assert(counts.stick.bush+counts.stick.wood+counts.stick.tree>counts.stick.dirt+(counts.stick.meadow??0));
  assert(counts.stick.wood>(counts.stick.meadow??0)*3);
  assert(["wood","rock","tree"].every(k=>counts.mushroom[k]>60));
  assert.equal(counts.mushroom.bush??0,0);assert.equal(counts.mushroom.meadow??0,0);
  assert(topped>10&&grassTop>10&&edge>100&&meadow>100);
});
test("rock-top mushrooms have a reachable face and keep their ordinary item identity",()=>{
  const layout=generateLayout(0),w=createWorld(0,layout),player=joinPlayer(w,"forager");
  const anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls);
  const i=layout.placements.mushroom.findIndex(p=>p.habitat==="rockTop");
  assert(i>=0);
  const p=layout.placements.mushroom[i],r=anchors.rock.find(r=>r.edges.every(e=>p.x*e.nx+p.z*e.nz<e.offset));
  let depth=Infinity,face;
  for(const e of r.edges){const d=e.offset-p.x*e.nx-p.z*e.nz;if(d<depth){depth=d;face=e;}}
  const reach=depth+bodyRadius+.035,x=p.x+face.nx*reach,z=p.z+face.nz*reach;
  assert(anchors.clear(x,z,bodyRadius));assert(reach<pickupReach);
  Object.assign(player.motion,createMotion(x,z,Math.atan2(x-p.x,z-p.z)));
  const id=p.id??"mushroom-"+i;assert(execute(w,player.id,1,{type:"pickup",id}).ok);
  assert.equal(w.items[id].location.playerId,player.id);assert.equal(player.slots[0],id);
});

test("deadwood crowns grow reachable mushrooms on the real exterior mesh",()=>{
  const kinds=new Set();let count=0;
  for(let seed=0;seed<40;seed++){
    const l=generateLayout(seed),anchors=ecologyAnchors(l.placements.boulder,l.bushes,l.rockHulls,l.woodHulls,l.treeHulls);
    const crowns=l.placements.mushroom.filter(p=>p.habitat==="woodTop");
    assert(crowns.length>0);
    for(const p of crowns){
      const i=l.woodHulls.findIndex(h=>h.edges.every(e=>p.x*e.nx+p.z*e.nz<=e.offset)),wood=l.deadwood[i];
      assert(wood);
      const surface=surfaceAt(wood.x,wood.z).y,hit=createCrownSampler(placedWood(wood,surface))(p.x,p.z);
      assert(hit&&Math.abs(hit.y-p.surfaceY)<1e-7);
      const stance=reachableCrown(p,l.woodHulls[i],anchors,bodyRadius);
      assert(stance&&stance.reach<pickupReach);
      kinds.add(woodForms[wood.form].kind);count++;
      if(seed===0){
        const w=createWorld(seed,l),player=joinPlayer(w,"forager"),id=p.id??"mushroom-"+l.placements.mushroom.indexOf(p);
        Object.assign(player.motion,createMotion(stance.x,stance.z,Math.atan2(stance.x-p.x,stance.z-p.z)));
        assert(execute(w,player.id,1,{type:"pickup",id}).ok);
      }
    }
  }
  assert.equal(kinds.size,2);assert(count>80);
});

test("natural large prop clusters retain shared minerals and accessible gathering space",()=>{
  for(const seed of [0,1,9,17]){
    const l=generateLayout(seed),rocks=l.rockHulls,adjacent=(a,b)=>a!==b&&Math.hypot(a.x-b.x,a.z-b.z)-a.radius-b.radius<.95;
    const clusters=rocks.filter(a=>rocks.some(b=>adjacent(a,b)));
    assert(clusters.length/rocks.length>.30&&clusters.length<rocks.length);
    const matched=clusters.filter(a=>rocks.some(b=>adjacent(a,b)&&l.placements.boulder[rocks.indexOf(a)].color===l.placements.boulder[rocks.indexOf(b)].color));
    assert(matched.length/clusters.length>.65);
    const shrubs=l.bushes.filter(b=>[...l.treeHulls,...rocks].some(h=>Math.max(...h.edges.map(e=>b.x*e.nx+b.z*e.nz-e.offset))-Math.max(b.width,b.depth)*.72<1.2));
    assert(shrubs.length/l.bushes.length>.70);
    for(const item of l.items.filter(p=>p.supportId==="ground"&&p.kind!=="pot")){
      // At least one unoccupied body-width stance within pickup reach.
      const reachable=[.30,.55,pickupReach-.02].some(d=>Array.from({length:16},(_,i)=>i*Math.PI/8).some(a=>
        l.solidHulls.every(h=>h.edges.some(e=>(item.x+Math.cos(a)*d)*e.nx+(item.z+Math.sin(a)*d)*e.nz>=e.offset+bodyRadius))));
      assert(reachable,`seed ${seed}: ${item.id} has no reachable stance`);
    }
  }
});

test("scarce resources have one colony per anchor while open grass spans the world",()=>{
  for(const seed of [0,1,9,17]){
    const l=generateLayout(seed);
    for(const kind of ["stone","stick","mushroom"]){
      const counts=new Map();
      for(const p of l.placements[kind]){
        if(kind==="mushroom"){assert.notEqual(p.habitat,"bush");assert(p.anchorId);}
        if(p.anchorId)counts.set(p.anchorId,(counts.get(p.anchorId)??0)+1);
      }
      assert([...counts.values()].every(n=>n<=(kind==="mushroom"?2:1)));
    }
    assert(l.items.length<220&&l.items.length>65);
    assert(l.grass.tufts.length>4400&&l.grass.tufts.length<5800);
    assert(l.grass.contacts.length<l.grass.tufts.length*.42);
    const grass=l.grass.tufts,skirts=grass.filter(p=>["tree","wood","rock","bush"].includes(p.habitat)).length/grass.length;
    const meadow=grass.filter(p=>p.habitat==="meadow"),edge=grass.filter(p=>p.habitat==="edge").length/grass.length;
    assert(skirts>.43&&skirts<.65,"Most grass should be associated with real props");
    assert(meadow.length/grass.length>.25&&edge>.06&&edge<.18);
    // A meadow can have quiet gaps; check broad regional coverage and
    // measurable small-scale clumping, not universal one-per-cell fill.
    const regions=new Map();
    for(const p of meadow){
      const key=Math.floor((p.x+48)/24)+":"+Math.floor((p.z+48)/24);
      regions.set(key,(regions.get(key)??0)+1);
    }
    assert.equal(regions.size,16);
    assert([...regions.values()].every(n=>n>=25),"All broad landscape regions retain meadow growth");
    const cells=new Map();
    for(const p of meadow){const key=Math.floor(p.x/2)+":"+Math.floor(p.z/2);cells.set(key,(cells.get(key)??0)+1);}
    assert([...cells.values()].filter(n=>n>=5).length>70,"Meadow tufts should form dense pockets");
    assert(cells.size<1100,"Leave space between colonies");
  }
});
