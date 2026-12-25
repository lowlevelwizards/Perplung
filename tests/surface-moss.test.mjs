import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout,surfaceAt,cells } from "../src/game/layout.js";
import { placedWood,woodForms } from "../src/environment/wood-geometry.js";
import { mossProjection,plantSurfaceTufts } from "../src/environment/surface-moss.js";
import { createCrownSampler } from "../src/environment/ecology.js";
import { terrainNormal,tiltVector } from "../src/environment/terrain.js";

test("shared moss pigment and grass grow on actual exposed deadwood surfaces",()=>{
  const kinds=new Set();let moss=0,bare=0,shoots=0;
  for(let seed=0;seed<20;seed++){
    const l=generateLayout(seed);
    for(const w of l.deadwood){
      const surface=surfaceAt(w.x,w.z).y,geo=placedWood(w,surface),kind=woodForms[w.form].kind,
        projection=mossProjection(w,geo,surface,kind==="stump"?w.height:w.diameter);
      const tufts=[],crown=createCrownSampler(geo);plantSurfaceTufts(w,geo,projection,l.placements.mushroom,cells,tufts,surface);
      for(let i=0;i<geo.points.length;i++){
        const a=projection.attribute(geo.points[i],geo.surfaces[i]==="inner");
        assert(a.every(Number.isFinite)&&a[3]>=0&&a[3]<=4);
        if(geo.surfaces[i]==="inner"||!projection.enabled)assert.equal(a[3],0);
      }
      for(const t of tufts){
        const p=crown(t.x,t.z);
        assert(p&&Math.abs(p.y-t.rootY-.024)<1e-7&&p.slope>=.79);
        assert(l.placements.mushroom.every(m=>Math.hypot(m.x-t.x,m.z-t.z)>=.19));
        if(projection.enabled){
          assert.deepEqual(t.surfaceColor,projection.sample(p,false).map(c=>c/255));moss++;
        }else{assert(!t.surfaceColor);bare++;}
        kinds.add(kind);shoots++;
      }
    }
  }
  assert.equal(kinds.size,2);assert(shoots>100&&moss>50&&bare>10);
});

test("stump moss follows the bark surface instead of repeating the same crown texel vertically",()=>{
  const w=generateLayout(0).deadwood.find(w=>woodForms[w.form].kind==="stump");
  const surface=surfaceAt(w.x,w.z).y,geo=placedWood(w,surface),projection=mossProjection(w,geo,surface,w.height);
  const top={x:w.x+Math.cos(w.yaw)*w.diameter*.45,y:geo.groundLift+w.height,z:w.z-Math.sin(w.yaw)*w.diameter*.45};
  const below={...top,y:top.y-w.diameter*.2};
  const a=projection.project(top),b=projection.project(below);
  assert(Math.hypot(a.u-b.u,a.v-b.v)>.13);
  assert(Math.hypot(b.u-.5,b.v-.5)>Math.hypot(a.u-.5,a.v-.5));
});

test("log pigment unfolds both vertical end-grain faces and barrel sides",()=>{
  const l=generateLayout(0),forms=["fallen","hollow"];
  for(const form of forms){
    const w=l.deadwood.find(w=>w.form===form);assert(w);
    const surface=surfaceAt(w.x,w.z).y,geo=placedWood(w,surface),projection=mossProjection(w,geo,surface,w.diameter);
    const c=Math.cos(w.yaw),s=Math.sin(w.yaw);
    const normal=terrainNormal(w.x,w.z),at=(x,z,y)=>{
      const [wx,wy,wz]=tiltVector(x*c+z*s,y,-x*s+z*c,normal);
      return {x:w.x+wx,z:w.z+wz,y:geo.groundLift+wy};
    };
    for(const sign of [-1,1]){
      const top=at(0,sign*w.length*.5,w.diameter*.35),low={...top,y:top.y-w.diameter*.25};
      const a=projection.project(top),b=projection.project(low);
      assert(sign*(b.v-a.v)>.10,"end grain must not repeat a vertical texel");
    }
    const top=at(w.diameter*.40,0,w.diameter*.35),low={...top,y:top.y-w.diameter*.25};
    assert(projection.project(low).u-projection.project(top).u>.10,"barrel must not repeat a vertical texel");
  }
});
