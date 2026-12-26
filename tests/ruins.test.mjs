import test from "node:test";
import assert from "node:assert/strict";
import { masonryGeometry,rockWorldVertices } from "../src/environment/rock-geometry.js";
import { generateLayout,generateCampLayout } from "../src/game/layout.js";
import { ruinKinds } from "../src/environment/ruins.js";
import { clearOfTrails,clearOfWater,surfaceAt,terrainHeight } from "../src/environment/terrain.js";
import { sweepContact,hullContains,bodyRadius,bodyClearance,ceilingLimit,clearUnder,supportOn } from "../src/game/collision.js";
import { resolveItemSurface } from "../src/game/item-surfaces.js";
import { createMotion,advanceMotion,walkDefaults } from "../src/game/motor.js";

const layout=generateLayout(0);
test("six simple masonry meshes build three seeded landmark precincts without disrupting camp or trail",()=>{
  assert.deepEqual(Object.keys(masonryGeometry),["fieldstone","block","wedge","standingSlab","capstone","column"]);
  for(const g of Object.values(masonryGeometry)){
    assert(g.positions.length/3<=32);assert(g.indices.every(i=>i>=0&&i<g.positions.length/3));
  }
  for(const seed of [0,1,9,17]){
    const l=seed===0?layout:generateLayout(seed);
    assert.deepEqual(l.landmarks.map(s=>s.kind),ruinKinds);
    assert.equal(new Set(l.ruins.map(p=>p.id)).size,l.ruins.length);
    assert.equal(new Set(l.ruins.map(p=>p.shape)).size,6);
    assert(l.ruins.length<120);
    for(const site of l.landmarks){
      assert(clearOfWater(site.x,site.z,site.radius));
      assert(clearOfTrails(site.x,site.z,site.radius));
      const masonry=l.ruins.filter(p=>p.ruinId===site.id);
      assert.equal(new Set(masonry.map(p=>p.color)).size,1,"one stone palette per precinct");
      assert(masonry.every(p=>p.pigment>=.96&&p.pigment<=1.04));
      for(const p of masonry){
        const points=rockWorldVertices(p,terrainHeight(p.x,p.z));
        if(p.grounded)assert(points.some(q=>q.y<=terrainHeight(q.x,q.z)+.035),"buried base: "+p.id);

        const radius=Math.max(...rockWorldVertices(p,terrainHeight(p.x,p.z)).map(q=>Math.hypot(q.x-p.x,q.z-p.z)));
        assert(l.solidHulls.filter(h=>h.kind!=="ruin").every(h=>Math.hypot(h.x-p.x,h.z-p.z)>radius+h.radius-.08));
      }
      const basket=l.items.find(i=>i.id==="basket-"+site.id);assert(basket,site.id);
      assert(resolveItemSurface(l.solidHulls,basket,"basket"));
      assert(l.ruinHulls.filter(h=>h.ruinId===site.id).every(h=>Math.hypot(h.x-site.x,h.z-site.z)+h.radius<site.radius+.02));
    }
    for(const p of l.ruins){
      const points=rockWorldVertices(p,terrainHeight(p.x,p.z));
      assert(points.every(q=>Number.isFinite(q.y)));
      assert(l.ruinHulls.some(h=>h.ruinId===p.ruinId&&points.every(q=>q.y>=h.minY-1e-7&&q.y<=h.maxY+1e-7&&hullContains(h,q.x,q.z,.0001))));
    }
    assert(l.grass.tufts.filter(g=>g.habitat==="ruin").length>=90);
    assert(l.grass.tufts.filter(g=>g.habitat==="ruin").every(g=>!l.ruinHulls.some(h=>hullContains(h,g.x,g.z,g.width*.5))));
  }
  const camp=generateCampLayout(0);assert.deepEqual(layout.items.slice(0,camp.items.length),camp.items);
  assert.deepEqual(generateLayout(0).ruins,layout.ruins);
});
test("actual portal gaps are walkable, walls are solid, and overhead masonry blocks a jump only at the ceiling",()=>{
  for(const site of layout.landmarks){
    const start={...site.entry,y:surfaceAt(site.entry.x,site.entry.z).y},end={...site.interior,y:surfaceAt(site.interior.x,site.interior.z).y};
    assert(!sweepContact(layout.solidHulls,start,end),site.kind);
    const m=createMotion(start.x,start.z,site.yaw+Math.PI);
    for(let i=0;i<330;i++){
      const dx=end.x-m.position.x,dz=end.z-m.position.z,d=Math.hypot(dx,dz);if(d<.14)break;
      advanceMotion(m,1/60,{x:dx/d*.55,z:dz/d*.55},false,null,walkDefaults,null,layout.solidHulls,0,true,true,true);
    }
    assert(Math.hypot(m.position.x-end.x,m.position.z-end.z)<.16,site.kind);
    const roof=layout.ruinHulls.find(h=>h.ruinId===site.id&&h.overhead);
    const below={x:roof.x,z:roof.z,y:terrainHeight(roof.x,roof.z)};
    assert(clearUnder(roof,below.y));
    assert(resolveItemSurface(layout.solidHulls,{...below,supportId:"ground"},"stone"));
    const towardCeiling={...below,y:roof.minY-bodyClearance+.20};
    assert(ceilingLimit(layout.solidHulls,below,towardCeiling)<towardCeiling.y);
    const wall=layout.ruinHulls.find(h=>h.ruinId===site.id&&!h.overhead);
    assert(wall.surface.points.length>0&&wall.maxY>wall.minY);
    const standable=layout.ruinHulls.filter(h=>h.ruinId===site.id&&!h.overhead).some(h=>supportOn(layout.solidHulls,h.id,h.x,h.z,true));
    assert(standable);
  }
});

test("uneven ruin blocks accept more real approach angles, with valid elevated support",()=>{
  const cases=[["ruin-fieldstone:rubble-east",4,2.064062482046243],["ruin-hewn:fallen-column",5,-1.1632570626448395],["ruin-megalithic:monolith-4",6,-2.158652233848668]];
  for(const [id,minMounts,oldYaw] of cases){
    const h=layout.ruinHulls.find(h=>h.id===id);let mounted=0;
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4-(layout.landmarks.find(s=>s.id===h.ruinId).yaw-oldYaw),dx=Math.cos(a),dz=Math.sin(a);
      const radius=Math.min(...h.edges.filter(e=>e.nx*dx+e.nz*dz>1e-7).map(e=>(e.offset+bodyRadius-e.nx*h.x-e.nz*h.z)/(e.nx*dx+e.nz*dz)));
      const x=h.x+dx*(radius+.040),z=h.z+dz*(radius+.040);
      if(layout.solidHulls.some(k=>hullContains(k,x,z,bodyRadius-.002)&&!clearUnder(k,surfaceAt(x,z).y)))continue;
      const m=createMotion(x,z,Math.atan2(dx,dz));
      for(let t=0;t<135;t++){
        const before={...m.position};
        advanceMotion(m,1/60,{x:-dx*.8,z:-dz*.8},false,null,walkDefaults,null,layout.solidHulls,1,true,true,true);
        assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.15,"no lateral teleport");
        if(m.supportId===h.id&&!m.traversal&&!m.step?.lowStep){
          const hit=supportOn(layout.solidHulls,h.id,m.position.x,m.position.z,true);
          assert(hit&&Math.abs(hit.y-m.position.y)<1e-6,"actual standable crown");mounted++;break;
        }
      }
    }
    assert(mounted>=minMounts,id+": "+mounted);
  }
});

test("air catches link actual ruin crowns and preserve the narrow timing of an existing route",()=>{
  const cases=[
    ["ruin-fieldstone:east","ruin-fieldstone:back",{x:.6407518971720649,z:.47899583116181665},1,2.064062482046243],
    ["ruin-megalithic:altar","ruin-megalithic:monolith-4",{x:-.8,z:0},0,-2.2167220128274927]
  ];
  for(const [from,to,oldDirection,jumpId,oldYaw] of cases){
    const h=layout.ruinHulls.find(h=>h.id===from),angle=layout.landmarks.find(s=>s.id===h.ruinId).yaw-oldYaw,c=Math.cos(angle),s=Math.sin(angle),
      d={x:oldDirection.x*c+oldDirection.z*s,z:-oldDirection.x*s+oldDirection.z*c},m=createMotion(h.x,h.z,Math.atan2(-d.x,-d.z));
    m.position.y=supportOn(layout.solidHulls,h.id,h.x,h.z,true).y;m.supportId=from;
    for(const f of Object.values(m.feet)){f.point.y=supportOn(layout.solidHulls,from,f.point.x,f.point.z)?.y??m.position.y;f.supportId=from;}
    let caught=false,stood=false;
    for(let i=0;i<150;i++){
      const before={...m.position};
      advanceMotion(m,1/60,caught?{x:0,z:0}:d,false,null,walkDefaults,null,layout.solidHulls,jumpId,true,true,true);
      assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.15,"no lateral teleport");
      if(m.traversal?.fromAir&&m.traversal.obstacleId===to)caught=true;
      if(m.supportId===to&&!m.traversal&&!m.step?.lowStep){stood=true;break;}
    }
    assert(caught&&stood,from+" -> "+to);
    assert(supportOn(layout.solidHulls,to,m.position.x,m.position.z,true));
  }
});

test("the low end of the fieldstone west wall is accessible by walking or jumping",()=>{
  const site=layout.landmarks.find(s=>s.kind==="fieldstone"),h=layout.ruinHulls.find(h=>h.id===site.id+":west");
  // Approach the exposed single course beside the embedded rubble, from
  // both outside the wall and its end. The upper course is much higher.
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  const world=(x,z)=>({x:site.x+x*c+z*s,z:site.z-x*s+z*c});
  const target=world(-2.25,-.93);
  for(const [lx,lz] of [[-1,0],[0,-1]])for(const jumpId of [0,1]){
    const dx=lx*c+lz*s,dz=-lx*s+lz*c;
    const radius=Math.min(...h.edges.filter(e=>e.nx*dx+e.nz*dz>1e-7).map(e=>(e.offset+bodyRadius-e.nx*target.x-e.nz*target.z)/(e.nx*dx+e.nz*dz)));
    const m=createMotion(target.x+dx*(radius+.04),target.z+dz*(radius+.04),Math.atan2(dx,dz)),initial=m.position.y;
    assert(!layout.solidHulls.some(k=>hullContains(k,m.position.x,m.position.z,bodyRadius-.002)&&!clearUnder(k,m.position.y)));
    let mounted=false;
    for(let t=0;t<135;t++){
      const before={...m.position};
      advanceMotion(m,1/60,{x:-dx*.8,z:-dz*.8},false,null,walkDefaults,null,layout.solidHulls,jumpId,true,true,true);
      assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.15);
      if(m.supportId===h.id&&!m.traversal&&!m.step?.lowStep){
        const hit=supportOn(layout.solidHulls,h.id,m.position.x,m.position.z,true);
        assert(hit&&Math.abs(hit.y-m.position.y)<1e-6);
        assert(m.position.y-initial>.15&&m.position.y-initial<.48,"low course, not the high wall");
        mounted=true;break;
      }
    }
    assert(mounted,"approach "+[lx,lz,jumpId]);
  }
});
