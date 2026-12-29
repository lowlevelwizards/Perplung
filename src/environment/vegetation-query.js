import { createSpatialIndex,around } from "../game/spatial.js";
import { terrainHeight,pathCoverage,waterAt,campsitePathCoverage,surfaceAt } from "./terrain.js";
import { clamp,smooth } from "../math.js";

const cached=new WeakMap();
export function bushContactAmount(bush,point){
  const dx=point.x-bush.x,dz=point.z-bush.z,c=Math.cos(bush.yaw),s=Math.sin(bush.yaw),
    d=Math.hypot((dx*c-dz*s)/(bush.width*.56),(dx*s+dz*c)/(bush.depth*.56));
  const y=point.y??terrainHeight(point.x,point.z),base=terrainHeight(bush.x,bush.z);
  if(y>base+bush.height+.12||y<base-.65)return 0;
  // Full resistance inside the broad visible leaf skirt, easing in
  // over its fringe. A jump over the bush does not hit this ground gate.
  return smooth((1.24-d)/.26);
}
export function vegetationForLayout(layout){
  if(cached.has(layout))return cached.get(layout);
  const bushes=createSpatialIndex(4),crowns=createSpatialIndex(8),brambles=createSpatialIndex(4);
  for(const b of layout.bushes??[])bushes.set(b,b,around(b.x,b.z,Math.max(b.width,b.depth)*.74));
  for(const c of layout.treeCrowns??[])crowns.set(c,c,around(c.x,c.z,Math.max(c.width,c.depth)*.56));
  for(const b of layout.brambles??[])brambles.set(b,b,around(b.x,b.z,b.radius));
  const query={
    brambleAt(p){
      for(const b of brambles.query(around(p.x,p.z)))if((p.x-b.x)**2+(p.z-b.z)**2<b.radius**2&&p.y<surfaceAt(p.x,p.z).y+.38)return b.id;
      return null;
    },
    bushesIn:bounds=>bushes.query(bounds),
    nearbyBushes:(p,r=0)=>bushes.query(around(p.x,p.z,r)),
    nearbyCrowns:(p,r=10)=>crowns.query(around(p.x,p.z,r)),
    motionAt(p,supportId="ground"){
      if(supportId!=="ground")return {brush:0,path:0,water:0};
      let brush=0;
      for(const b of bushes.query(around(p.x,p.z)))brush=Math.max(brush,bushContactAmount(b,p));
      const water=waterAt(p.x,p.z),wet=water&&p.y<water.y+.10?water.depth:0;
      let path=pathCoverage(p.x,p.z);
      for(const site of layout.campsites??[])if((p.x-site.x)**2+(p.z-site.z)**2<13**2)path=Math.max(path,campsitePathCoverage(p.x,p.z,site));
      return {brush,path:path*(1-brush)*(wet>0?0:1),water:wet};
    }
  };
  cached.set(layout,query);return query;
}
export const terrainPace=({brush=0,path=0,water=0})=>{
  const wade=smooth(water/.32);
  return {cap:Math.min(1-.57*clamp(brush,0,1),1-.57*wade),speed:(1+.13*path-.10*brush)*(1-.22*wade)};
};
