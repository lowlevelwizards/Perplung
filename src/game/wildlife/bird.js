// Small local flight networks. Contacts and curves are seeded from the
// actual terrain / authored wood and stone; no renderer or live navmesh.
import {terrainHeight,terrainSlope,waterAt,playableExtent,dirtMaskForLayout,surfaceAt} from "../../environment/terrain.js";
import {treePlacementFacts,placedWood} from "../../environment/wood-geometry.js";
import {vegetationForLayout} from "../../environment/vegetation-query.js";
import {bushRadius} from "../../environment/ecology.js";
import {randomStream} from "../../environment/generation.js";
import {around,nearbyHulls,sweptBounds,indexHulls,createSpatialIndex,chunkAt} from "../spatial.js";
import {hullContains,climbContact} from "../collision.js";
import {clamp,lerp,smooth,angleDelta} from "../../math.js";
import {tickRate} from "../day-clock.js";
import {spawn as startingCamp} from "../layout.js";
import {point,distance,rngFor,solidAt,begin,senseVisitors,curiosityStep,quietLinkClear,stepsTo,closestPlayer,wildlifeDecisionContext} from "./common.js";

import {connectPopulation,spreadScore,habitatBank,appendHabitat,finalizeHabitats,habitatOf,localContact,requestRelocation,relocationLink,reverseLink} from "./habitats.js";

import {assignRoosts,roostTime,secondsUntilDawn,roostLink} from "./roosts.js";
import {featherOpportunity,shedFeather} from "./feathers.js";
import {trustLevel,findWildlifeOffers,foodApproachSafe,feedingOfferValid,consumeWildlifeOffer,installFeedingContact,clearFeedingContact,foodRoute,trustedRules,familiarVisitor} from "./feeding.js";

export const birdVariants=["robin","blueTit","blackbird"];
export const birdSizes={robin:.4165,blueTit:.34,blackbird:.476};
export const birdRules=Object.freeze({count:6,awakeRange:18,stillAlarm:.48,walkAlarm:1.60,runAlarm:5.0,curiosityRange:5.6,curiosityStop:.85,hearingHeight:4.2,heightWeight:.42,decisionTicks:6});
const perchAwareness={...birdRules,stillAlarm:.35,walkAlarm:1.25,runAlarm:3.4};
// Recent fright already has a bounded cooldown. Use it to recognize a
// second approach rather than introducing another replicated chase state.
const pursuedGround={...birdRules,walkAlarm:2.2,runAlarm:6.2};
const pursuedPerch={...perchAwareness,walkAlarm:1.8,runAlarm:4.8};
const travel=kind=>kind==="flight"||kind==="flee"||kind==="startled"||kind==="hop"||kind==="relocate";
export const birdTravel=travel;
const socialRange=11,alarmRange=5.5;
// One shared activity policy. The species change priorities, not systems.
const activities={
  robin:{move:.42,ground:1.55,branch:.15,hop:2.1,curious:.86,groundIdle:[["peck",4],["curious",3],["call",2],["preen",1],["ruffle",1],["stretch",1],["rest",2]],perchIdle:[["curious",3],["call",3],["preen",2],["ruffle",1],["stretch",1],["rest",3]]},
  blueTit:{move:.44,ground:-1.25,branch:1.4,hop:.65,curious:.28,groundIdle:[["peck",3],["call",2],["curious",1],["ruffle",1],["rest",2]],perchIdle:[["hang",4],["call",3],["preen",2],["curious",1],["ruffle",2],["stretch",2],["rest",2]]},
  blackbird:{move:.31,ground:2.1,branch:-.15,hop:1.25,curious:.42,groundIdle:[["rummage",5],["peck",3],["curious",2],["call",1],["preen",1],["ruffle",1],["stretch",1],["rest",2]],perchIdle:[["call",2],["curious",2],["preen",2],["ruffle",1],["stretch",2],["rest",3]]}
};
function idleActivity(profile,here,random){
  const options=perch(here)?profile.perchIdle:profile.groundIdle;
  const eligible=k=>k!=="hang"||!!here.hang;
  let total=0;for(const [k,w] of options)if(eligible(k))total+=w;
  let roll=random()*total;
  for(const [k,w] of options)if(eligible(k)&&(roll-=w)<0)return k;
  return "rest";
}
const idleDuration=(kind,r)=>kind==="call"?1.10:kind==="reply"?1.40:kind==="hang"?1.85:kind==="ruffle"?1.7:kind==="stretch"?2.45:kind==="preen"?2.8:kind==="rummage"?3.7:kind==="peck"?3+r()*2:kind==="curious"?2.2+r()*1.8:4+r()*6;

const perch=p=>p.supportId!=="ground";
const dist3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function capsuleDistance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,q=dx*dx+dy*dy+dz*dz;
  const t=q?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy+(p.z-a.z)*dz)/q,0,1):0;
  return Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t,p.z-a.z-dz*t);
}
// The capsule's AABB is conservative; it removes almost all expensive
// closest-segment math without changing the authored flight clearance.
export function capsuleTouches(p,l,r){
  const reach=l.radius+r;
  if(p.x<l.minX-reach||p.x>l.maxX+reach||p.y<l.minY-reach||p.y>l.maxY+reach||p.z<l.minZ-reach||p.z>l.maxZ+reach)return false;
  return capsuleDistance(p,l.a,l.b)<reach;
}
const birdHabitats=new WeakMap();
export function birdHabitat(layout){
  const cached=birdHabitats.get(layout);if(cached)return cached;
  const hulls=indexHulls(layout.solidHulls),limbs=createSpatialIndex(4),litter=createSpatialIndex(2),perches=[];
  for(const row of layout.placements?.leafLitter??[])litter.set(row,row,around(row.x,row.z,.65));
  for(const [i,spec] of (layout.trees??[]).entries()){
    const facts=treePlacementFacts(spec)??placedWood(spec,terrainHeight(spec.x,spec.z)),supportId=layout.treeHulls[i]?.id;
    for(const l of facts.birdLimbs??[]){
      const row={...l,supportId,minX:Math.min(l.a.x,l.b.x),maxX:Math.max(l.a.x,l.b.x),minY:Math.min(l.a.y,l.b.y),maxY:Math.max(l.a.y,l.b.y),minZ:Math.min(l.a.z,l.b.z),maxZ:Math.max(l.a.z,l.b.z)};limbs.set(row,row,sweptBounds(l.a,l.b,l.radius+.26));
    }
    for(const p of facts.birdPerches??[]){
      const v=p.point,dx=p.b.x-p.a.x,dz=p.b.z-p.a.z,dy=p.b.y-p.a.y,above=v.y-terrainHeight(v.x,v.z);
      if(above<.58||above>3.6||Math.hypot(v.x-spec.x,v.z-spec.z)<spec.diameter*.52+.17)continue;
      const q={...point(v.x,v.y,v.z,false,supportId),branch:p.limb,branchRadius:p.radius,above,branchAxis:[dx,dy,dz],branchCenter:{x:lerp(p.a.x,p.b.x,.88),y:lerp(p.a.y,p.b.y,.88),z:lerp(p.a.z,p.b.z,.88)},perchYaw:Math.atan2(-dz,dx),perchRoll:Math.atan2(dy,Math.hypot(dx,dz)),windTree:facts.windTree};
      if(!solidAt(hulls,q,.16,.39))perches.push(q);
    }
  }
  for(const h of [...layout.rockHulls??[],...layout.woodHulls??[],...layout.ruinHulls??[]]){
    if(h.overhead||h.traversable===false)continue;
    const x=h.x??(h.minX+h.maxX)*.5,z=h.z??(h.minZ+h.maxZ)*.5,top=climbContact(h,x,z,.65);
    if(!top||top.y-terrainHeight(x,z)<.14||top.y-terrainHeight(x,z)>2.6)continue;
    if([[.055,0],[-.055,0],[0,.055],[0,-.055]].some(([dx,dz])=>{const p=climbContact(h,x+dx,z+dz,.55);return !p||Math.abs(p.y-top.y)>.10;}))continue;
    const q={...point(x,top.y,z,false,h.id),above:top.y-terrainHeight(x,z)};if(!solidAt(hulls,q,.16,.39))perches.push(q);
  }
  const result={hulls,limbs,perches,litter,bushes:layout.bushes??[],vegetation:vegetationForLayout(layout),mask:dirtMaskForLayout(layout)};birdHabitats.set(layout,result);return result;
}
function ground(h,x,z){
  if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-.4||waterAt(x,z)?.depth>.015||Math.hypot(...terrainSlope(x,z))>.53||(h.vegetation?.nearbyBushes({x,z})??h.bushes).some(b=>distance(b,{x,z})<bushRadius(b)*.82))return null;
  const p=point(x,surfaceAt(x,z,h.mask).y,z);
  if(solidAt(h.hulls,p,.18,.39))return null;
  p.above=0;
  let best=null,d=.62;
  for(const row of h.litter.query(around(x,z,.62))){const v=distance(row,p);if(v<d){best=row;d=v;}}
  if(best)p.litter={x:best.x,z:best.z,species:best.leafSpecies??"oak"};
  return p;
}
export function birdPath(a,b,edge,t){
  t=clamp(t,0,1);if(t===0)return {x:a.x,y:a.y,z:a.z};if(t===1)return {x:b.x,y:b.y,z:b.z};const d=distance(a,b)||1,dx=b.x-a.x,dz=b.z-a.z,w=Math.sin(Math.PI*t),u=edge.kind==="hop"?smooth(t):t;
  const x=lerp(a.x,b.x,u)-dz/d*(edge.bend??0)*w,z=lerp(a.z,b.z,u)+dx/d*(edge.bend??0)*w;
  const y=edge.kind==="hop"?terrainHeight(x,z)+4*edge.lift*t*(1-t):lerp(a.y,b.y,u)+edge.lift*w;
  return {x,y,z};
}
function birdPathCandidates(h,a,b,margin){
  const bounds=sweptBounds(a,b,margin);
  return {solids:nearbyHulls(h.hulls,bounds),limbs:h.limbs.query(bounds)};
}
// Different candidate arcs with the same horizontal envelope share the
// exact same broadphase. Height/footprint checks remain per sample.
export function birdPathClear(h,a,b,edge,candidates=null){
  const d=dist3(a,b),{solids,limbs}=candidates??birdPathCandidates(h,a,b,Math.abs(edge.bend??0)+.44);
  const samples=Math.max(10,Math.ceil(d/.15));
  for(let i=0;i<=samples;i++){
    const t=i/samples,p=birdPath(a,b,edge,t),end=t<.10?a:t>.90?b:null,
      center={x:p.x,y:p.y+.23,z:p.z},r=edge.kind==="hop"?.14:.14+.13*Math.sin(t*Math.PI);
    if(p.y<terrainHeight(p.x,p.z)-.025||edge.kind==="hop"&&(waterAt(p.x,p.z)?.depth??0)>.025)return false;
    if(solids.some(o=>o.id!==end?.supportId&&center.y+r>o.minY&&center.y-r<o.maxY&&hullContains(o,p.x,p.z,r)))return false;
    if(limbs.some(l=>!(l.supportId===end?.supportId&&l.limb===end?.branch)&&capsuleTouches(center,l,r*.82)))return false;
  }
  return true;
}
function link(h,a,b,limit=7.1){
  const d=distance(a,b),dy=Math.abs(a.y-b.y);
  if(d<.20&&dy<.24||dist3(a,b)>limit)return null;
  let straight=null,bent=null;
  const clear=e=>birdPathClear(h,a,b,e,e.bend?(bent??=birdPathCandidates(h,a,b,Math.abs(e.bend)+.44)):(straight??=birdPathCandidates(h,a,b,.44)));
  if(!perch(a)&&!perch(b)&&d<1.02&&dy<.24){
    const e={kind:"hop",lift:.075+d*.085,bend:0};if(clear(e))return e;
  }
  if(dist3(a,b)<.72)return null;
  for(const lift of (limit>7.1?[.30,.61,1.02,1.48,2.1,2.7]:[.30,.61,1.02,1.48]))for(const bend of [0,.32,-.32]){
    const e={kind:"flight",lift,bend};if(clear(e))return e;
  }
  return null;
}
function connectContact(h,t,p,{limit=7.1,eligible=()=>true,require=edges=>edges.length>0}={}){
  const edges=[];
  for(let i=0;i<t.nodes.length;i++){
    if(!t.links[i].length||!eligible(i,t.nodes[i]))continue;
    const l=link(h,t.nodes[i],p,limit);if(l)edges.push({...l,to:i});
  }
  if(!require(edges))return -1;
  const id=t.nodes.length;t.nodes.push(p);t.links.push(edges.map(l=>reverseLink(l,l.to)));
  for(const l of edges)t.links[l.to].push({...l,to:id});
  return id;
}
function territory(h,home,opening=false){
  const nodes=[home],add=p=>{if(p&&nodes.every(q=>dist3(p,q)>.34)&&nodes.length<18)nodes.push(p);};
  const elevated=h.perches.filter(p=>distance(p,home)<5.6).sort((a,b)=>distance(a,home)-distance(b,home));
  for(const p of elevated.slice(0,6))add(p);
  if(opening){
    // Reserve several observable ground contacts on the clearing side of
    // the canopy. The old nearest-ring lattice rarely extended toward camp.
    const toward=Math.atan2(startingCamp.z-home.z,startingCamp.x-home.x);
    for(const r of [6.2,4.8,3.65,2.7,1.58])for(const offset of [0,-.42,.42]){
      if(nodes.length>=14)break;
      const a=toward+offset,x=home.x+Math.cos(a)*r,z=home.z+Math.sin(a)*r;
      if(distance(startingCamp,{x,z})>=2.2)add(ground(h,x,z));
    }
  }
  for(const r of [.82,1.58,2.7,3.65])for(let i=0;i<10;i++){
    if(nodes.length>=18)break;
    const a=i*Math.PI/5+(r===1.58?.2:0);add(ground(h,home.x+Math.cos(a)*r,home.z+Math.sin(a)*r));
  }
  const links=nodes.map(()=>[]);
  // A reverse chord is the same checked curve with its side bend negated.
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const l=link(h,nodes[i],nodes[j]);if(l){links[i].push({...l,to:j});links[j].push(reverseLink(l,i));}
  }
  const steps=stepsTo({nodes,links},p=>p===home),fromHome=new Set([0]);for(let i=0;i<nodes.length;i++)for(const j of [...fromHome])for(const l of links[j])fromHome.add(l.to);
  const valid=nodes.map((p,i)=>steps[i]>=0&&fromHome.has(i));
  for(let i=0;i<links.length;i++)links[i]=valid[i]?links[i].filter(l=>valid[l.to]):[];
  const groundNodes=nodes.map((p,i)=>!perch(p)&&valid[i]&&links[i].some(l=>l.kind==="flight"&&perch(nodes[l.to]))?i:-1).filter(i=>i>=0);
  const airNodes=nodes.map((p,i)=>perch(p)&&valid[i]?i:-1).filter(i=>i>=0);
  if(groundNodes.length<2||airNodes.length<2||!airNodes.some(i=>nodes[i].branch!=null))return null;
  // Append a small set of real, distant refuge perches after the local
  // graph is validated. Existing indexes and ordinary foraging stay intact.
  // Only validate candidates in three bounded directions; no live path search.
  const baseCount=nodes.length,refuges=h.perches.filter(p=>distance(p,home)>=5.8&&distance(p,home)<=10.2);
  for(let sector=0;sector<3;sector++){
    const heading=sector*Math.PI*2/3;
    const angle=p=>Math.abs(angleDelta(heading,Math.atan2(p.z-home.z,p.x-home.x)));
    const nearby=refuges.filter(p=>angle(p)<=Math.PI/3&&nodes.every(q=>dist3(p,q)>1.1))
      .sort((a,b)=>Math.abs(distance(a,home)-8.4)-Math.abs(distance(b,home)-8.4));
    for(const p of nearby.slice(0,4)){
      const id=connectContact(h,{nodes,links},{...p,escapeOnly:true},{limit:10.5,eligible:i=>i<baseCount&&valid[i]});
      if(id>=0)break;
    }
  }
  return {nodes,links,groundNodes,airNodes};
}
// The feet orbit a real cross-section of the branch. Sample the entire
// swing against adjacent limbs/trunks at generation time; no live collision
// queries or guessed hanging points.
export function hangPhase(t){return Math.PI*smooth(t/.27)*(1-smooth((t-.73)/.27));}
export function hangingContact(node,t,yaw){
  const g=node.hang;if(!g)return {x:node.x,y:node.y,z:node.z,pitch:0};
  const pitch=hangPhase(t),sign=Math.abs(angleDelta(node.perchYaw,yaw))>Math.PI/2?-1:1,c=Math.cos(pitch),s=Math.sin(pitch)*sign;
  return {x:g.cx+g.rx*c+g.sx*s,y:g.cy+g.ry*c+g.sy*s,z:g.cz+g.rz*c+g.sz*s,pitch};
}
function hangInfo(h,node){
  if(!node.branchAxis||!node.branchCenter||node.above<.80||Math.abs(node.perchRoll)>.34)return null;
  const [ax,ay,az]=node.branchAxis,mag=Math.hypot(ax,ay,az),center=node.branchCenter;
  if(!mag)return null;
  // The modeled ring is slightly angled on bent limbs. Project its
  // ridge onto the actual segment axis so the orbital radius stays fixed.
  const t=((node.x-center.x)*ax+(node.y-center.y)*ay+(node.z-center.z)*az)/(mag*mag);
  const c={x:center.x+ax*t,y:center.y+ay*t,z:center.z+az*t};
  const rx=node.x-c.x,ry=node.y-c.y,rz=node.z-c.z,r=Math.hypot(rx,ry,rz);
  if(r<.035||r>.19)return null;
  const g={cx:c.x,cy:c.y,cz:c.z,rx,ry,rz,sx:(ay*rz-az*ry)/mag,sy:(az*rx-ax*rz)/mag,sz:(ax*ry-ay*rx)/mag};
  const candidate={...node,hang:g},bounds=around(c.x,c.z,r+.43),solids=nearbyHulls(h.hulls,bounds),limbs=h.limbs.query(bounds);
  for(const yaw of [node.perchYaw,node.perchYaw+Math.PI])for(let i=0;i<=8;i++){
    const p=hangingContact(candidate,i/8*.27,yaw),dx=(p.x-c.x)/r,dy=(p.y-c.y)/r,dz=(p.z-c.z)/r;
    for(const offset of [.12,.25,.33]){
      const q={x:p.x+dx*offset,y:p.y+dy*offset,z:p.z+dz*offset};
      if(q.y<terrainHeight(q.x,q.z)+.11||solids.some(o=>o.id!==node.supportId&&q.y+.11>o.minY&&q.y-.11<o.maxY&&hullContains(o,q.x,q.z,.11))||
        limbs.some(l=>!(l.supportId===node.supportId&&l.limb===node.branch)&&capsuleTouches(q,l,.095)))return null;
    }
  }
  return g;
}
function addLitterContact(h,t,home){
  if(t.groundNodes.some(i=>t.nodes[i].litter))return;
  const candidates=h.litter.query(around(home.x,home.z,9)).filter(p=>distance(home,p)<9)
    .sort((a,b)=>distance(a,home)-distance(b,home));
  for(const row of candidates.slice(0,5)){
    const toward=Math.atan2(home.z-row.z,home.x-row.x),p=ground(h,row.x+Math.cos(toward)*.20,row.z+Math.sin(toward)*.20);
    if(!p?.litter||t.nodes.some(q=>dist3(p,q)<.34))continue;
    const id=connectContact(h,t,p,{eligible:(_i,q)=>!q.escapeOnly,require:edges=>edges.some(l=>perch(t.nodes[l.to]))});
    if(id>=0){t.groundNodes.push(id);break;}
  }
}
function addRobinHops(h,t,initial,opening,home){
  const origin=t.nodes[initial],target=opening?startingCamp:home,
    heading=Math.atan2(target.z-origin.z,target.x-origin.x);
  let from=initial;
  for(let n=0;n<2;n++)for(const a of [0,-.55,.55,-1.15,1.15]){
    const q=t.nodes[from],p=ground(h,q.x+Math.cos(heading+a)*.68,q.z+Math.sin(heading+a)*.68);
    if(!p||opening&&distance(p,startingCamp)<1.15||t.nodes.some(node=>dist3(p,node)<.34))continue;
    const id=connectContact(h,t,p,{eligible:(_i,node)=>!node.escapeOnly,
      require:edges=>edges.some(l=>l.to===from&&l.kind==="hop")&&edges.some(l=>perch(t.nodes[l.to]))});
    if(id>=0){t.groundNodes.push(id);from=id;break;}
  }
}
function viewClear(h,p){
  const eye={...startingCamp,y:terrainHeight(startingCamp.x,startingCamp.z)+.95},solids=nearbyHulls(h.hulls,sweptBounds(eye,p,.08));
  for(let i=1;i<20;i++){
    const t=i/20,x=lerp(eye.x,p.x,t),z=lerp(eye.z,p.z,t),y=lerp(eye.y,p.y+.16,t);
    if(y<terrainHeight(x,z)||solids.some(o=>y>o.minY&&y<o.maxY&&hullContains(o,x,z,.045)))return false;
  }
  return true;
}
export function generateBirds(layout){
  const h=birdHabitat(layout),random=randomStream((layout.seed^0x50b1c301)>>>0),chosen=[],birds={};
  // Six birds, but three deliberate encounters around the starting
  // woodland rather than four remote corners and one concealed robin.
  const candidates=h.perches.filter(p=>p.branch!=null&&Math.hypot(p.x,p.z)>4.3&&Math.max(Math.abs(p.x),Math.abs(p.z))<playableExtent-4)
    .map((p,i)=>({p,i,roll:random()}));let attempts=0;
  while(chosen.length<birdRules.count&&candidates.length&&attempts++<48){
    const opening=layout.version<41&&chosen.length<3,radial=c=>distance(c.p,startingCamp),above=c=>c.p.y-terrainHeight(c.p.x,c.p.z);
    const score=c=>layout.version>=41?spreadScore(c.p,chosen,c.roll,19)-.7*Math.max(0,above(c)-2):opening?
      -Math.abs(radial(c)-[5.2,7.5,11.4][chosen.length])-.9*Math.max(0,above(c)-1.75)+c.roll*.7:
      Math.min(22,Math.min(...chosen.map(q=>distance(q,c.p))))+c.roll*8;
    const core=candidates.filter(c=>radial(c)<20),pool=opening&&core.length?core:candidates;
    const c=pool.reduce((a,b)=>score(a)>score(b)?a:b);candidates.splice(candidates.indexOf(c),1);
    if(chosen.some(q=>distance(q,c.p)<(opening?4.9:7.2)))continue;
    const t=territory(h,c.p,opening);if(!t)continue;
    const variant=birdVariants[chosen.length%3],size=birdSizes[variant]*(.94+random()*.12),id="bird:"+chunkAt(c.p.x,c.p.z)+":"+c.i;
    let node;
    if(layout.version<41&&chosen.length===0){
      const visible=t.groundNodes.filter(i=>distance(startingCamp,t.nodes[i])>=2.2&&distance(startingCamp,t.nodes[i])<=4.0&&viewClear(h,t.nodes[i]));
      if(!visible.length&&attempts<16)continue;
      const eligible=visible.length?visible:t.groundNodes;
      node=eligible.reduce((a,b)=>Math.abs(distance(startingCamp,t.nodes[a])-2.8)<Math.abs(distance(startingCamp,t.nodes[b])-2.8)?a:b);
    }else if(variant==="blueTit"){
      // Where feasible, a low visible perch rather than a high canopy seat.
      node=t.airNodes.reduce((a,b)=>{
        const val=i=>Math.abs((t.nodes[i].y-terrainHeight(t.nodes[i].x,t.nodes[i].z))-1.2)+(layout.version<41?distance(t.nodes[i],startingCamp)*.06:distance(t.nodes[i],c.p)*.06);
        return val(a)<val(b)?a:b;
      });
    }else if(opening){
      node=t.groundNodes.reduce((a,b)=>distance(t.nodes[a],startingCamp)<distance(t.nodes[b],startingCamp)?a:b);
    }else node=t.groundNodes[Math.floor(random()*t.groundNodes.length)];
    // Only append contacts after choosing the original spawn; older saves
    // retain their local graph, node identities and pending travel actions.
    if(variant==="robin")addRobinHops(h,t,node,opening,c.p);
    if(variant==="blackbird")addLitterContact(h,t,c.p);
    if(variant==="blueTit")for(let i=0;i<t.nodes.length;i++){const p=t.nodes[i];if(p.branch!=null){const hang=hangInfo(h,p);if(hang)t.nodes[i]={...p,hang};}}
    chosen.push(c.p);
    const yaw=t.nodes[node].perchYaw??random()*Math.PI*2;
    birds[id]={id,species:"bird",variant,size,home:c.p,...t,node,serial:0,yaw,action:{kind:perch(t.nodes[node])?"rest":"peck",from:node,to:node,startTick:0,endTick:Math.round((7+random()*6)*60)},calmUntil:0,feeding:null,trust:{},satedUntil:0,shedUntil:0};
  }
  // Secondary habitat sites are real branches and ground contacts. Keep
  // original spawn and node indexes, and connect with validated flight.
  for(const f of Object.values(birds)){
    const alternatives=h.perches.filter(p=>p.branch!=null&&distance(p,f.home)>=8&&distance(p,f.home)<=15)
      .sort((a,b)=>Math.abs(distance(a,f.home)-11)-Math.abs(distance(b,f.home)-11));
    for(const p of alternatives.slice(0,8)){
      if(f.habitats?.length>=3)break;
      if(f.habitats?.some(h=>distance(f.nodes[h.homeNode],p)<6.5))continue;
      const nodes=[p],links=[[]],nearby=h.perches.filter(q=>distance(q,p)<2.6&&dist3(q,p)>.6);
      const add=q=>{if(q&&nodes.every(v=>dist3(q,v)>.36)&&nodes.length<8)connectContact(h,{nodes,links},q);};
      // connectContact normally requires an already linked node. Seed
      // the first two points explicitly, then use its common validation.
      const groundCandidates=[];
      for(const r of [.8,1.55,2.35])for(let i=0;i<8;i++){const a=i*Math.PI/4,q=ground(h,p.x+Math.cos(a)*r,p.z+Math.sin(a)*r);if(q)groundCandidates.push(q);}
      const first=groundCandidates.find(q=>link(h,p,q));
      if(!first)continue;const l=link(h,p,first);nodes.push(first);links[0].push({...l,to:1});links.push([reverseLink(l,0)]);
      for(const q of nearby.slice(0,2))add(q);
      for(const q of groundCandidates)add(q);
      if(nodes.filter(q=>!perch(q)).length<2)continue;
      const bank=habitatBank({id:f.id+":alternate",home:p,homeNode:0,nodes,links});
      const edge=(a,b)=>link(h,a,b,10.5);
      if(appendHabitat(f,bank,edge)&&f.variant==="blueTit")for(let i=0;i<f.nodes.length;i++){const q=f.nodes[i];if(q.habitat>0&&q.branch!=null&&!q.hang){const hang=hangInfo(h,q);if(hang)f.nodes[i]={...q,hang};}}
    }
    if(!f.habitats){
      // If nearby stands are separated by solid terrain, repurpose the
      // farthest already validated refuge rather than invent a flight.
      const refuge=f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>i!==0&&perch(p)&&f.links[i].length&&distance(p,f.home)>4)
        .sort((a,b)=>distance(b.p,f.home)-distance(a.p,f.home))[0];
      if(refuge){f.habitats=[{id:0,homeNode:0},{id:1,homeNode:refuge.i}];f.nodes[refuge.i]={...refuge.p,habitat:1,escapeOnly:false};}
    }
    finalizeHabitats(f);
  }
  assignRoosts(Object.values(birds),h);
  if(layout.version>=42){
    const rows=Object.values(birds);
    connectPopulation(rows,[],{edge:(a,b)=>link(h,a,b,18),pointAt:(x,z)=>ground(h,x,z),stride:3.5,range:34,bridgeLimit:36});
    // The branch belongs to the woodland, not to the original blue tit.
    // All capable visitors can use the same checked acrobatic contact.
    for(const graph of new Set(rows.map(f=>f.nodes)))for(let i=0;i<graph.length;i++){
      const p=graph[i];if(p.branch!=null&&!p.hang){const hang=hangInfo(h,p);if(hang)graph[i]={...p,hang};}
    }
  }
  return birds;
}
const failedFoodPlans=new WeakMap();
function foodContactPlan(state,f,others,h){
  if(!h||f.feeding||(f.satedUntil??0)>state.tick)return null;
  const here=f.nodes[f.node],base=habitatOf(here);
  let failures=failedFoodPlans.get(f);if(!failures){failures=new Map();failedFoodPlans.set(f,failures);}
  for(const {item,offer} of findWildlifeOffers(state,f,others,["berry"]).slice(0,3)){
    const food={x:item.x,y:item.surfaceY,z:item.z};
    if(!foodApproachSafe(state,offer.owner,food))continue;
    const key=item.id+":"+offer.tick+":"+f.node;if((failures.get(key)??0)>state.tick)continue;
    const heading=Math.atan2(here.z-food.z,here.x-food.x);
    for(const turn of [0,.65,-.65,1.3,-1.3,Math.PI]){
      const a=heading+turn,contact=ground(h,food.x+Math.cos(a)*.23,food.z+Math.sin(a)*.23);
      if(!contact||Math.abs(contact.y-food.y)>.13)continue;
      const candidates=f.nodes.map((p,i)=>({p,i,d:dist3(p,contact)}))
        .filter(({p,i,d})=>habitatOf(p)===base&&f.links[i].length&&d<=5.8)
        .sort((a,b)=>a.d-b.d);
      const selected=[...candidates.filter(c=>!perch(c.p)).slice(0,7),...candidates.filter(c=>perch(c.p)).slice(0,3)];
      const links=[];
      for(const {p,i} of selected){const l=link(h,contact,p);if(l&&link(h,p,contact))links.push({...l,to:i});}
      if(!links.length)continue;
      const index=f.nodes.length,plan={id:item.id,owner:offer.owner,offerTick:offer.tick,token:f.serial,food,until:state.tick+24*tickRate,
        index,contact:{...contact,habitat:base},links,consumed:false,withdraw:false};
      // Check reachability before committing the single temporary contact.
      const goals=new Set(links.map(l=>l.to)),steps=stepsTo(f,(_p,i)=>goals.has(i));
      if(steps[f.node]<0)continue;
      return plan;
    }
    if(failures.size>=12)failures.delete(failures.keys().next().value);failures.set(key,state.tick+12*tickRate);
  }
  return null;
}
function cancelBirdFood(f){
  if(!f.feeding)return;
  f.feeding={...f.feeding,withdraw:true};
  clearFeedingContact(f); // only if no current action/position references it
}
function leaveFood(f,birds,random,tick,players){
  const plan=f.feeding;
  if(f.node!==plan.index){
    begin(f,"rest",f.node,tick,2+random()*2);clearFeedingContact(f);return true;
  }
  if(!plan.withdraw)f.feeding={...plan,withdraw:true};
  const l=chooseLink(f,birds,random,(p,l)=>!p.temporaryFood&&quietLinkClear(f,l,players,birdRules),
    (p,l)=>(l.kind==="hop"?3:0)-distance(p,f.nodes[f.node])*.45);
  if(l){startTravel(f,l,tick);return true;}
  begin(f,"alert",f.node,tick,1.0);return true;
}
function advanceBirdFood(state,f,birds,players,random,complete){
  const plan=f.feeding,a=f.action,tick=state.tick;
  if(!plan)return false;
  if(plan.withdraw)return complete?leaveFood(f,birds,random,tick,players):true;
  if(!plan.consumed&&!feedingOfferValid(state,f)){
    cancelBirdFood(f);return f.feeding?complete?leaveFood(f,birds,random,tick,players):true:false;
  }
  if(a.kind==="foodEat"&&!plan.consumed&&tick>=a.startTick+(a.endTick-a.startTick)*.52){
    if(!consumeWildlifeOffer(state,f)){cancelBirdFood(f);return true;}
  }
  if(!complete)return true;
  const current=f.feeding;
  if(f.node===plan.index){
    if(a.kind==="foodInspect"){begin(f,"foodEat",f.node,tick,1.15,plan.food);return true;}
    if(a.kind==="foodEat"&&current.consumed){begin(f,"foodSatisfied",f.node,tick,1.6,state.players[plan.owner]?.motion.position??plan.food);return true;}
    if(a.kind==="foodSatisfied"||current.consumed)return leaveFood(f,birds,random,tick,players);
    begin(f,"foodInspect",f.node,tick,.85+random()*.5,plan.food);return true;
  }
  if(current.consumed)return leaveFood(f,birds,random,tick,players);
  const l=foodRoute(f,birds,players,birdRules);
  if(l){startTravel(f,l,tick);return true;}
  cancelBirdFood(f);return !!f.feeding;
}
function edgeFor(f,a){return f.links[a.from].find(l=>l.to===a.to)??{kind:"flight",lift:.35,bend:0};}
export function birdSample(f,tick,out={}){
  const a=f.action,from=f.nodes[a.from],to=f.nodes[a.to],t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1);
  let p=from,motion=0,pitch=0,roll=0,arc=0,windFrom=0,windTo=0,yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(t/.35);
  if(travel(a.kind)){
    const edge=edgeFor(f,a),flight=edge.kind!=="hop";
    motion=clamp((t-(flight?.10:.15))/(flight?.80:.70),0,1);
    const u=flight?smooth(motion):motion;
    p=birdPath(from,to,edge,u);arc=Math.max(0,p.y-lerp(from.y,to.y,u));
    if(flight){
      const a0=birdPath(from,to,edge,Math.max(0,u-.012)),a1=birdPath(from,to,edge,Math.min(1,u+.012)),dx=a1.x-a0.x,dz=a1.z-a0.z,dy=a1.y-a0.y,
        tangent=Math.atan2(-dx,-dz),turnIn=smooth(t/.21),turnOut=smooth((t-.75)/.25);
      yaw=(a.yawFrom??f.yaw)+angleDelta(a.yawFrom??f.yaw,tangent)*turnIn; yaw+=angleDelta(yaw,f.yaw)*turnOut;
      pitch=clamp(Math.atan2(dy,Math.hypot(dx,dz))*.42,-.36,.40)*Math.sin(Math.PI*motion)+.29*turnOut*(1-smooth((t-.90)/.10));
      roll=(edge.bend??0)*.70*Math.sin(Math.PI*motion);
    }
    windFrom=(1-smooth(motion/.20));windTo=smooth((motion-.80)/.20);
  }else {windFrom=1;if(a.kind==="hang"&&from.hang){p=hangingContact(from,t,yaw);pitch=p.pitch;}}
  const at=motion>=1?to:from,planted=!travel(a.kind)||motion===0||motion===1,nested=f.nest?.node===(motion>=1?a.to:a.from);
  return Object.assign(out,{x:p.x,y:p.y,z:p.z,yaw,pitch,roll:roll+(planted&&!nested?(at.perchRoll??0)*.65*(at.perchYaw!=null&&Math.abs(angleDelta(at.perchYaw,yaw))>Math.PI/2?-1:1):0),t,motion,arc,opacity:1,wet:false,kind:a.kind==="relocate"?(edgeFor(f,a).kind==="hop"?"hop":"flight"):a.kind,serial:f.serial,airborne:!planted,perched:planted&&perch(at),windFrom,windTo});
}
function startTravel(f,l,tick,reason="flight"){
  const a=f.nodes[f.node],b=f.nodes[l.to],d=dist3(a,b),kind=reason==="relocate"?"relocate":l.kind==="hop"?"hop":reason;
  begin(f,kind,l.to,tick,l.kind==="hop"?.43+d*.22:(reason==="flee"||reason==="startled"?.68+d*.25:.88+d*.29));
  if(b.perchYaw!=null){
    const yaw=b.perchYaw;f.yaw=Math.abs(angleDelta(f.yaw,yaw))<Math.PI/2?yaw:yaw+Math.PI;
  }
}
function chooseLink(f,birds,random,predicate,score=()=>0){
  let best=null,value=-Infinity;
  for(const l of f.links[f.node]){
    const p=f.nodes[l.to];
    if(p.temporaryFood||!predicate(p,l)||birds.some(o=>o!==f&&dist3(p,o.nodes[o.action.to])<.38))continue;
    const v=score(p,l)+random()*.65;if(v>value){best=l;value=v;}
  }
  return best;
}
// Snapshot calls once per tick, before any bird decides. Replies and
// socially startled flights never emit another signal: one alarm wave,
// not an order-dependent cascade that keeps the forest panicking.
function birdSignals(birds,tick){
  const alarms=[],calls=[];
  for(const f of birds){
    const a=f.action,age=tick-a.startTick;
    if(a.kind==="flee"&&age>=6&&age<=72)alarms.push({id:f.id,point:f.nodes[a.from]});
    if(a.kind==="call"&&age>=18&&age<=78)calls.push({id:f.id,point:f.nodes[a.from]});
  }
  return {alarms,calls};
}
function nearbySignal(signals,f,here,range){
  let best=null,d=range;
  for(const signal of signals){if(signal.id===f.id)continue;const v=dist3(here,signal.point);if(v<d){best=signal.point;d=v;}}
  return best;
}
function fleeRoute(f,birds,random,here,threat,pursued){
  return chooseLink(f,birds,random,(p,l)=>l.kind==="flight"&&dist3(p,threat)>dist3(here,threat)+.12,
    p=>pursued?Math.min(12,dist3(p,threat))*1.5+dist3(here,p)*.46+(perch(p)?3.2:0):
      Math.min(7,dist3(p,threat))*1.35+(perch(p)?3.2:0)-Math.abs(dist3(here,p)-5.4)*.52-Math.max(0,(p.above??0)-1.8)*.5);
}
export function advanceBirds(state,layout=null,context=wildlifeDecisionContext(state)){
  const birds=context.animals("bird"),players=context.players,tick=state.tick;
  if(!players.length||!birds.length)return;
  const hour=context.hour,night=hour<5.8||hour>=20.5,active=hour<10||hour>16,{alarms,calls}=birdSignals(birds,tick);
  let habitat=null;const offers=!!layout&&Object.keys(state.wildlifeOffers??{}).length>0;
  for(const f of birds){
    const a=f.action,moving=travel(a.kind),complete=tick>=a.endTick,roosting=roostTime(f,hour),waking=a.kind==="roost"&&!roosting;
    if(layout&&!roosting&&!night&&featherOpportunity(f,tick,birdRules.decisionTicks)){
      const p=birdSample(f,tick);
      if(players.some(actor=>distance(p,actor.motion.position)<birdRules.awakeRange))
        shedFeather(state,f,{x:p.x,y:p.y+f.size*.56,z:p.z},habitat??=birdHabitat(layout));
    }
    // Finish a short branch acrobatic action upright before releasing feet;
    // all committed flight and hop curves retain their exact endpoints.
    if((moving||a.kind==="hang")&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],near=players.some(p=>distance(here,p.motion.position)<birdRules.awakeRange);
    if(!near&&!complete&&!waking)continue;
    const safeAbove=perch(here)&&(here.above??0)>.80,pursued=f.calmUntil>tick,
      awareness=safeAbove?(pursued?pursuedPerch:perchAwareness):(pursued?pursuedGround:birdRules),
      sense=near?senseVisitors(f,players,awareness,f.trust?trustedRules:null,context):{},threat=sense.threat,
      alarm=!pursued?nearbySignal(alarms,f,here,alarmRange):null,
      song=!roosting&&!night&&!pursued&&a.kind!=="call"&&a.kind!=="reply"&&tick-a.startTick>=54?nearbySignal(calls,f,here,socialRange):null;
    const foodProbe=offers&&!roosting&&!pursued&&!night&&near&&(complete||tick%60===0&&tick-a.startTick>=24);
    if(!complete&&!waking&&!threat&&!alarm&&!song&&!f.feeding&&!foodProbe)continue;
    const random=rngFor(state.seed,f),profile=activities[f.variant]??activities.robin;
    if(!roosting&&f.roamTarget!=null&&!threat&&!f.feeding){
      const l=relocationLink(f,birds,players,birdRules);
      if(l){startTravel(f,l,tick,"relocate");continue;}
    }
    if(threat){
      cancelBirdFood(f);f.roamTarget=null;f.calmUntil=tick+tickRate*7;
      const route=fleeRoute(f,birds,random,here,threat,pursued);
      if(route){startTravel(f,route,tick,"flee");continue;}
      const away=chooseLink(f,birds,random,p=>dist3(p,threat)>dist3(here,threat)+.09,p=>dist3(p,threat));
      if(away){startTravel(f,away,tick,"flee");continue;}
      if(a.kind!=="alert"||complete)begin(f,"alert",f.node,tick,.8,perch(here)?null:threat);
      continue;
    }
    if(alarm){
      cancelBirdFood(f);f.calmUntil=tick+tickRate*6;
      // A ground bird may take cover; a safely elevated bird looks and
      // listens. This response is deliberately not a new alarm broadcast.
      const route=!safeAbove&&dist3(here,alarm)<4.5?fleeRoute(f,birds,random,here,alarm,false):null;
      if(route){startTravel(f,route,tick,"startled");continue;}
      begin(f,"alarm",f.node,tick,1.7,perch(here)?null:alarm);continue;
    }
    // Food is a single committed job, not another competing movement
    // owner. Danger above has priority; normal roaming/song below waits.
    if(f.feeding&&advanceBirdFood(state,f,birds,players,random,complete))continue;
    if(foodProbe&&!f.feeding){
      const plan=foodContactPlan(state,f,birds,habitat??=birdHabitat(layout));
      if(plan){
        f.roamTarget=null;f.feeding=plan;installFeedingContact(f,plan);
        if(advanceBirdFood(state,f,birds,players,random,true))continue;
      }
    }
    // Dusk uses the same checked graph as daylight travel. A sleeping
    // bird is still the same body at a physical contact, not a hidden NPC.
    if(roosting){
      f.roamTarget=null;
      if(pursued){begin(f,"rest",f.node,tick,3.5);continue;}
      if(f.node===f.roostNode){begin(f,"roost",f.node,tick,secondsUntilDawn(f,hour));continue;}
      const route=roostLink(f,birds,players,birdRules);
      if(route){startTravel(f,route,tick);continue;}
      // An occupied or unsafe approach may temporarily block the nest.
      // Wait on a safe branch; do not teleport or repeatedly attempt it.
      if(!perch(here)){const l=chooseLink(f,birds,random,(p,l)=>perch(p)&&quietLinkClear(f,l,players,birdRules));if(l){startTravel(f,l,tick);continue;}}
      begin(f,"rest",f.node,tick,8+random()*5);continue;
    }
    if(waking){begin(f,"wake",f.node,tick,2.1);continue;}
    if(a.kind==="wake"&&complete){
      const l=chooseLink(f,birds,random,(p,l)=>quietLinkClear(f,l,players,birdRules)&&!p.escapeOnly,
        (p,l)=>localContact(f,p)*1.6+(perch(p)===(f.variant==="blueTit")?2.2:0)-dist3(here,p)*.20);
      if(l){startTravel(f,l,tick);continue;}
    }
    if(moving){
      if(a.kind==="flee"&&habitatOf(f.nodes[a.from])===habitatOf(here)&&random()<.72&&requestRelocation(f,birds,random,closestPlayer(f,players)??f.nodes[a.from],context)){
        const l=relocationLink(f,birds,players,birdRules);if(l){startTravel(f,l,tick,"relocate");continue;}
      }
      begin(f,"rest",f.node,tick,a.kind==="relocate"?8+random()*9:!near?15+random()*22:night?4:2.6+random()*3.5);continue;
    }
    if(song&&!sense.watch&&random()<.78){begin(f,"reply",f.node,tick,idleDuration("reply",random),perch(here)?null:song);continue;}
    if(!complete)continue;
    if(pursued){begin(f,"rest",f.node,tick,3.5);continue;}
    if(!night&&!sense.watch&&!sense.curious&&random()<(!near?.48:.07)&&requestRelocation(f,birds,random,null,context)){
      const l=relocationLink(f,birds,players,birdRules);if(l){startTravel(f,l,tick,"relocate");continue;}
    }
    if(!near){begin(f,"rest",f.node,tick,14+random()*28);continue;}
    if(sense.watch&&random()<.55){begin(f,"alert",f.node,tick,2+random()*2,perch(here)?null:sense.watch);continue;}
    const visitor=sense.curious??(f.trust?familiarVisitor(f,players):null),actor=visitor?players.find(p=>p.motion.position===visitor):null;
    if(visitor&&random()<Math.max(profile.curious,actor&&trustLevel(f,actor.id)>=2?.90:0)){
      const rules=actor?trustedRules(f,actor.id,birdRules,actor):birdRules;
      const l=curiosityStep(f,birds,visitor,rules,(p,l)=>localContact(f,p)&&!perch(p)&&l.kind==="hop"&&quietLinkClear(f,l,players,birdRules));
      if(l){startTravel(f,l,tick);continue;}
      if(a.kind!=="curious"){begin(f,"curious",f.node,tick,2.0,perch(here)?null:visitor);continue;}
    }
    if(random()<profile.move*(active?1:.66)){
      const l=chooseLink(f,birds,random,(p,l)=>localContact(f,p)&&!p.escapeOnly&&quietLinkClear(f,l,players,birdRules),
        (p,l)=>(perch(here)===perch(p)?.45:0)+(perch(p)?-profile.ground:profile.ground)+(p.branch!=null?profile.branch:0)+(l.kind==="hop"?profile.hop:0)
          +(f.variant==="blackbird"&&p.litter?2.6:0)-dist3(here,p)*.42-Math.max(0,(p.above??0)-1.6)*.8);
      if(l){startTravel(f,l,tick);continue;}
    }
    const kind=idleActivity(profile,here,random),face=kind==="rummage"&&here.litter?here.litter:null;
    begin(f,kind,f.node,tick,idleDuration(kind,random),face);
  }
}
