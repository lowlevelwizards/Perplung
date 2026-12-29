// Small local flight networks. Contacts and curves are seeded from the
// actual terrain / authored wood and stone; no renderer or live navmesh.
import {terrainHeight,terrainSlope,waterAt,playableExtent,dirtMaskForLayout,surfaceAt} from "../../environment/terrain.js";
import {treePlacementFacts,placedWood} from "../../environment/wood-geometry.js";
import {bushRadius} from "../../environment/ecology.js";
import {randomStream} from "../../environment/generation.js";
import {around,nearbyHulls,sweptBounds,indexHulls,createSpatialIndex,chunkAt} from "../spatial.js";
import {hullContains,climbContact} from "../collision.js";
import {clamp,lerp,smooth,angleDelta} from "../../math.js";
import {worldHour,tickRate} from "../day-clock.js";
import {spawn as startingCamp} from "../layout.js";
import {point,distance,rngFor,solidAt,begin,senseVisitors,curiosityStep,quietLinkClear,stepsTo} from "./common.js";

export const birdVariants=["robin","blueTit","blackbird"];
export const birdSizes={robin:.4165,blueTit:.34,blackbird:.476};
export const birdRules=Object.freeze({count:6,awakeRange:18,stillAlarm:.48,walkAlarm:1.60,runAlarm:5.0,curiosityRange:5.6,curiosityStop:.85,hearingHeight:4.2,heightWeight:.42,decisionTicks:6});
const perchAwareness={...birdRules,stillAlarm:.35,walkAlarm:1.25,runAlarm:3.4};
// Recent fright already has a bounded cooldown. Use it to recognize a
// second approach rather than introducing another replicated chase state.
const pursuedGround={...birdRules,walkAlarm:2.2,runAlarm:6.2};
const pursuedPerch={...perchAwareness,walkAlarm:1.8,runAlarm:4.8};
const travel=kind=>kind==="flight"||kind==="flee"||kind==="hop";
const perch=p=>p.supportId!=="ground";
const dist3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function capsuleDistance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,q=dx*dx+dy*dy+dz*dz;
  const t=q?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy+(p.z-a.z)*dz)/q,0,1):0;
  return Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t,p.z-a.z-dz*t);
}
export function birdHabitat(layout){
  const hulls=indexHulls(layout.solidHulls),limbs=createSpatialIndex(4),perches=[];
  for(const [i,spec] of (layout.trees??[]).entries()){
    const facts=treePlacementFacts(spec)??placedWood(spec,terrainHeight(spec.x,spec.z)),supportId=layout.treeHulls[i]?.id;
    for(const l of facts.birdLimbs??[]){
      const row={...l,supportId};limbs.set(row,row,sweptBounds(l.a,l.b,l.radius+.26));
    }
    for(const p of facts.birdPerches??[]){
      const v=p.point,dx=p.b.x-p.a.x,dz=p.b.z-p.a.z,dy=p.b.y-p.a.y,above=v.y-terrainHeight(v.x,v.z);
      if(above<.58||above>3.6||Math.hypot(v.x-spec.x,v.z-spec.z)<spec.diameter*.52+.17)continue;
      const q={...point(v.x,v.y,v.z,false,supportId),branch:p.limb,perchYaw:Math.atan2(-dz,dx),perchRoll:Math.atan2(dy,Math.hypot(dx,dz)),windTree:facts.windTree};
      if(!solidAt(hulls,q,.16,.39))perches.push(q);
    }
  }
  for(const h of [...layout.rockHulls??[],...layout.woodHulls??[],...layout.ruinHulls??[]]){
    if(h.overhead||h.traversable===false)continue;
    const x=h.x??(h.minX+h.maxX)*.5,z=h.z??(h.minZ+h.maxZ)*.5,top=climbContact(h,x,z,.65);
    if(!top||top.y-terrainHeight(x,z)<.14||top.y-terrainHeight(x,z)>2.6)continue;
    if([[.055,0],[-.055,0],[0,.055],[0,-.055]].some(([dx,dz])=>{const p=climbContact(h,x+dx,z+dz,.55);return !p||Math.abs(p.y-top.y)>.10;}))continue;
    const q=point(x,top.y,z,false,h.id);if(!solidAt(hulls,q,.16,.39))perches.push(q);
  }
  return {hulls,limbs,perches,bushes:layout.bushes??[],mask:dirtMaskForLayout(layout)};
}
function ground(h,x,z){
  if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-.4||waterAt(x,z)?.depth>.015||Math.hypot(...terrainSlope(x,z))>.53||h.bushes.some(b=>distance(b,{x,z})<bushRadius(b)*.82))return null;
  const p=point(x,surfaceAt(x,z,h.mask).y,z);
  return solidAt(h.hulls,p,.18,.39)?null:p;
}
export function birdPath(a,b,edge,t){
  t=clamp(t,0,1);if(t===0)return {x:a.x,y:a.y,z:a.z};if(t===1)return {x:b.x,y:b.y,z:b.z};const d=distance(a,b)||1,dx=b.x-a.x,dz=b.z-a.z,w=Math.sin(Math.PI*t),u=edge.kind==="hop"?smooth(t):t;
  const x=lerp(a.x,b.x,u)-dz/d*(edge.bend??0)*w,z=lerp(a.z,b.z,u)+dx/d*(edge.bend??0)*w;
  const y=edge.kind==="hop"?terrainHeight(x,z)+4*edge.lift*t*(1-t):lerp(a.y,b.y,u)+edge.lift*w;
  return {x,y,z};
}
export function birdPathClear(h,a,b,edge){
  const d=dist3(a,b),margin=Math.abs(edge.bend??0)+.44,bounds=sweptBounds(a,b,margin),solids=nearbyHulls(h.hulls,bounds),limbs=h.limbs.query(bounds);
  const samples=Math.max(10,Math.ceil(d/.15));
  for(let i=0;i<=samples;i++){
    const t=i/samples,p=birdPath(a,b,edge,t),end=t<.10?a:t>.90?b:null,
      center={x:p.x,y:p.y+.23,z:p.z},r=edge.kind==="hop"?.14:.14+.13*Math.sin(t*Math.PI);
    if(p.y<terrainHeight(p.x,p.z)-.025||edge.kind==="hop"&&(waterAt(p.x,p.z)?.depth??0)>.025)return false;
    if(solids.some(o=>o.id!==end?.supportId&&center.y+r>o.minY&&center.y-r<o.maxY&&hullContains(o,p.x,p.z,r)))return false;
    if(limbs.some(l=>!(l.supportId===end?.supportId&&l.limb===end?.branch)&&capsuleDistance(center,l.a,l.b)<l.radius+r*.82))return false;
  }
  return true;
}
function link(h,a,b,limit=7.1){
  const d=distance(a,b),dy=Math.abs(a.y-b.y);
  if(d<.20&&dy<.24||dist3(a,b)>limit)return null;
  if(!perch(a)&&!perch(b)&&d<1.02&&dy<.24){
    const e={kind:"hop",lift:.075+d*.085,bend:0};if(birdPathClear(h,a,b,e))return e;
  }
  if(dist3(a,b)<.72)return null;
  for(const lift of (limit>7.1?[.30,.61,1.02,1.48,2.1,2.7]:[.30,.61,1.02,1.48]))for(const bend of [0,.32,-.32]){
    const e={kind:"flight",lift,bend};if(birdPathClear(h,a,b,e))return e;
  }
  return null;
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
    const l=link(h,nodes[i],nodes[j]);if(l){links[i].push({...l,to:j});links[j].push({...l,bend:-l.bend,to:i});}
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
      const edges=[];
      for(let i=0;i<baseCount;i++){
        if(!valid[i])continue;
        const l=link(h,nodes[i],p,10.5);if(l)edges.push({...l,to:i});
      }
      if(!edges.length)continue;
      const id=nodes.length;nodes.push({...p,escapeOnly:true});links.push(edges.map(l=>({...l,bend:-l.bend})));
      for(const l of edges)links[l.to].push({...l,to:id});
      break;
    }
  }
  return {nodes,links,groundNodes,airNodes};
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
    const opening=chosen.length<3,radial=c=>distance(c.p,startingCamp),above=c=>c.p.y-terrainHeight(c.p.x,c.p.z);
    const score=c=>opening?
      -Math.abs(radial(c)-[5.2,7.5,11.4][chosen.length])-.9*Math.max(0,above(c)-1.75)+c.roll*.7:
      Math.min(22,Math.min(...chosen.map(q=>distance(q,c.p))))+c.roll*8;
    const core=candidates.filter(c=>radial(c)<20),pool=opening&&core.length?core:candidates;
    const c=pool.reduce((a,b)=>score(a)>score(b)?a:b);candidates.splice(candidates.indexOf(c),1);
    if(chosen.some(q=>distance(q,c.p)<(opening?4.9:7.2)))continue;
    const t=territory(h,c.p,opening);if(!t)continue;
    const variant=birdVariants[chosen.length%3],size=birdSizes[variant]*(.94+random()*.12),id="bird:"+chunkAt(c.p.x,c.p.z)+":"+c.i;
    let node;
    if(chosen.length===0){
      const visible=t.groundNodes.filter(i=>distance(startingCamp,t.nodes[i])>=2.2&&distance(startingCamp,t.nodes[i])<=4.0&&viewClear(h,t.nodes[i]));
      if(!visible.length&&attempts<16)continue;
      const eligible=visible.length?visible:t.groundNodes;
      node=eligible.reduce((a,b)=>Math.abs(distance(startingCamp,t.nodes[a])-2.8)<Math.abs(distance(startingCamp,t.nodes[b])-2.8)?a:b);
    }else if(variant==="blueTit"){
      // Where feasible, a low visible perch rather than a high canopy seat.
      node=t.airNodes.reduce((a,b)=>{
        const val=i=>Math.abs((t.nodes[i].y-terrainHeight(t.nodes[i].x,t.nodes[i].z))-1.2)+distance(t.nodes[i],startingCamp)*.06;
        return val(a)<val(b)?a:b;
      });
    }else if(opening){
      node=t.groundNodes.reduce((a,b)=>distance(t.nodes[a],startingCamp)<distance(t.nodes[b],startingCamp)?a:b);
    }else node=t.groundNodes[Math.floor(random()*t.groundNodes.length)];
    chosen.push(c.p);
    const yaw=t.nodes[node].perchYaw??random()*Math.PI*2;
    birds[id]={id,species:"bird",variant,size,home:c.p,...t,node,serial:0,yaw,action:{kind:perch(t.nodes[node])?"rest":"peck",from:node,to:node,startTick:0,endTick:Math.round((7+random()*6)*60)},calmUntil:0};
  }
  return birds;
}
function edgeFor(f,a){return f.links[a.from].find(l=>l.to===a.to)??{kind:"flight",lift:.35,bend:0};}
export function birdSample(f,tick,out={}){
  const a=f.action,from=f.nodes[a.from],to=f.nodes[a.to],t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1);
  let p=from,motion=0,pitch=0,roll=0,arc=0,windFrom=0,windTo=0,yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(t/.35);
  if(travel(a.kind)){
    const flight=a.kind!=="hop",edge=edgeFor(f,a);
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
  }else windFrom=1;
  const at=motion>=1?to:from,planted=!travel(a.kind)||motion===0||motion===1;
  return Object.assign(out,{x:p.x,y:p.y,z:p.z,yaw,pitch,roll:roll+(planted?(at.perchRoll??0)*.65*(at.perchYaw!=null&&Math.abs(angleDelta(at.perchYaw,yaw))>Math.PI/2?-1:1):0),t,motion,arc,opacity:1,wet:false,kind:a.kind,serial:f.serial,airborne:!planted,perched:planted&&perch(at),windFrom,windTo});
}
function startTravel(f,l,tick,scared=false){
  const a=f.nodes[f.node],b=f.nodes[l.to],d=dist3(a,b),kind=l.kind==="hop"?"hop":scared?"flee":"flight";
  begin(f,kind,l.to,tick,kind==="hop"?.43+d*.22:(scared?.68+d*.25:.88+d*.29));
  if(b.perchYaw!=null){
    const yaw=b.perchYaw;f.yaw=Math.abs(angleDelta(f.yaw,yaw))<Math.PI/2?yaw:yaw+Math.PI;
  }
}
function chooseLink(f,birds,random,predicate,score=()=>0){
  let best=null,value=-Infinity;
  for(const l of f.links[f.node]){
    const p=f.nodes[l.to];
    if(!predicate(p,l)||birds.some(o=>o!==f&&dist3(p,o.nodes[o.action.to])<.38))continue;
    const v=score(p,l)+random()*.65;if(v>value){best=l;value=v;}
  }
  return best;
}
export function advanceBirds(state){
  const birds=Object.values(state.wildlife??{}).filter(f=>f.species==="bird"),players=Object.values(state.players),tick=state.tick;
  if(!players.length)return;
  const hour=worldHour(tick),night=hour<5.8||hour>=20.5,active=hour<10||hour>16;
  for(const f of birds){
    const a=f.action,moving=travel(a.kind),complete=tick>=a.endTick;
    if(moving&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],near=players.some(p=>p.connected&&distance(here,p.motion.position)<birdRules.awakeRange),random=rngFor(state.seed,f);
    if(!near){if(moving)begin(f,"rest",f.node,tick,5);continue;}
    const safeAbove=perch(here)&&here.y-terrainHeight(here.x,here.z)>.80;
    const pursued=f.calmUntil>tick;
    const awareness=safeAbove?(pursued?pursuedPerch:perchAwareness):(pursued?pursuedGround:birdRules);
    const sense=senseVisitors(f,players,awareness),threat=sense.threat;
    if(threat){
      f.calmUntil=tick+tickRate*7;
      const route=chooseLink(f,birds,random,(p,l)=>l.kind==="flight"&&dist3(p,threat)>dist3(here,threat)+.12,(p,l)=>pursued?Math.min(12,dist3(p,threat))*1.5+dist3(here,p)*.46+(perch(p)?3.2:0):Math.min(7,dist3(p,threat))*1.35+(perch(p)?3.2:0)-Math.abs(dist3(here,p)-5.4)*.52-Math.max(0,p.y-terrainHeight(p.x,p.z)-1.8)*.5);
      if(route){startTravel(f,route,tick,true);continue;}
      const away=chooseLink(f,birds,random,p=>dist3(p,threat)>dist3(here,threat)+.09,p=>dist3(p,threat));
      if(away){startTravel(f,away,tick,true);continue;}
      if(a.kind!=="alert"||complete)begin(f,"alert",f.node,tick,.8,perch(here)?null:threat);
      continue;
    }
    if(moving){begin(f,"rest",f.node,tick,night?4:3+random()*4);continue;}
    if(!complete)continue;
    if(f.calmUntil>tick){begin(f,"rest",f.node,tick,3.5);continue;}
    if(night){
      if(!perch(here)){const l=chooseLink(f,birds,random,p=>perch(p));if(l){startTravel(f,l,tick);continue;}}
      begin(f,"rest",f.node,tick,8+random()*8);continue;
    }
    if(sense.watch&&random()<.55){begin(f,"alert",f.node,tick,2+random()*2,perch(here)?null:sense.watch);continue;}
    if(sense.curious&&random()<.55){
      const l=curiosityStep(f,birds,sense.curious,birdRules,(p,l)=>!perch(p)&&l.kind==="hop"&&quietLinkClear(f,l,players,birdRules));
      if(l){startTravel(f,l,tick);continue;}
      begin(f,"alert",f.node,tick,1.2,perch(here)?null:sense.curious);continue;
    }
    if(random()<(active?.28:.18)){
      const groundPreference=f.variant==="blueTit"?-.7:1.2;
      const l=chooseLink(f,birds,random,(p,l)=>!p.escapeOnly&&quietLinkClear(f,l,players,birdRules),(p,l)=>(perch(here)===perch(p)?.45:0)+(perch(p)?-groundPreference:groundPreference)+(l.kind==="hop"?1.3:0)-dist3(here,p)*.42-Math.max(0,p.y-terrainHeight(p.x,p.z)-1.6)*.8);
      if(l){startTravel(f,l,tick);continue;}
    }
    const responding=birds.some(o=>o!==f&&o.action.kind==="call"&&distance(here,o.nodes[o.node])<8&&tick-o.action.startTick>15&&tick-o.action.startTick<85);
    const roll=random(),kind=roll<(responding?.38:active?.20:.11)?"call":!perch(here)&&roll<.64?"peck":roll<.78?"preen":"rest";
    begin(f,kind,f.node,tick,kind==="call"?1.10:kind==="preen"?2.5:kind==="peck"?3+random()*2:4+random()*6);
  }
}
