import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout,surfaceAt,profiles } from "../src/game/layout.js";
import { ecologyAnchors } from "../src/environment/ecology.js";
import { bodyRadius } from "../src/game/collision.js";
import { createWorld,joinPlayer,execute } from "../src/game/world.js";
import { createMotion } from "../src/game/motor.js";
import { pickupReach } from "../src/game/actions.js";

test("seeded habitats favor their anchors without spawning props inside them",()=>{
  const counts={};let topped=0,edge=0,meadow=0,grassTop=0;
  for(let seed=0;seed<40;seed++){
    const layout=generateLayout(seed),{placements,bushes,grass,rockHulls}=layout;
    const anchors=ecologyAnchors(placements.boulder,bushes,rockHulls,layout.woodHulls);
    assert.equal(placements.stick.length,profiles.stick.count);
    assert.equal(placements.stone.length,profiles.stone.count);
    for(const [kind,rows] of [...Object.entries(placements),["grass",grass.tufts]]){
      if(kind==="boulder")continue;
      const count=counts[kind]??={};
      for(const p of rows){
        count[p.habitat]=(count[p.habitat]??0)+1;
        if(p.habitat==="rockTop"){
          assert(["mushroom","grass"].includes(kind));
          assert(rockHulls.some(r=>r.edges.every(e=>p.x*e.nx+p.z*e.nz<e.offset)));
          if(kind==="mushroom"){
            topped++;assert(p.surfaceY>surfaceAt(p.x,p.z).y);
          }else{grassTop++;assert(Number.isFinite(p.rootY));}
          continue;
        }
        const radius=kind==="grass"?p.width*.5+Math.abs(p.bend)+Math.abs(p.lean):
          kind==="pot"?.62:kind==="stick"?p.scale[0]*.75:Math.max(p.scale[0],p.scale[2])*.50;
        assert(anchors.clear(p.x,p.z,radius),`seed ${seed}: ${kind} intersects anchor`);
        if(kind==="grass"){
          assert.equal(surfaceAt(p.x,p.z).kind,"grass");
          if(p.habitat==="edge"){edge++;assert(p.height<.37);}
          if(p.habitat==="meadow")meadow++;
        }
      }
    }
  }
  for(const kind of ["stone","pebble"])assert(counts[kind].rock+counts[kind].dirt>counts[kind].meadow*4);
  assert(counts.stick.bush>counts.stick.dirt+counts.stick.meadow);
  assert(counts.mushroom.rock+counts.mushroom.bush>counts.mushroom.meadow*4);
  assert(topped>10&&grassTop>10&&edge>100&&meadow>100);
});
test("rock-top mushrooms have a reachable face and keep their ordinary item identity",()=>{
  const layout=generateLayout(0),w=createWorld(0,layout),player=joinPlayer(w,"forager");
  const anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls);
  const i=layout.placements.mushroom.findIndex(p=>p.habitat==="rockTop");
  assert(i>=0);
  const p=layout.placements.mushroom[i],r=anchors.rock.find(r=>r.edges.every(e=>p.x*e.nx+p.z*e.nz<e.offset));
  let depth=Infinity,face;
  for(const e of r.edges){const d=e.offset-p.x*e.nx-p.z*e.nz;if(d<depth){depth=d;face=e;}}
  const reach=depth+bodyRadius+.035,x=p.x+face.nx*reach,z=p.z+face.nz*reach;
  assert(anchors.clear(x,z,bodyRadius));assert(reach<pickupReach);
  Object.assign(player.motion,createMotion(x,z,Math.atan2(x-p.x,z-p.z)));
  const id="mushroom-"+i;assert(execute(w,player.id,1,{type:"pickup",id}).ok);
  assert.equal(w.items[id].location.playerId,player.id);assert.equal(player.slots[0],id);
});
