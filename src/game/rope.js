// One persistent coil owns its attachments. Routes are bounded sampled
// curves over the real terrain, not a collection of simulated rigid bodies.
import { surfaceAt,terrainSlope,terrainNormal,clearOfSteepTerrain,playableExtent,waterAt } from "../environment/terrain.js";
import { regionalCrossings } from "../environment/terrain-relief.js";
import { rockColliders,hullContains,bodyRadius,sweepContact,climbContact,clearUnder } from "./collision.js";
import { nearbyHulls,hullById,around } from "./spatial.js";
import { resolveItemSurface,groundSupport } from "./item-surfaces.js";
import { clamp,lerp,smooth } from "../math.js";

export const ropeLength=12,ropeReach=1.02,ropeHoldMs=850;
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
export function ropeCurve(a,end,hulls,second=null){
  if(!finite(a?.point)||!finite(end)||!Number.isFinite(end.y))return null;
  end={x:end.x,y:end.y,z:end.z}; // Babylon vectors may expose coordinates via accessors.
  const start=a.point,horizontal=dist(start,end);
  if(horizontal>ropeLength+.6||d3(start,end)>ropeLength+1.5)return null;
  function segment(from,to){
    const distance=dist(from,to),count=Math.max(2,Math.min(30,Math.ceil(distance/.36))),points=[{...from}],sag=Math.min(.48,distance*.038);
    for(let i=1;i<count;i++){
      const t=i/count,p=mix(from,to,t);p.y-=sag*Math.sin(Math.PI*t);
      p.y=Math.max(p.y,surfaceAt(p.x,p.z).y+.065,waterAt(p.x,p.z)?.y??-Infinity);
      for(const h of nearbyHulls(hulls,around(p.x,p.z,.035))){
        if(h.id===a.id||h.id===second?.id||!hullContains(h,p.x,p.z,.025)||p.y>=h.maxY+.035||p.y<h.minY-.05)continue;
        const crown=h.traversable!==false&&h.maxY-p.y<=1.25?climbContact(h,p.x,p.z,.15):null;
        if(!crown)return {blocked:h};p.y=Math.max(p.y,crown.y+.06);
      }
      points.push(p);
    }
    points.push({...to});return {points};
  }
  let result=segment(start,end),points=result.points;
  if(!points&&result.blocked&&horizontal>.1){
    const h=result.blocked,dx=(end.x-start.x)/horizontal,dz=(end.z-start.z)/horizontal,r=h.radius+.10;
    // Two candidate bends around a real blocking trunk/wall. Keep the
    // shorter clear route, never simulate a chain or search indefinitely.
    for(const sign of [1,-1]){
      const p1=ground({x:h.x-dx*r-dz*r*sign,z:h.z-dz*r+dx*r*sign}),p2=ground({x:h.x+dx*r-dz*r*sign,z:h.z+dz*r+dx*r*sign});
      p1.y+=.07;p2.y+=.07;
      const s1=segment(start,p1),s2=segment(p1,p2),s3=segment(p2,end);
      if(s1.points&&s2.points&&s3.points){points=[...s1.points,...s2.points.slice(1),...s3.points.slice(1)];break;}
    }
  }
  if(!points||points.some(p=>!finite(p)||!Number.isFinite(p.y)))return null;
  let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,length};
}
// Short constrained relaxation over the shared collision route. This
// adds physically plausible slack between contacts without rigid bodies,
// an unbounded rope solver, or per-node colliders. Anchor/end fixed.
export function relaxRope(curve,hulls,anchor,second=null){
  if(!curve||curve.points.length<3)return curve;
  const points=curve.points.map(p=>({...p})),rest=points.slice(1).map((p,i)=>d3(points[i],p)*1.012);
  const project=p=>{
    const floor=Math.max(surfaceAt(p.x,p.z).y+.04,(waterAt(p.x,p.z)?.y??-Infinity)+.025);
    p.y=Math.max(floor,p.y);
    for(const h of nearbyHulls(hulls,around(p.x,p.z,.025))){
      if(h.id===anchor.id||h.id===second?.id||p.y<h.minY||p.y>=h.maxY+.026||!hullContains(h,p.x,p.z,.025))continue;
      const top=climbContact(h,p.x,p.z,.12);
      if(top&&top.y-p.y<.16){p.y=Math.max(p.y,top.y+.028);continue;}
      let nearest=null,depth=Infinity;for(const e of h.edges){const d=e.offset+.026-p.x*e.nx-p.z*e.nz;if(d<depth){depth=d;nearest=e;}}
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
  return length<=ropeLength+.01?{points,length}:curve;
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
  let still=0,landed=false,supportId=groundSupport,elapsed=0,prevCurve=ropeCurve(rope.a,p,hulls);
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
      const route=ropeCurve(rope.a,p,hulls);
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
  let end=p,q=resolveItemSurface(hulls,{x:p.x,z:p.z,supportId}, "rope",true),curve=ropeCurve(rope.a,end,hulls);
  if(q&&Math.abs(p.y-q.surfaceY)<.20){
    const groundEnd={x:q.x,y:q.surfaceY+radius,z:q.z},groundCurve=ropeCurve(rope.a,groundEnd,hulls);
    if(groundCurve&&groundCurve.length<=ropeLength){end=groundEnd;curve=groundCurve;}
    else q=null;
  }else q=null;
  if(!curve||curve.length>ropeLength+.02){end=prevCurve?.points.at(-1)??hand;curve=ropeCurve(rope.a,end,hulls);q=null;}
  if(!curve)return null;
  frames.push({...end});
  return {point:q??{x:end.x,z:end.z,surfaceY:end.y,supportId:"rope-air"},end,grounded:!!q,curve,frames,duration:Math.max(.30,elapsed)};
}
export function ropeFlightPoint(frames,t){
  if(!frames?.length)return null;
  const i=clamp(t,0,1)*(frames.length-1),j=Math.floor(i);
  return mix(frames[j],frames[Math.min(j+1,frames.length-1)],i-j);
}
export function ropeLimitDrive(rope,position,input,hulls){
  if(!rope)return input;
  const strength=Math.hypot(input.x,input.z);if(strength<.01)return input;
  const end=ropeEndFor(position),d=d3(rope.a.point,end);
  if(d<ropeLength-5&&Math.abs(end.y-rope.a.point.y)<2)return input;
  const curve=ropeCurve(rope.a,end,hulls),ahead={x:position.x+input.x/strength*.35,z:position.z+input.z/strength*.35};
  const next=ropeCurve(rope.a,ropeEndFor(ground(ahead)),hulls);
  if(!curve||!next)return d3(rope.a.point,ropeEndFor(ground(ahead)))<d?input:{...input,x:0,z:0};
  if(next.length<=curve.length)return input;
  const factor=smooth((ropeLength-curve.length-.24)/.85);
  return factor>=.999?input:{...input,x:input.x*factor,z:input.z*factor};
}
// Use the exact supported trailheads for mounts; the rope itself can
// cross the air above a gorge or lie on a steep surface.
export function ropeTravelPlan(item,hulls){
  const r=item?.rope;if(!r||item.location.type==="inventory"||item.location.type==="transfer")return null;
  const dangling=!r.b&&!r.grounded,end=r.b?.point??r.end;if(!end)return null;
  const a=r.a.stand,b=r.b?.stand??(dangling?{x:end.x,y:Math.max(surfaceAt(end.x,end.z).y,end.y-.65),z:end.z}:ground(end));
  if(!finite(a)||!finite(b)||d3(a,b)<1.0||!dangling&&(!clearOfSteepTerrain(b.x,b.z,.10)||waterAt(b.x,b.z)))return null;
  const route=ropeCurve(r.a,end,hulls,r.b),curve=relaxRope(route,hulls,r.a,r.b);if(!curve||curve.length>ropeLength+.015)return null;
  const gap=curve.points.filter(p=>surfaceAt(p.x,p.z).y<Math.min(a.y,b.y)-.8&&p.y-surfaceAt(p.x,p.z).y>1.2).length;
  const type=dangling?"climb":gap>=3?"balance":Math.abs(a.y-b.y)>1.15?"climb":"handline";
  // Only a secured second end may support a balance crossing.
  if(type==="balance"&&!r.b)return null;
  const points=[a],n=Math.max(4,Math.min(32,Math.ceil(dist(a,b)/.32)));
  for(let i=1;i<n;i++){
    const t=i/n,p=mix(a,b,t),cable=pointOnRope(curve.points,curve.length*t),
      fit=smooth(t/.14)*smooth((1-t)/.14);
    p.x=lerp(p.x,cable.x,fit);p.z=lerp(p.z,cable.z,fit);
    const y=surfaceAt(p.x,p.z).y;
    p.y=type==="balance"?lerp(y,Math.max(y,cable.y),fit):type==="climb"?Math.max(y,lerp(p.y,cable.y-.62,fit)):y;
    if(nearbyHulls(hulls,around(p.x,p.z,bodyRadius)).some(h=>h.id!==r.a.id&&h.id!==r.b?.id&&!clearUnder(h,p.y)&&h.maxY>p.y+.05&&hullContains(h,p.x,p.z,bodyRadius-.025)))return null;
    points.push(p);
  }
  points.push(b);let length=0;for(let i=1;i<points.length;i++)length+=d3(points[i-1],points[i]);
  return {points,length,type,rope:curve.points,ropeLength:curve.length,a,b,dangling};
}


// Find a locally reachable grip anywhere on the deployed rope, rather
// than only at two authored markers. Samples share the actual cable path.
export function ropeGrip(plan,actor,colliders,wanted=null){
  if(!plan)return null;
  let distanceAlong=0,best=null,score=Infinity;
  for(let i=1;i<plan.points.length;i++){
    const a=plan.points[i-1],b=plan.points[i],length=d3(a,b);
    for(const f of [0,.5,1]){
      const p=mix(a,b,f),progress=distanceAlong+f*length;
      const gap=dist(p,actor),height=Math.abs(p.y-actor.y);
      if(gap>.88||height>.48||sweepContact(colliders,actor,p,bodyRadius-.052))continue;
      const value=wanted==null?gap+height:Math.abs(progress-wanted)+gap*.08;
      if(value<score){score=value;best={progress,stand:p};}
    }distanceAlong+=length;
  }
  return best;
}
