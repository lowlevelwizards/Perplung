// One persistent coil owns its attachments. Routes are bounded sampled
// curves over the real terrain, not a collection of simulated rigid bodies.
import { surfaceAt,groundSurface,terrainSlope,terrainNormal,groundNormal,clearOfSteepTerrain,playableExtent,waterAt } from "../environment/terrain.js";
import {definitionForLayout} from "./world-definition.js";
import { rockColliders,hullContains,bodyRadius,sweepContact,climbContact,clearUnder } from "./collision.js";
import { nearbyHulls,hullById,around } from "./spatial.js";
import { resolveItemSurface,groundSupport } from "./item-surfaces.js";
import {itemIndex} from "./item-index.js";
import { clamp,lerp,smooth } from "../math.js";

export const ropeLength=12,ropeRadius=.042,ropeReach=1.02,ropeHoldMs=850;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),d3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const mix=(a,b,t)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),z:lerp(a.z,b.z,t)});
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.max(Math.abs(p.x),Math.abs(p.z))<playableExtent;
const ground=(p,hulls)=>({...p,y:groundSurface(hulls,p.x,p.z).y});
const eligible=h=>h?.id&&(h.id.startsWith("rope-anchor:")||h.id.startsWith("tree")&&h.radius>=.23&&h.radius<1.25||
  h.id.startsWith("rock")&&h.kind!=="stepping"&&h.maxY-h.minY>.55&&h.radius<1.40||h.kind==="ruin"&&h.radius<.90&&h.maxY-h.minY>.65);
export function addCrossingAnchors(layout){
  const {geography}=definitionForLayout(layout),{upper,lower}=geography.crossings.escarpment,{north,south}=geography.crossings.gorge;
  // Reserve natural upright stones just beside the established trailheads,
  // before the outer ecology competes for their space.
  for(const [key,base,dx,dz] of [["high",upper,-1.1,1.25],["low",lower,1.25,1.2],["north",north,-1.4,0],["south",south,-1.4,0]]){
    const x=base[0]+dx,z=base[1]+dz;
    if(!clearOfSteepTerrain(x,z,.55))continue;
    const rock={id:"rope-anchor:"+key,x,z,scale:[.58,.92,.58],rotation:[0,key==="north"?.6:.25,0],color:"#AAA08E",burial:.18,shape:"upright",moss:false};
    layout.placements.boulder.push(rock);layout.rockHulls.push(...rockColliders([rock]));
  }
  // A single abandoned starter coil makes the first traversal tool
  // discoverable without changing the weighted basket loot.
  for(const [x,z] of geography.home.ropeCandidates){
    const p=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},"rope");
    if(!p||layout.items.some(i=>dist(i,p)<.48))continue;
    const item={id:"rope-0",kind:"rope",x,z,supportId:p.supportId,surfaceY:p.surfaceY,scale:[.22,.22,.22],rotation:[0,.6,0],burial:.025};
    layout.placements.rope.push(item);layout.items.push(item);break;
  }
  return layout;
}
function rim(h,a){
  const dx=Math.cos(a),dz=Math.sin(a);
  let r=Infinity;
  for(const e of h.edges){const d=e.nx*dx+e.nz*dz;if(d>1e-7)r=Math.min(r,(e.offset-e.nx*h.x-e.nz*h.z)/d);}
  return {dx,dz,r};
}
// Cross-section of the actual posed mesh at the tying height. A full
// footprint (especially roots or a tapering rock) is not the knot shape.
const sections=new WeakMap();
function wrapSection(h,y){
  let cached=sections.get(h);if(cached?.y===y)return cached.ring;
  const segments=[],mesh=h.surface;
  if(mesh?.indices.length)for(let i=0;i<mesh.indices.length;i+=3){
    const tri=mesh.indices.slice(i,i+3).map(j=>mesh.points[j]),cross=[];
    for(let j=0;j<3;j++){const a=tri[j],b=tri[(j+1)%3];if((a.y<=y)===(b.y<=y))continue;cross.push(mix(a,b,(y-a.y)/(b.y-a.y)));}
    if(cross.length===2)segments.push(cross);
  }
  const ring=Array.from({length:32},(_,i)=>{
    const angle=i*Math.PI/16,{dx,dz,r}=rim(h,angle);
    let radius=0;
    for(const [a,b] of segments){
      const sx=b.x-a.x,sz=b.z-a.z,ax=a.x-h.x,az=a.z-h.z,den=dx*sz-dz*sx;
      if(Math.abs(den)<1e-9)continue;
      const t=(ax*sz-az*sx)/den,u=(ax*dz-az*dx)/den;
      if(t>=0&&u>=-1e-6&&u<=1+1e-6)radius=Math.max(radius,t);
    }
    radius=(radius||r)+ropeRadius*.92;
    return {x:h.x+dx*radius,y,z:h.z+dz*radius};
  });
  cached={y,ring};sections.set(h,cached);return ring;
}
export function ropeAnchor(hulls,id,side){
  const h=hullById(hulls,id);
  if(!eligible(h)||!Number.isInteger(side)||side<0||side>7)return null;
  const {dx,dz,r}=rim(h,side*Math.PI/4);
  if(!Number.isFinite(r)||r<0||r>2)return null;
  const stand=ground({x:h.x+dx*(r+.40),z:h.z+dz*(r+.40)},hulls),centerY=groundSurface(hulls,h.x,h.z).y,
    y=Math.min(h.maxY-.14,centerY+Math.min(.47,(h.maxY-centerY)*.42));
  if(!clearOfSteepTerrain(stand.x,stand.z,.10)||waterAt(stand.x,stand.z)||Math.abs(y-stand.y)>.83||y-stand.y<.13||
    nearbyHulls(hulls,around(stand.x,stand.z,.30)).some(k=>k!==h&&!clearUnder(k,stand.y)&&hullContains(k,stand.x,stand.z,bodyRadius-.01)))return null;
  const wrap=wrapSection(h,y),point=wrap[side*4];
  return {id,side,point,stand,center:{x:h.x,y,z:h.z},radius:r,rx:(h.maxX-h.minX)*.5,rz:(h.maxZ-h.minZ)*.5,wrap};
}
export function nearbyRopeAnchors(hulls,p,range=3){
  const result=[];
  for(const h of nearbyHulls(hulls,around(p.x,p.z,range+1.5))){
    if(!eligible(h))continue;
    for(let side=0;side<8;side++){const a=ropeAnchor(hulls,h.id,side);if(a&&dist(p,a.stand)<=range&&Math.abs(p.y-a.stand.y)<.8)result.push(a);}
  }
  return result.sort((a,b)=>dist(p,a.stand)-dist(p,b.stand));
}
export const anchorReachable=(p,a,hulls)=>!!a&&dist(p,a.stand)<=ropeReach&&Math.abs(p.y-a.stand.y)<.48&&!sweepContact(hulls,p,a.stand,bodyRadius-.06,h=>h.id!==a.id);
export function ropeItems(state){return itemIndex(state).kind("rope").filter(i=>i.rope);}
export const ropeAttached=i=>i?.kind==="rope"&&!!i.rope;
export const occupiedAnchor=(state,id,skip)=>ropeItems(state).some(i=>i.id!==skip&&(i.rope.a.id===id||i.rope.b?.id===id));
export const ropeEndFor=p=>({x:p.x,y:p.y+.62,z:p.z});
// A convex obstacle's expanded vertices are real corner contacts. Cache
// immutable geometry; no rigid body allocation or pathfinding grid.
const cornerCache=new WeakMap();
function corners(h){
  if(cornerCache.has(h))return cornerCache.get(h);
  const margin=ropeRadius+.06,points=[];
  for(let i=0;i<h.edges.length;i++){
    const a=h.edges[i],b=h.edges[(i+1)%h.edges.length],det=a.nx*b.nz-a.nz*b.nx;
    if(Math.abs(det)<1e-7)continue;
    const x=((a.offset+margin)*b.nz-a.nz*(b.offset+margin))/det,z=(a.nx*(b.offset+margin)-(a.offset+margin)*b.nx)/det;
    if(Number.isFinite(x+z))points.push({x,z});
  }
  cornerCache.set(h,points);return points;
}
function detour(h,from,to,preferred=[],hulls){
  const ring=corners(h);if(ring.length<3)return null;
  const clear=(a,b)=>!sweepContact([h],a,b,ropeRadius);
  const starts=ring.map((p,i)=>clear(from,p)?i:-1).filter(i=>i>=0),ends=ring.map((p,i)=>clear(p,to)?i:-1).filter(i=>i>=0);
  let best=null,cost=Infinity;
  for(const i of starts)for(const j of ends)for(const sign of [-1,1]){
    const points=[ring[i]];let k=i;
    while(k!==j&&points.length<=ring.length){k=(k+sign+ring.length)%ring.length;points.push(ring[k]);}
    if(points.length>ring.length)continue;
    let length=dist(from,points[0])+dist(points.at(-1),to);
    for(let n=1;n<points.length;n++)length+=dist(points[n-1],points[n]);
    // Preserve the side already occupied by the rope until its chord
    // clears the obstacle; near-equal alternative paths cannot flicker.
    const reuse=points.some(p=>preferred.some(q=>q.id===h.id&&dist(p,q)<.08));
    if(preferred.some(q=>q.id===h.id)&&!reuse)length+=3;
    if(length>=cost)continue;
    cost=length;best=points.map((p,n)=>({x:p.x,z:p.z,y:Math.max(groundSurface(hulls,p.x,p.z).y+ropeRadius,lerp(from.y,to.y,(n+1)/(points.length+1))-.13),id:h.id}));
  }
  return best;
}
export function ropeCurve(a,end,hulls,second=null,guide=[]){
  if(!finite(a?.point)||!finite(end)||!Number.isFinite(end.y))return null;
  end={x:end.x,y:end.y,z:end.z};
  const fixed=a.point,ignored=h=>h.id===a.id||h.id===second?.id;
  if(d3(fixed,end)>ropeLength+4)return null;
  // Rope leaves the actual tied circumference tangentially. Walking
  // behind the anchor wraps around it rather than passing through it.
  let lead=[fixed];
  if(a.wrap?.length&&a.center){
    const ring=a.wrap,startIndex=a.side*4,rx=fixed.x-a.center.x,rz=fixed.z-a.center.z;
    const aim=guide?.[0]??end;
    if(rx*(aim.x-fixed.x)+rz*(aim.z-fixed.z)<0){
      let best=Infinity;
      for(const sign of [-1,1]){
        const arc=[fixed];let cost=0;
        for(let j=1;j<=ring.length/2;j++){
          const p=ring[(startIndex+j*sign+ring.length)%ring.length],prev=arc.at(-1);
          const q={...p,y:p.y+.012};cost+=d3(prev,q);arc.push(q);
          const nx=p.x-a.center.x,nz=p.z-a.center.z;
          if(nx*(aim.x-p.x)+nz*(aim.z-p.z)>=0){
            const length=cost+d3(q,aim);
            if(length<best){best=length;lead=arc;}break;
          }
        }
      }
    }
  }
  const start=lead.at(-1);
  function segment(from,to){
    const distance=dist(from,to),count=Math.max(2,Math.min(64,Math.ceil(distance/.22))),points=[{...from}],sag=Math.min(.40,distance*.032);
    for(let i=1;i<=count;i++){
      const t=i/count,p=i===count?{...to}:mix(from,to,t);
      if(i!==count){p.y-=sag*Math.sin(Math.PI*t);p.y=Math.max(p.y,groundSurface(hulls,p.x,p.z).y+ropeRadius,waterAt(p.x,p.z)?.y??-Infinity);}
      const prev=points.at(-1);
      // Continuous segment contact prevents a narrow corner being skipped
      // between the samples and then reappearing on the next frame.
      const hit=sweepContact(hulls,prev,p,ropeRadius,h=>!ignored(h)&&Math.min(prev.y,p.y)<h.maxY+ropeRadius&&Math.max(prev.y,p.y)>h.minY-.05);
      for(const h of nearbyHulls(hulls,around(p.x,p.z,ropeRadius))){
        if(ignored(h)||!hullContains(h,p.x,p.z,ropeRadius)||p.y>=h.maxY+ropeRadius||p.y<h.minY-.05)continue;
        const crown=h.traversable!==false&&h.maxY-p.y<=1.25?climbContact(h,p.x,p.z,.12):null;
        if(!crown)return {blocked:h};
        if(i!==count)p.y=Math.max(p.y,crown.y+ropeRadius);
      }
      if(hit&&hit.hull.traversable===false)return {blocked:hit.hull};
      points.push(p);
    }
    return {points};
  }
  // Reuse contact corners only when needed; unwrap one at a time when the
  // neighboring chord clears. This keeps the polyline attached during
  // walking around several obstacles instead of choosing a new side.
  const direct=segment(start,end);
  let knots=[{...start},...(direct.points?[]:guide.filter(q=>finite(q)&&Number.isFinite(q.y)&&!ignored({id:q.id})).slice(0,20)),end];
  for(let i=1;i<knots.length-1;){
    if(segment(knots[i-1],knots[i+1]).points)knots.splice(i,1);else i++;
  }
  let paths=[],attempt=0;
  for(let i=1;i<knots.length;){
    const result=segment(knots[i-1],knots[i]);
    if(result.points){paths.push(result.points);i++;continue;}
    if(++attempt>6||knots.length>24)return null;
    const bend=detour(result.blocked,knots[i-1],knots[i],guide,hulls)?.filter(q=>dist(q,knots[i-1])>.025&&dist(q,knots[i])>.025);
    if(!bend?.length||bend.every(q=>knots.some(p=>dist(q,p)<.025)))return null;
    knots.splice(i,0,...bend);
  }
  const points=[...lead.slice(0,-1),...paths.flatMap((p,i)=>i?p.slice(1):p)];
  if(!points.length||points.some(p=>!finite(p)||!Number.isFinite(p.y)))return null;
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,length,guide:knots.slice(1,-1)};
}
// Short constrained relaxation over the shared collision route. This
// adds physically plausible slack between contacts without rigid bodies,
// an unbounded rope solver, or per-node colliders. Anchor/end fixed.
export function relaxRope(curve,hulls,anchor,second=null){
  if(!curve||curve.points.length<3)return curve;
  const points=curve.points.map(p=>({...p})),rest=points.slice(1).map((p,i)=>d3(points[i],p)*1.012);
  const project=p=>{
    const floor=Math.max(groundSurface(hulls,p.x,p.z).y+ropeRadius+.008,(waterAt(p.x,p.z)?.y??-Infinity)+.025);
    p.y=Math.max(floor,p.y);
    for(const h of nearbyHulls(hulls,around(p.x,p.z,ropeRadius))){
      if(h.id===anchor.id||h.id===second?.id||p.y<h.minY||p.y>=h.maxY+ropeRadius||!hullContains(h,p.x,p.z,ropeRadius))continue;
      const top=climbContact(h,p.x,p.z,.12);
      if(top&&top.y-p.y<.16){p.y=Math.max(p.y,top.y+.028);continue;}
      let nearest=null,depth=Infinity;for(const e of h.edges){const d=e.offset+ropeRadius-p.x*e.nx-p.z*e.nz;if(d<depth){depth=d;nearest=e;}}
      if(nearest&&depth>0){p.x+=nearest.nx*depth;p.z+=nearest.nz*depth;}
    }
  };
  for(let pass=0;pass<3;pass++){
    for(let i=1;i<points.length-1;i++)points[i].y-=.014;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],length=d3(a,b),excess=length-rest[i-1];if(excess<=0||length<1e-6)continue;
      const t=excess/length,dx=(b.x-a.x)*t,dy=(b.y-a.y)*t,dz=(b.z-a.z)*t,
        wa=i===1?0:i===points.length-1?1:.5,wb=1-wa;
      a.x+=dx*wa;a.y+=dy*wa;a.z+=dz*wa;b.x-=dx*wb;b.y-=dy*wb;b.z-=dz*wb;
    }
    for(let i=1;i<points.length-1;i++)project(points[i]);
  }
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  // Never let decorative relaxation add length beyond what authority owns.
  return length<=ropeLength+.01?{points,length,guide:curve.guide}:curve;
}
// A free single-ended rope is not a taut bridge. Once it lands, gravity
// settles every paid-out section onto the same terrain/solid surface used
// by locomotion. Preserve the wrapped knot and the route's real corners.
// Sample and save the resulting curve once; traversal and rendering use
// exactly the same curve, with no per-frame terrain re-solve.
export function settledRopeCurve(a,route,hulls){
  if(!route?.points?.length)return null;
  const dense=[{...route.points[0]}];
  for(let i=1;i<route.points.length;i++){
    const p=route.points[i-1],q=route.points[i],n=Math.max(1,Math.ceil(d3(p,q)/.14));
    for(let j=1;j<=n;j++)dense.push(mix(p,q,j/n));
  }
  const points=[{...dense[0]}];let traveled=0,length=0;
  for(let i=1;i<dense.length;i++){
    const p=dense[i],prev=dense[i-1];traveled+=dist(prev,p);
    let y=groundSurface(hulls,p.x,p.z).y,normal=groundNormal(hulls,p.x,p.z);
    const water=waterAt(p.x,p.z);if(water&&water.y>y){y=water.y;normal=[0,1,0];}
    for(const h of nearbyHulls(hulls,around(p.x,p.z,ropeRadius))){
      if(h.id===a.id||h.traversable===false||!hullContains(h,p.x,p.z))continue;
      const contact=climbContact(h,p.x,p.z,.10);
      if(contact&&contact.y>y&&contact.y<=p.y+.30){y=contact.y;normal=contact.normal;}
    }
    // On steep heightfield surfaces, a vertical lift alone is mostly
    // inside the wall. Push perpendicular to the cliff face instead.
    const [nx,ny,nz]=normal,fade=smooth(traveled/.60),clearance=ropeRadius+.012,
      x=lerp(p.x,p.x+nx*clearance,fade),z=lerp(p.z,p.z+nz*clearance,fade),
      targetY=Math.max(y+ny*clearance,groundSurface(hulls,x,z).y+ropeRadius*.55),
      q={x,z,y:lerp(p.y,targetY,fade)};
    const previous=points.at(-1),segment=d3(previous,q);
    if(segment<.002)continue;
    if(length+segment>=ropeLength-.012){
      const end=mix(previous,q,(ropeLength-.012-length)/segment);points.push(end);length=ropeLength-.012;
      return {points,length,guide:route.guide,trimmed:true};
    }
    points.push(q);length+=segment;
  }
  return {points,length,guide:route.guide,trimmed:false};
}
export function deployedRopeCurve(r,hulls){
  if(!r)return null;
  if(!r.b&&r.path?.length>1){
    let length=0;for(let i=1;i<r.path.length;i++)length+=d3(r.path[i-1],r.path[i]);
    return {points:r.path,length,guide:r.guide};
  }
  const route=ropeCurve(r.a,r.b?.point??r.end,hulls,r.b,r.guide);
  return r.b?relaxRope(route,hulls,r.a,r.b):settledRopeCurve(r.a,route,hulls);
}
export function pointOnRope(points,d){
  for(let i=1;i<points.length;i++){const l=d3(points[i-1],points[i]);if(d<=l)return mix(points[i-1],points[i],clamp(d/Math.max(.0001,l),0,1));d-=l;}
  return {...points.at(-1)};
}
// A throw is a direction and impulse, not a prescribed landing. Advance
// the free end with gravity, terrain friction and solid contacts. The
// tether limits range; any final resting surface emerges from the throw.
// Precompute at acceptance using the fixed step so every client plays
// the exact same bounded physical result without streaming physics ticks.
export function ropeDropPlan(rope,position,requested,hulls){
  if(!rope||!finite(requested))return null;
  const dx=requested.x-position.x,dz=requested.z-position.z,reach=Math.hypot(dx,dz),d=Math.max(.001,reach);
  const hand=ropeEndFor(position),direction={x:dx/d,z:dz/d};
  const power=reach<.40?0:clamp(reach,1.2,4.5);
  let p={...hand},vx=direction.x*power*1.42,vz=direction.z*power*1.42,vy=power?.85+power*.24:0;
  const frames=[{...p}],dt=1/60,radius=.065;
  let still=0,landed=false,supportId=groundSupport,elapsed=0,prevCurve=ropeCurve(rope.a,p,hulls,null,rope.guide);
  for(let step=1;step<=180;step++){
    const old=p;vy-=9.81*dt;
    p={x:old.x+vx*dt,y:old.y+vy*dt,z:old.z+vz*dt};
    const boundary=playableExtent-.10;p.x=clamp(p.x,-boundary,boundary);p.z=clamp(p.z,-boundary,boundary);
    const collision=sweepContact(hulls,old,p,radius,h=>h.id!==rope.a.id&&Math.min(old.y,p.y)<h.maxY+radius&&Math.max(old.y,p.y)>h.minY-radius);
    if(collision){
      p.x=lerp(old.x,p.x,Math.max(0,collision.t-.02));p.z=lerp(old.z,p.z,Math.max(0,collision.t-.02));
      const impact=vx*collision.nx+vz*collision.nz;
      if(impact<0){vx-=impact*1.28*collision.nx;vz-=impact*1.28*collision.nz;}
      vx*=.65;vz*=.65;
    }
    const floor=groundSurface(hulls,p.x,p.z).y,water=waterAt(p.x,p.z);
    let y=Math.max(floor,water?.y??-Infinity),normal=water&&water.y>=floor?[0,1,0]:groundNormal(hulls,p.x,p.z);
    supportId=water&&water.y>=floor?"water":groundSupport;
    for(const h of nearbyHulls(hulls,around(p.x,p.z,radius))){
      if(h.id===rope.a.id||!hullContains(h,p.x,p.z,.01))continue;
      const top=climbContact(h,p.x,p.z,.12);
      if(top&&old.y>=top.y-radius&&top.y>y){y=top.y;normal=top.normal;supportId=h.id;}
    }
    landed=p.y<=y+radius;
    if(landed){
      p.y=y+radius;
      if(vy<-.8){vy=-vy*.18;vx*=.57;vz*=.57;}else vy=0;
      const steep=normal[1]<.78;
      vx=vx*(steep?.97:.82)+normal[0]*(steep?9.81:1.2)*dt;
      vz=vz*(steep?.97:.82)+normal[2]*(steep?9.81:1.2)*dt;
    }
    // Evaluate the real rope route at 20 Hz, or immediately near maximum
    // length. Reject a move that would pull the free end through a solid.
    if(step%3===0||d3(rope.a.point,p)>ropeLength-.3){
      const route=ropeCurve(rope.a,p,hulls,null,prevCurve?.guide??rope.guide);
      if(!route||route.length>ropeLength){
        const last=prevCurve?.points.at(-1)??old;
        if(route){const clipped=pointOnRope(route.points,ropeLength-.008);p=clipped;}
        else p={...last};
        const n=d3(rope.a.point,p)||1,ux=(p.x-rope.a.point.x)/n,uy=(p.y-rope.a.point.y)/n,uz=(p.z-rope.a.point.z)/n,out=vx*ux+vy*uy+vz*uz;
        if(out>0){vx-=ux*out;vy-=uy*out;vz-=uz*out;}
        vx*=.70;vy*=.70;vz*=.70;
      }else prevCurve=route;
    }
    elapsed=step*dt;
    if(step%3===0)frames.push({...p});
    const resting=Math.hypot(vx,vy,vz)<.15;
    still=resting?still+1:0;
    if(still>=12&&step>18)break;
  }
  let end=p,q=resolveItemSurface(hulls,{x:p.x,z:p.z,supportId}, "rope",true),curve=ropeCurve(rope.a,end,hulls,null,prevCurve?.guide??rope.guide);
  if(q&&Math.abs(p.y-q.surfaceY)<.20){
    const groundEnd={x:q.x,y:q.surfaceY+radius,z:q.z},groundCurve=ropeCurve(rope.a,groundEnd,hulls,null,prevCurve?.guide??rope.guide);
    if(groundCurve&&groundCurve.length<=ropeLength){end=groundEnd;curve=groundCurve;}
    else q=null;
  }else q=null;
  if(!curve||curve.length>ropeLength+.02){end=prevCurve?.points.at(-1)??hand;curve=ropeCurve(rope.a,end,hulls,null,prevCurve?.guide??rope.guide);q=null;}
  if(!curve)return null;
  const airEnd=!q&&end.y-groundSurface(hulls,end.x,end.z).y>1.05;
  // A paid-out end which is still genuinely in the air cannot magically
  // stretch down to the ground. Keep the free span; the terrain-settled
  // route is still authoritative for every grounded throw.
  const laid=airEnd?curve:settledRopeCurve(rope.a,curve,hulls);if(!laid)return null;
  const oldEnd=end;end=laid.points.at(-1);curve=laid;
  q=resolveItemSurface(hulls,{x:end.x,z:end.z},"rope",false);
  // A trimmed end halfway down a steep face is still attached and
  // climbable, but cannot be picked up from an inaccessible surface.
  if(q&&Math.abs(q.surfaceY-end.y)<.18&&dist(q,end)<.19){q={...q,x:end.x,z:end.z};}
  else q=null;
  // Pay out/settle the final bit gradually rather than snapping the coil
  // from the ballistic endpoint to the face when the transfer completes.
  const settle=d3(oldEnd,end);
  if(settle>.04){const n=Math.min(16,Math.max(3,Math.ceil(settle/.12)));for(let i=1;i<=n;i++)frames.push(mix(oldEnd,end,smooth(i/n)));elapsed+=n*.05;}
  else frames.push({...end});
  return {point:q??{x:end.x,z:end.z,surfaceY:end.y,supportId:"rope-air"},end,grounded:!!q,curve,frames,duration:Math.max(.30,elapsed)};
}
export function ropeFlightPoint(frames,t){
  if(!frames?.length)return null;
  const i=clamp(t,0,1)*(frames.length-1),j=Math.floor(i);
  return mix(frames[j],frames[Math.min(j+1,frames.length-1)],i-j);
}
export function ropeLimitDrive(rope,position,input,hulls,motion=null){
  if(!rope){if(motion)delete motion.tether;return input;}
  const strength=Math.hypot(input.x,input.z),end=ropeEndFor(position);
  const last=motion?.tether?.anchor===rope.a.id?motion.tether:null;
  let curve;
  if(last&&d3(last.end,end)<.085)curve=last;
  else{
    curve=ropeCurve(rope.a,end,hulls,null,last?.guide??rope.guide);
    if(curve&&motion)motion.tether={anchor:rope.a.id,end,length:curve.length,guide:curve.guide};
  }
  if(strength<.01)return input;
  const d=d3(rope.a.point,end);
  if(curve&&curve.length<ropeLength-1.30)return input;
  const ahead={x:position.x+input.x/strength*.36,z:position.z+input.z/strength*.36},
    next=ropeCurve(rope.a,ropeEndFor(ground(ahead,hulls)),hulls,null,curve?.guide??last?.guide??rope.guide);
  if(!curve||!next)return d3(rope.a.point,ropeEndFor(ground(ahead,hulls)))<d?input:{...input,x:0,z:0};
  if(next.length<=curve.length+.015)return input;
  // Budget the planted stride and the offset animated hand before
  // reaching full length. Inward/tangential movement remains free.
  const factor=smooth((ropeLength-curve.length-.28)/.75);
  return factor>=.999?input:{...input,x:input.x*factor,z:input.z*factor};
}
// Traverse the actual cable, independent of map generation or a designated
// trail. Choose a nearby safe landing when the coil comes to rest on the
// lip/edge of a slope, or keep the end suspended when no landing exists.
function endStand(end,hulls){
  let best=null,cost=Infinity;
  for(const radius of [0,.28,.52,.78])for(let i=0;i<(radius?12:1);i++){
    const angle=i*Math.PI/6,x=end.x+Math.cos(angle)*radius,z=end.z+Math.sin(angle)*radius,
      q=ground({x,z},hulls),height=Math.abs(q.y-end.y);
    if(height>.85||waterAt(x,z)||!clearOfSteepTerrain(x,z,.12))continue;
    if(nearbyHulls(hulls,around(x,z,bodyRadius)).some(h=>!clearUnder(h,q.y)&&h.maxY>q.y+.06&&hullContains(h,x,z,bodyRadius-.01)))continue;
    const score=radius+height*.65;if(score<cost){best=q;cost=score;}
  }return best;
}
export function ropeTravelPlan(item,hulls){
  const r=item?.rope;if(!r||item.location.type==="inventory"||item.location.type==="transfer")return null;
  const end=r.b?.point??r.end;if(!end)return null;
  const a=r.a.stand,landing=r.b?.stand??(r.grounded?endStand(end,hulls):null),dangling=!landing,
    b=landing??{x:end.x,y:Math.max(groundSurface(hulls,end.x,end.z).y,end.y-.65),z:end.z};
  if(!finite(a)||!finite(b)||d3(a,b)<.8)return null;
  const curve=deployedRopeCurve(r,hulls);
  if(!curve||curve.length>ropeLength+.22)return null;
  const gap=curve.points.filter(p=>groundSurface(hulls,p.x,p.z).y<Math.min(a.y,b.y)-.8&&p.y-groundSurface(hulls,p.x,p.z).y>1.2).length;
  // Distinguish traversable cliff from open space using the actual cable,
  // not merely the difference in endpoint elevations. A steep cliff can
  // be above terrain without a clear body-sized space beneath the strand.
  const free=p=>p.y-groundSurface(hulls,p.x,p.z).y>1.35;
  const span=r.b&&gap>=3,grade=Math.abs(r.a.point.y-end.y)/Math.max(.1,dist(r.a.point,end));
  const hang=!r.b&&dangling&&free(end)&&free(pointOnRope(curve.points,Math.max(0,curve.length-.65)));
  const suspended=span||hang;
  const high=Math.max(...curve.points.map(p=>p.y)),low=Math.min(...curve.points.map(p=>p.y)),
    type=hang?"hanging":span?(grade>.14&&Math.abs(a.y-b.y)>1.15?"zipline":"balance"):dangling||Math.abs(a.y-b.y)>1.0||high-low>1.25?"climb":"handline";
  const points=[a],grips=[curve.points[0]],walls=[0],air=[0],normals=[[0,1,0]],n=Math.max(10,Math.min(84,Math.ceil(curve.length/.15))),
    overallX=end.x-r.a.point.x,overallZ=end.z-r.a.point.z,overallLength=Math.hypot(overallX,overallZ)||1,
    side=((a.x-r.a.point.x)*-overallZ+(a.z-r.a.point.z)*overallX)>=0?1:-1;
  let pivot=null,pivotS=0;
  if(hang){
    // Last terrain/obstacle-supported point before the free tail.
    // Use that contact as the pendulum hinge, not the whole tied route.
    let along=0;
    for(let i=1;i<curve.points.length;i++){
      along+=d3(curve.points[i-1],curve.points[i]);
      if(curve.points[i].y-groundSurface(hulls,curve.points[i].x,curve.points[i].z).y<.20){pivot=curve.points[i];pivotS=along;}
    }
    pivot??=curve.points[0];
  }
  for(let i=1;i<n;i++){
    const t=i/n,p=mix(a,b,t),cable=pointOnRope(curve.points,curve.length*t),fit=smooth(t/.11)*smooth((1-t)/.11);
    p.x=lerp(p.x,cable.x,fit);p.z=lerp(p.z,cable.z,fit);
    const before=pointOnRope(curve.points,Math.max(0,curve.length*t-.20)),after=pointOnRope(curve.points,Math.min(curve.length,curve.length*t+.20)),
      dx=after.x-before.x,dz=after.z-before.z,d=Math.hypot(dx,dz),
      sampleNormals=[before,cable,after].map(q=>groundNormal(hulls,q.x,q.z)),
      sum=sampleNormals.reduce((acc,q)=>acc.map((v,j)=>v+q[j]),[0,0,0]),nl=Math.hypot(...sum)||1,
      normal=sum.map(v=>v/nl),[nx,ny,nz]=normal,horizontal=Math.hypot(nx,nz)||1,
      wall=type==="climb"?smooth((.86-ny)/.40)*fit:0;
    if(type==="climb"||type==="handline"){
      // A single-ended rope lying on flat ground is a walking approach.
      // Only on a steep face does the cable sample represent the actor's
      // chest grip. Offset by enough wall clearance for the whole body.
      const bodyOffset=clamp(.68*ny/horizontal+.10,.31,.45)*wall;
      p.x+=nx/horizontal*bodyOffset;p.z+=nz/horizontal*bodyOffset;
      const lateral=.19*(1-wall)*side*fit;
      p.x+=(d>.025?-dz/d:-overallZ/overallLength)*lateral;
      p.z+=(d>.025?dx/d:overallX/overallLength)*lateral;
    }
    const groundY=groundSurface(hulls,p.x,p.z).y;
    const weight=suspended?smooth((cable.y-groundY-.24)/1.12)*fit:0;
    p.y=type==="balance"?lerp(groundY,Math.max(groundY,cable.y+ropeRadius*.55),fit):
      suspended?lerp(groundY,Math.max(groundY,cable.y-1.02),fit):
      type==="climb"?Math.max(groundY,lerp(groundY,cable.y-.68,wall)):groundY;
    for(const h of nearbyHulls(hulls,around(p.x,p.z,bodyRadius))){
      if(h.id===r.a.id||h.id===r.b?.id||clearUnder(h,p.y)||h.maxY<=p.y+.05||!hullContains(h,p.x,p.z,bodyRadius-.025))continue;
      let face=null,depth=Infinity;
      for(const e of h.edges){const d=e.offset+bodyRadius+.015-p.x*e.nx-p.z*e.nz;if(d<depth){face=e;depth=d;}}
      if(!face||depth>.65)return null;
      p.x+=face.nx*depth;p.z+=face.nz*depth;p.y=Math.max(p.y,groundSurface(hulls,p.x,p.z).y);
    }
    points.push(p);grips.push(cable);walls.push(wall);air.push(weight);normals.push(normal);
  }
  if(hang)b.y=Math.max(groundSurface(hulls,b.x,b.z).y,end.y-1.02);
  points.push(b);grips.push(curve.points.at(-1));walls.push(0);air.push(hang?1:0);normals.push([0,1,0]);
  // Reject little changes of terrain gradient as animation positions.
  // Smooth the root path once, never the actual rope/surface contacts.
  for(let pass=0;pass<2&&type==="climb";pass++){
    const prior=points.map(p=>({...p}));
    for(let i=1;i<points.length-1;i++){
      const p=points[i],a=prior[i-1],b=prior[i+1];
      p.x=lerp(p.x,(a.x+b.x)*.5,.25);p.z=lerp(p.z,(a.z+b.z)*.5,.25);
      p.y=Math.max(groundSurface(hulls,p.x,p.z).y,lerp(p.y,(a.y+b.y)*.5,.28));
    }
  }
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,grips,walls,air,normals,length,type,rope:curve.points,ropeLength:curve.length,a,b,dangling,freeEnd:!r.b,
    ...(pivot?{pivot,pivotS}:{} )};
}
// One distance sample supplies the actor, actual cable point and the local
// wall normal. Locomotion, camera and IK therefore agree on transitions.
export function ropeContactAt(plan,progress){
  const {points,grips,walls,air,normals}=plan;
  for(let i=1;i<points.length;i++){
    const length=d3(points[i-1],points[i]);if(progress>length){progress-=length;continue;}
    const t=clamp(progress/Math.max(.001,length),0,1),position=mix(points[i-1],points[i],t),
      normal=normals?normals[i-1].map((n,j)=>lerp(n,normals[i][j],t)):terrainNormal(position.x,position.z),l=Math.hypot(...normal)||1;
    return {position,along:(i-1+t)/(points.length-1)*(plan.ropeLength??plan.length),grip:grips?mix(grips[i-1],grips[i],t):position,wall:walls?lerp(walls[i-1],walls[i],t):0,air:air?lerp(air[i-1],air[i],t):0,normal:normal.map(n=>n/l)};
  }
  const position={...points.at(-1)};return {position,along:plan.ropeLength??plan.length,grip:grips?.at(-1)??position,wall:walls?.at(-1)??0,air:air?.at(-1)??0,normal:normals?.at(-1)??[0,1,0]};
}

// Rotate only the unsupported tail about its last contact. The same
// analytic motion supplies the actor grip and the visible rope; no
// physics bodies or separate presentation simulation are necessary.
export function swingRopePoint(plan,p,along,swing){
  if(!plan.pivot||!swing||along<=plan.pivotS)return {...p};
  const {pivot}=plan,{x,z,angle}=swing,dx=p.x-pivot.x,dz=p.z-pivot.z,dy=p.y-pivot.y,
    dot=dx*x+dz*z,c=Math.cos(angle),s=Math.sin(angle),h=dot*c-dy*s;
  return {x:p.x+x*(h-dot),y:pivot.y+dy*c+dot*s,z:p.z+z*(h-dot)};
}
export const suspendedRope=plan=>plan?.type==="balance"||plan?.type==="zipline"||plan?.type==="hanging";

export function ropeGripPoint(plan,progress){return ropeContactAt(plan,progress).grip;}
// The falling hands sweep through a short segment of the actual cable.
// A near miss, standing underneath, a solid separating them, or an
// occupied rope may never magnetize the player to a distant path.
export function ropeAirCatch(plan,from,to,hulls){
  if(plan?.type!=="zipline"&&plan?.type!=="hanging"||to.y>=from.y)return null;
  let along=0,best=null,cost=Infinity;
  const lower=to.y+.79,upper=from.y+.79;
  for(let i=1;i<plan.points.length;i++){
    const a=plan.points[i-1],b=plan.points[i],len=d3(a,b),ga=plan.grips[i-1],gb=plan.grips[i];
    for(const f of [0,.5,1]){
      const grip=mix(ga,gb,f),progress=along+len*f,air=lerp(plan.air?.[i-1]??0,plan.air?.[i]??0,f);
      if(air<.45||grip.y<lower-.21||grip.y>upper+.21)continue;
      const t=clamp((upper-grip.y)/Math.max(.001,upper-lower),0,1),actor=mix(from,to,t),
        gap=dist(actor,grip);
      if(gap>.43||grip.y-groundSurface(hulls,grip.x,grip.z).y<1.10)continue;
      if(sweepContact(hulls,actor,grip,.07,h=>h.minY<grip.y+.08&&h.maxY>grip.y-.08))continue;
      const score=gap+Math.abs(grip.y-(actor.y+.79))*.7;
      if(score<cost){cost=score;best={progress,grip};}
    }along+=len;
  }
  return best;
}
// Find a locally reachable grip anywhere on the deployed rope, rather
// than only at two authored markers. Samples share the actual cable path.
export function ropeGrip(plan,actor,colliders,wanted=null,reach=.95){
  if(!plan)return null;
  let distanceAlong=0,best=null,score=Infinity;
  for(let i=1;i<plan.points.length;i++){
    const a=plan.points[i-1],b=plan.points[i],length=d3(a,b);
    for(const f of [0,.5,1]){
      const p=mix(a,b,f),progress=distanceAlong+f*length;
      const gap=dist(p,actor),height=Math.abs(p.y-actor.y);
      if(gap>reach||height>(reach>1?.68:.58)||sweepContact(colliders,actor,p,bodyRadius-.052))continue;
      if(reach>1&&(Math.abs(groundSurface(colliders,p.x,p.z).y-p.y)>.18||!clearOfSteepTerrain(p.x,p.z,.10)))continue;
      const value=wanted==null?gap+height:Math.abs(progress-wanted)+gap*.08;
      if(value<score){score=value;best={progress,stand:p};}
    }distanceAlong+=length;
  }
  return best;
}


// Local rope grip deformation. Preserve both endpoints; lift the strand
// through each actual hand and pay the bend out gradually on either side.
// The immutable laid curve still owns collision and traversal; this is a
// bounded presentation contact solve, not a second gameplay rope.
export function liftRopePath(points,length,pins,count=72,brace=null,hulls=null){
  const out=Array.from({length:count+1},(_,i)=>pointOnRope(points,length*i/count));
  out[0]={...points[0]};out[count]={...points.at(-1)};
  if(!pins?.length||length<.06)return out;
  const resolved=pins.map((pin)=>{
    let along=0,best=Infinity,s=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,l=d3(a,b),t=clamp(((pin.x-a.x)*dx+(pin.y-a.y)*dy+(pin.z-a.z)*dz)/Math.max(.000001,l*l),0,1),q=mix(a,b,t),d=d3(pin,q);
      if(d<best){best=d;s=along+l*t;}along+=l;
    }
    s=clamp(s,length/count,length*(count-1)/count);
    const index=clamp(Math.round(s/length*count),1,count-1),base=pointOnRope(points,s);
    return {pin,s,index,delta:{x:pin.x-base.x,y:pin.y-base.y,z:pin.z-base.z},span:clamp(.72+best*.85,.85,1.6)};
  }).sort((a,b)=>a.s-b.s);
  if(brace&&resolved.length===2){
    // The higher grip always leads toward the upper anchor, even if a
    // taut lower span passes closer to the other hand in world space.
    const ascending=points.at(-1).y>points[0].y;
    const ordered=[...resolved].sort((a,b)=>(a.pin.y-b.pin.y)*(ascending?1:-1));
    const start=Math.min(...resolved.map(p=>p.s)),end=Math.max(...resolved.map(p=>p.s));
    for(let i=0;i<2;i++){const r=ordered[i];r.s=i?end:start;r.index=clamp(Math.round(r.s/length*count),1,count-1);resolved[i]=r;}
  }
  // Two hands touching adjacent parts of the strand still get separate
  // vertices; do not let coarse resampling collapse them into one grip.
  for(let i=1;i<resolved.length;i++)if(resolved[i].index<=resolved[i-1].index){
    resolved[i].index=Math.min(count-1,resolved[i-1].index+1);
    if(resolved[i].index===resolved[i-1].index)resolved[i-1].index=Math.max(1,resolved[i].index-1);
  }
  // Tension straightens the short lifted region between grounded contact,
  // hand(s), and the next grounded contact. This is deliberately a pulled
  // strand rather than a rubbery S curve floating around the pelvis.
  const first=resolved[0],last=resolved.at(-1),left=Math.max(0,first.index-Math.ceil(first.span/length*count)),
    right=Math.min(count,last.index+Math.ceil(last.span/length*count)),
    contacts=[{index:left,pin:out[left]},...resolved,{index:right,pin:out[right]}];
  if(brace&&resolved.length===2){
    // Feed the lower strand down the wall-facing side of the hips before
    // letting it turn toward the lower anchor. A distant tied end must
    // never pull a straight chord through the character.
    const ascending=points.at(-1).y>points[0].y,lower=ascending?first:last,
      index=ascending?Math.max(left+1,lower.index-Math.ceil(.45/length*count)):Math.min(right-1,lower.index+Math.ceil(.45/length*count));
    if(ascending?index<lower.index:index>lower.index){
      const pin={x:brace.position.x+brace.forward.x*.36,y:brace.position.y+.04,z:brace.position.z+brace.forward.z*.36};
      pin.y=Math.max(pin.y,groundSurface(hulls,pin.x,pin.z).y+ropeRadius);
      contacts.splice(ascending?1:contacts.length-1,0,{index,pin});
    }
  }
  for(let k=1;k<contacts.length;k++){
    const a=contacts[k-1],b=contacts[k],n=b.index-a.index;
    for(let i=a.index+1;i<b.index;i++){
      const t=(i-a.index)/Math.max(1,n),p=mix(a.pin,b.pin,t);
      p.y=Math.max(p.y-.025*Math.sin(Math.PI*t),groundSurface(hulls,p.x,p.z).y+ropeRadius*.42);
      out[i]=p;
    }
  }
  for(const r of contacts)out[r.index]={x:r.pin.x,y:r.pin.y,z:r.pin.z};
  if(brace){
    // Treat the torso as a small clearance envelope in the wall frame.
    // A tied lower anchor can lie BEHIND the climber. Redirect that
    // section down the front instead of drawing it through the tunic.
    const {position:p,forward:f}=brace,locked=new Set(resolved.map(r=>r.index));
    for(let i=1;i<count;i++){
      if(locked.has(i))continue;
      const q=out[i],dx=q.x-p.x,dz=q.z-p.z,h=q.y-p.y,
        side=Math.abs(dx*f.z-dz*f.x),front=dx*f.x+dz*f.z;
      if(h<-.02||h>1.5||side>.50||front<-.85)continue;
      const fade=smooth((h+.02)/.18)*smooth((1.5-h)/.22)*smooth((.50-side)/.16),
        boundary=.35-.31*smooth((h-.40)/.55),push=Math.max(0,boundary-front)*fade;
      if(push<.001)continue;
      q.x+=f.x*push;q.z+=f.z*push;
      q.y=Math.max(q.y,groundSurface(hulls,q.x,q.z).y+ropeRadius*.55);
    }
  }
  return out;
}
