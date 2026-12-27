// One persistent coil owns its attachments. Routes are bounded sampled
// curves over the real terrain, not a collection of simulated rigid bodies.
import { surfaceAt,terrainSlope,terrainNormal,clearOfSteepTerrain,playableExtent,waterAt } from "../environment/terrain.js";
import { regionalCrossings } from "../environment/terrain-relief.js";
import { rockColliders,hullContains,bodyRadius,sweepContact,climbContact,clearUnder } from "./collision.js";
import { nearbyHulls,hullById,around } from "./spatial.js";
import { resolveItemSurface,groundSupport } from "./item-surfaces.js";
import { clamp,lerp,smooth } from "../math.js";

export const ropeLength=12,ropeRadius=.032,ropeReach=1.02,ropeHoldMs=850;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),d3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const mix=(a,b,t)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),z:lerp(a.z,b.z,t)});
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.max(Math.abs(p.x),Math.abs(p.z))<playableExtent;
const ground=p=>({...p,y:surfaceAt(p.x,p.z).y});
const eligible=h=>h?.id&&(h.id.startsWith("rope-anchor:")||h.id.startsWith("tree")&&h.radius>=.23&&h.radius<1.25||
  h.id.startsWith("rock")&&h.kind!=="stepping"&&h.maxY-h.minY>.55&&h.radius<1.40||h.kind==="ruin"&&h.radius<.90&&h.maxY-h.minY>.65);
export function addCrossingAnchors(layout){
  const {upper,lower}=regionalCrossings.escarpment,{north,south}=regionalCrossings.gorge;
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
  for(const [x,z] of [[-2.1,.65],[-1.0,-2.2],[-2.8,.8]]){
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
    radius=(radius||r)+.028;
    return {x:h.x+dx*radius,y,z:h.z+dz*radius};
  });
  cached={y,ring};sections.set(h,cached);return ring;
}
export function ropeAnchor(hulls,id,side){
  const h=hullById(hulls,id);
  if(!eligible(h)||!Number.isInteger(side)||side<0||side>7)return null;
  const {dx,dz,r}=rim(h,side*Math.PI/4);
  if(!Number.isFinite(r)||r<0||r>2)return null;
  const stand=ground({x:h.x+dx*(r+.40),z:h.z+dz*(r+.40)}),centerY=surfaceAt(h.x,h.z).y,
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
export function ropeItems(state){return Object.values(state.items).filter(i=>i.kind==="rope"&&i.rope);}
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
function detour(h,from,to,preferred=[]){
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
    cost=length;best=points.map((p,n)=>({x:p.x,z:p.z,y:Math.max(surfaceAt(p.x,p.z).y+ropeRadius,lerp(from.y,to.y,(n+1)/(points.length+1))-.13),id:h.id}));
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
      if(i!==count){p.y-=sag*Math.sin(Math.PI*t);p.y=Math.max(p.y,surfaceAt(p.x,p.z).y+ropeRadius,waterAt(p.x,p.z)?.y??-Infinity);}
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
    const bend=detour(result.blocked,knots[i-1],knots[i],guide)?.filter(q=>dist(q,knots[i-1])>.025&&dist(q,knots[i])>.025);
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
    const floor=Math.max(surfaceAt(p.x,p.z).y+ropeRadius+.008,(waterAt(p.x,p.z)?.y??-Infinity)+.025);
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
    const floor=surfaceAt(p.x,p.z).y,water=waterAt(p.x,p.z);
    let y=Math.max(floor,water?.y??-Infinity),normal=water&&water.y>=floor?[0,1,0]:terrainNormal(p.x,p.z);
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
  frames.push({...end});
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
    next=ropeCurve(rope.a,ropeEndFor(ground(ahead)),hulls,null,curve?.guide??last?.guide??rope.guide);
  if(!curve||!next)return d3(rope.a.point,ropeEndFor(ground(ahead)))<d?input:{...input,x:0,z:0};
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
      q=ground({x,z}),height=Math.abs(q.y-end.y);
    if(height>.85||waterAt(x,z)||!clearOfSteepTerrain(x,z,.12))continue;
    if(nearbyHulls(hulls,around(x,z,bodyRadius)).some(h=>!clearUnder(h,q.y)&&h.maxY>q.y+.06&&hullContains(h,x,z,bodyRadius-.01)))continue;
    const score=radius+height*.65;if(score<cost){best=q;cost=score;}
  }return best;
}
export function ropeTravelPlan(item,hulls){
  const r=item?.rope;if(!r||item.location.type==="inventory"||item.location.type==="transfer")return null;
  const end=r.b?.point??r.end;if(!end)return null;
  const a=r.a.stand,landing=r.b?.stand??(r.grounded?endStand(end,hulls):null),dangling=!landing,
    b=landing??{x:end.x,y:Math.max(surfaceAt(end.x,end.z).y,end.y-.65),z:end.z};
  if(!finite(a)||!finite(b)||d3(a,b)<.8)return null;
  const route=ropeCurve(r.a,end,hulls,r.b,r.guide),curve=relaxRope(route,hulls,r.a,r.b);
  if(!curve||curve.length>ropeLength+.22)return null;
  const gap=curve.points.filter(p=>surfaceAt(p.x,p.z).y<Math.min(a.y,b.y)-.8&&p.y-surfaceAt(p.x,p.z).y>1.2).length;
  const high=Math.max(...curve.points.map(p=>p.y)),low=Math.min(...curve.points.map(p=>p.y)),
    type=r.b&&gap>=3?"balance":dangling||Math.abs(a.y-b.y)>1.0||high-low>1.25?"climb":"handline";
  const points=[a],grips=[curve.points[0]],n=Math.max(8,Math.min(50,Math.ceil(curve.length/.22))),
    overallX=end.x-r.a.point.x,overallZ=end.z-r.a.point.z,overallLength=Math.hypot(overallX,overallZ)||1,
    side=((a.x-r.a.point.x)*-overallZ+(a.z-r.a.point.z)*overallX)>=0?1:-1;
  for(let i=1;i<n;i++){
    const t=i/n,p=mix(a,b,t),cable=pointOnRope(curve.points,curve.length*t),fit=smooth(t/.12)*smooth((1-t)/.12);
    p.x=lerp(p.x,cable.x,fit);p.z=lerp(p.z,cable.z,fit);
    if(type==="climb"){
      // Keep the little character outside the cliff, not embedded in the
      // heightfield. Lean back with room for head, hands and wall contacts.
      const [nx,ny,nz]=terrainNormal(cable.x,cable.z),steep=smooth((.88-ny)/.59),out=.22+.10*steep;
      p.x+=nx*out*steep*fit;p.z+=nz*out*steep*fit;
      // Keep the strand alongside the body rather than underneath its
      // center (which caused it to emerge through the torso on camera).
      const before=pointOnRope(curve.points,Math.max(0,curve.length*t-.18)),after=pointOnRope(curve.points,Math.min(curve.length,curve.length*t+.18)),
        dx=after.x-before.x,dz=after.z-before.z,d=Math.hypot(dx,dz),lateral=lerp(.255,.14,steep)*side*fit;
      p.x+=(d>.025?-dz/d:-overallZ/overallLength)*lateral;
      p.z+=(d>.025?dx/d:overallX/overallLength)*lateral;
    }
    const y=surfaceAt(p.x,p.z).y;
    p.y=type==="balance"?lerp(y,Math.max(y,cable.y),fit):type==="climb"?Math.max(y,lerp(y,cable.y-.68,fit)):y;
    // The rope may drape around a boulder; the actor must stay on the
    // outside of that same collision hull rather than invalidate a route.
    for(const h of nearbyHulls(hulls,around(p.x,p.z,bodyRadius))){
      if(h.id===r.a.id||h.id===r.b?.id||clearUnder(h,p.y)||h.maxY<=p.y+.05||!hullContains(h,p.x,p.z,bodyRadius-.025))continue;
      let face=null,depth=Infinity;
      for(const e of h.edges){const d=e.offset+bodyRadius+.015-p.x*e.nx-p.z*e.nz;if(d<depth){face=e;depth=d;}}
      if(!face||depth>.65)return null;
      p.x+=face.nx*depth;p.z+=face.nz*depth;p.y=Math.max(p.y,surfaceAt(p.x,p.z).y);
    }
    points.push(p);grips.push(cable);
  }
  points.push(b);grips.push(curve.points.at(-1));
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,grips,length,type,rope:curve.points,ropeLength:curve.length,a,b,dangling};
}
// Resolve an actual grip from the body path's distance, not from a
// global percentage (the cliff/rope lengths need not match).
export function ropeGripPoint(plan,progress){
  const {points,grips}=plan;if(!grips?.length)return pointOnRope(plan.rope,clamp(progress/plan.length,0,1)*plan.ropeLength);
  for(let i=1;i<points.length;i++){
    const length=d3(points[i-1],points[i]);
    if(progress<=length)return mix(grips[i-1],grips[i],clamp(progress/Math.max(.001,length),0,1));
    progress-=length;
  }
  return {...grips.at(-1)};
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
      if(reach>1&&(Math.abs(surfaceAt(p.x,p.z).y-p.y)>.18||!clearOfSteepTerrain(p.x,p.z,.10)))continue;
      const value=wanted==null?gap+height:Math.abs(progress-wanted)+gap*.08;
      if(value<score){score=value;best={progress,stand:p};}
    }distanceAlong+=length;
  }
  return best;
}
