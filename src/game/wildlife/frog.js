// Frogs share the terrain lattice, solid hulls and authoritative clock. A
// territory is made of reachable, prevalidated land/water contacts; no navmesh.
import {waterAt,waterProfile,terrainHeight,terrainSlope,playableExtent} from "../../environment/terrain.js";
import {randomStream} from "../../environment/generation.js";
import {around,nearbyHulls,sweptBounds,chunkAt,indexHulls} from "../spatial.js";
import {hullContains,climbContact} from "../collision.js";
import {clamp,smooth,lerp,angleDelta} from "../../math.js";
import {tickRate} from "../day-clock.js";

import {startInsectHunt,advanceInsectHunt} from "./foraging.js";
import {distance,point,rngFor,solidAt,begin,stepsTo,closestPlayer,senseVisitors,curiosityStep,quietLinkClear,wildlifeDecisionContext} from "./common.js";

import {connectPopulation,spreadScore,habitatBank,alternateHabitats,habitatHome,habitatOf,localContact,requestRelocation,relocationLink} from "./habitats.js";

export const frogRules=Object.freeze({size:.43,awakeRange:13,stillAlarm:.62,walkAlarm:1.65,runAlarm:4.4,curiosityRange:3.7,curiosityStop:.90,hideSeconds:6,escapeSwimSeconds:1.24,minSpacing:1.15,hopHeight:.27,swimDepth:.11,decisionTicks:6});
export const frogVariants=["green","ochre","jade"];

export function frogGround(hulls,x,z){
  if(Math.abs(x)>playableExtent-.3||Math.abs(z)>playableExtent-.3||waterAt(x,z)?.depth>.025||Math.hypot(...terrainSlope(x,z))>.56)return null;
  const p=point(x,terrainHeight(x,z),z);
  return solidAt(hulls,p)?null:p;
}
export function frogWater(hulls,x,z){
  const w=waterAt(x,z);
  if(!w||w.depth<frogRules.swimDepth||w.speed>.55)return null;
  const p=point(x,w.y-.10,z,true,"water");
  return solidAt(hulls,p,.14)?null:p;
}
export function frogPerch(hulls,h,x,z){
  const top=climbContact(h,x,z,.77);
  if(!top||top.y-terrainHeight(x,z)>.56||top.y-terrainHeight(x,z)<.08)return null;
  if([[.13,0],[-.13,0],[0,.13],[0,-.13]].some(([dx,dz])=>{
    const q=climbContact(h,x+dx,z+dz,.62);return !q||Math.abs(q.y-top.y)>.09;
  }))return null;
  const p=point(x,top.y,z,false,h.id);
  return solidAt(hulls,p)?null:p;
}
// An actual arc is checked between contacts, including the whole
// footprint. Endpoints on an allowed rock may touch that rock only.
export function frogHopClear(hulls,a,b,height=frogRules.hopHeight){
  const d=distance(a,b);
  if(d<.18||d>2.25||b.y-a.y>.48||a.y-b.y>.85)return false;
  const obstacles=nearbyHulls(hulls,sweptBounds(a,b,.18));
  const n=Math.max(6,Math.ceil(d/.14));
  for(let k=1;k<n;k++){
    const t=k/n,u=smooth(t),x=lerp(a.x,b.x,u),z=lerp(a.z,b.z,u),y=lerp(a.y,b.y,u)+4*height*t*(1-t);
    const surface=terrainHeight(x,z);
    if(y<surface-.035)return false;
    if(obstacles.some(h=>h.id!==a.supportId&&h.id!==b.supportId&&y+.25>h.minY&&y<h.maxY+.03&&hullContains(h,x,z,.15)))return false;
    for(const id of [a.supportId,b.supportId]){
      if(id==="ground"||id==="water")continue;
      const h=obstacles.find(h=>h.id===id);
      if(h&&hullContains(h,x,z,.07)){
        const top=climbContact(h,x,z,.2);
        if(y<(top?.y??h.maxY)-.06)return false;
      }
    }
  }
  return true;
}
function swimClear(hulls,a,b){
  const d=distance(a,b);
  if(d<.15||d>3.8)return false;
  for(let k=0;k<=Math.ceil(d/.24);k++){
    const t=k/Math.ceil(d/.24),x=lerp(a.x,b.x,t),z=lerp(a.z,b.z,t);
    if(!frogWater(hulls,x,z))return false;
  }
  return true;
}
function territory(hulls,home,water){
  const nodes=[home,water];
  for(let i=0;i<16;i++){
    const angle=i*Math.PI/8;
    for(const r of [.65,1.22,1.95]){
      const x=home.x+Math.cos(angle)*r,z=home.z+Math.sin(angle)*r;
      const p=frogGround(hulls,x,z)??frogWater(hulls,x,z);
      if(p&&nodes.every(q=>distance(p,q)>.44)&&nodes.length<24)nodes.push(p);
    }
  }
  // Add nearby low rocky crowns (no vertical walls, no high outcrops).
  for(const h of nearbyHulls(hulls,around(home.x,home.z,1.65))){
    if(!h.surface||h.overhead)continue;
    const x=(h.minX+h.maxX)/2,z=(h.minZ+h.maxZ)/2;
    if(distance(home,{x,z})>1.9)continue;
    const p=frogPerch(hulls,h,x,z);if(p&&nodes.every(q=>distance(p,q)>.30))nodes.push(p);
  }
  // Precompute a tiny directed graph so decisions never raycast every frame.
  const links=nodes.map((a,i)=>nodes.map((b,j)=>i===j?null:
    a.wet&&b.wet?(swimClear(hulls,a,b)?{to:j,kind:"swim"}:null):
    frogHopClear(hulls,a,b,hopHeight(a,b))?{to:j,kind:"hop"}:null).filter(Boolean));
  // No isolated or inaccessible homes: at least one viable water escape
  // and a return route. Prefer connected perches rather than scripted hops.
  if(!links[0].some(l=>nodes[l.to].wet)||!links[1].some(l=>!nodes[l.to].wet))return null;
  return {nodes,links};
}
function hopHeight(a,b){return Math.max(frogRules.hopHeight,.14+Math.abs(b.y-a.y)*.60+distance(a,b)*.09);}
export function generateFrogs(layout){
  const hulls=indexHulls(layout.solidHulls??[]),random=randomStream((layout.seed^0x3b1f92e5)>>>0),frogs={};
  const homes=[];
  // Widened, slow reaches occasionally have two or three frogs. Narrower
  // creek segments are sparse; no blanket distribution along both banks.
  for(let region=-2;region<=8;region++){
    const z=region*6+random()*2.8;const profile=waterProfile(z);
    if(!profile||profile.width<.6)continue;
    const count=profile.width>1.75&&profile.speed<.45?2+(random()<.43?1:0):random()<.93?1:0;
    for(let n=0;n<count;n++){
      let chosen=null;
      for(let attempt=0;attempt<38&&!chosen;attempt++){
        const zz=z+(random()-.5)*4.9,p=waterProfile(zz);if(!p||p.speed>.55)continue;
        const side=random()<.5?-1:1;
        const x=p.x+side*(p.width/p.side+random()*.48+.15),home=frogGround(hulls,x,zz);
        if(!home||homes.some(q=>distance(home,q)<frogRules.minSpacing))continue;
        // Search inward for the first adequately deep water at this bank.
        for(let step=.38;step<=1.8&&!chosen;step+=.18){
          const w=frogWater(hulls,x-side*step,zz);
          if(!w||!frogHopClear(hulls,home,w,hopHeight(home,w)))continue;
          const t=territory(hulls,home,w);if(t)chosen={home,...t};
        }
      }
      if(!chosen)continue;
      const {home,nodes,links}=chosen,id="frog:"+chunkAt(home.x,home.z)+":"+region+":"+n;
      homes.push(home);
      const variant=frogVariants[Math.floor(random()*frogVariants.length)],size=frogRules.size*(.84+random()*.27);
      const perch=nodes.findIndex((p,i)=>i>1&&p.supportId!=="ground"&&!p.wet&&links[i].some(l=>nodes[l.to].wet));
      const start=perch>=0&&random()<.48?perch:0;
      frogs[id]={id,species:"frog",variant,size,home,nodes,links,node:start,serial:0,yaw:random()*Math.PI*2,
        action:{kind:"rest",startTick:0,endTick:Math.round((2+random()*6)*tickRate),from:start,to:start},calmUntil:0,hunt:null,huntUntil:0};
    }
  }
  // Keep the original candidate sequence and territories stable, including
  // old saves. Thin the resident population by habitat distance rather
  // than rerolling every bank or concentrating all frogs in one pond.
  const candidates=Object.values(frogs),banks=candidates.map(habitatBank),selected=[],rolls=new Map(candidates.map(f=>[f.id,random()]));
  const cap=Math.min(4,Math.max(1,Math.round(candidates.length*.33)));
  while(candidates.length&&selected.length<cap){
    let bestIndex=0,best=-Infinity;
    for(let i=0;i<candidates.length;i++){
      const f=candidates[i],p=waterProfile(f.home.z);
      const distanceScore=layout.version>=41?spreadScore(f.home,selected.map(q=>q.home),rolls.get(f.id),20):selected.length?Math.min(...selected.map(q=>distance(q.home,f.home))):-Math.hypot(f.home.x,f.home.z);
      const score=distanceScore+(p?.width>1.75?2.2:0)+(selected.some(q=>q.variant===f.variant)?0:1.0);
      if(score>best){best=score;bestIndex=i;}
    }
    const [f]=candidates.splice(bestIndex,1);extendSwimRoutes(f,hulls);
    const edge=(a,b)=>a.wet&&b.wet?(swimClear(hulls,a,b)?{kind:"swim"}:null):frogHopClear(hulls,a,b,hopHeight(a,b))?{kind:"hop"}:null;
    alternateHabitats(f,banks,edge,(x,z)=>frogWater(hulls,x,z)??frogGround(hulls,x,z),1.2,19);
    f.waterSteps=waterSteps(f);selected.push(f);
  }
  if(layout.version>=42)connectPopulation(selected,banks,{edge:(a,b)=>a.wet&&b.wet?(swimClear(hulls,a,b)?{kind:"swim"}:null):frogHopClear(hulls,a,b,hopHeight(a,b))?{kind:"hop"}:null,
    pointAt:(x,z)=>frogWater(hulls,x,z)??frogGround(hulls,x,z),stride:1.2,range:20,rest:waterSteps});
  return Object.fromEntries(selected.map(f=>[f.id,f]));
}
// The old territory ring mostly sampled around the dry home, leaving
// a few narrow creek entries with exits only toward the visitor. Add a
// bounded set of wet-only contacts into the actual channel, with
// prevalidated bidirectional links. Original node indices remain stable.
function extendSwimRoutes(f,hulls){
  const original=f.nodes.length,max=original+10;
  function connect(i,j){
    if(i===j||f.links[i].some(l=>l.to===j))return;
    if(swimClear(hulls,f.nodes[i],f.nodes[j])){
      f.links[i].push({to:j,kind:"swim"});f.links[j].push({to:i,kind:"swim"});
    }
  }
  for(let i=0;i<original;i++){
    const a=f.nodes[i];if(!a.wet)continue;
    for(let n=0;n<8;n++){
      const angle=n*Math.PI/4,x=Math.cos(angle),z=Math.sin(angle);
      const covered=f.links[i].some(l=>{
        if(l.kind!=="swim")return false;
        const p=f.nodes[l.to],dx=p.x-a.x,dz=p.z-a.z,d=Math.hypot(dx,dz);
        return d>.42&&(dx*x+dz*z)/d>.76;
      });
      if(covered)continue;
      for(const r of [1.14,.84,.54]){
        const p=frogWater(hulls,a.x+x*r,a.z+z*r);
        if(!p||!swimClear(hulls,a,p))continue;
        const j=f.nodes.findIndex(q=>q.wet&&distance(q,p)<.29);
        if(j>=0){connect(i,j);break;}
        if(f.nodes.length>=max)break;
        const added=f.nodes.length;f.nodes.push(p);f.links.push([]);
        // Link to nearby existing water routes so a resurfacing frog
        // can always return to its bank through the same graph.
        for(let k=0;k<added;k++)if(f.nodes[k].wet&&distance(f.nodes[k],p)<1.9)connect(k,added);
        break;
      }
    }
  }
}
const waterSteps=f=>stepsTo(f,p=>p.wet);
function submergedY(f,x,z,swimY){
  return Math.min(swimY,Math.max(terrainHeight(x,z)+.004,swimY+.10-f.size*.86));
}
export function frogSample(f,tick,out={}){
  const a=f.action,s=f.nodes[a.from],d=f.nodes[a.to];
  const t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1);
  let x=s.x,y=s.y,z=s.z,wet=s.wet,motion=0,arc=0,opacity=1,pitch=0;
  const relocating=a.kind==="relocate"||a.kind==="relocateSubmerged",kind=relocating?(s.wet&&d.wet?"swim":"hop"):a.kind;
  if(kind==="hop"){
    // Compression and landing remain grounded; the root travels only on
    // the airborne portion. Feet and body use this same normalized phase.
    motion=clamp((t-.16)/.66,0,1);
    const eased=smooth(motion);x=lerp(s.x,d.x,eased);z=lerp(s.z,d.z,eased);
    arc=4*hopHeight(s,d)*motion*(1-motion);y=lerp(s.y,d.y,eased)+arc;
    wet=motion>=1&&d.wet;
  }else if(kind==="swim"||kind==="diveSwim"){
    // Kicks and glides change longitudinal speed without cutting corners.
    const cycles=Math.max(1,Math.round((a.endTick-a.startTick)/37)),u=t-Math.sin(t*Math.PI*2*cycles)*.65/(Math.PI*2*cycles);
    x=lerp(s.x,d.x,u);z=lerp(s.z,d.z,u);y=(waterAt(x,z)?.y??lerp(s.y+.10,d.y+.10,u))-.10;
    wet=true;motion=t*cycles;
    if(kind==="diveSwim"){
      // Swim and dive are one continuous physical motion. The first
      // kick is readable above water; the second kick carries the frog
      // down and away, finishing at the actual safe underwater contact.
      const sink=smooth(clamp((t-.08)/.92,0,1));
      y=lerp(y,submergedY(f,x,z,y),sink);
      opacity=1-smooth(clamp((t-.34)/.66,0,1));
      pitch=-.30*Math.sin(t*Math.PI)*sink;
    }else if(a.kind==="relocateSubmerged"){opacity=0;y=submergedY(f,x,z,y);}
  }else if(["dive","submerged","surface"].includes(a.kind)){
    // The exact water contact and the actual bed define the little dive.
    // In a shallow pool, water occludes the rest of the silhouette rather
    // than sinking the animal through solid ground.
    const bottom=submergedY(f,s.x,s.z,s.y);
    const hidden=a.kind==="submerged"?1:a.kind==="dive"?smooth(t):1-smooth(t);
    y=lerp(s.y,Math.min(s.y,bottom),hidden);opacity=1-hidden;wet=true;
    pitch=a.kind==="dive"?-.40*Math.sin(t*Math.PI):a.kind==="surface"?.18*Math.sin(t*Math.PI):0;
  }
  const yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(clamp(t/(kind==="hop"?.16:.24),0,1));
  return Object.assign(out,{x,y,z,wet,t,motion,arc,opacity,pitch,yaw,kind:kind==="diveSwim"?"swim":kind,serial:f.serial,tongueTarget:kind==="snap"?f.hunt?.target:null});
}
function choice(f,others,random,players){
  const here=f.nodes[f.node],steps=f.waterSteps??=waterSteps(f);
  let best=null,score=-Infinity;
  for(const link of f.links[f.node]){
    const p=f.nodes[link.to],crowd=others.some(o=>o.id!==f.id&&o.action.kind!=="submerged"&&distance(p,o.nodes[o.action.to])<.46);
    if(!localContact(f,p)||crowd||!quietLinkClear(f,link,players,frogRules)||steps[link.to]<0||(p.wet&&!f.links[link.to].some(l=>l.kind==="swim")))continue;
    let value=random()*.75;
    if(here.wet)value+=!p.wet?1.3:0;
    else value+=(!p.wet?.55:0)+(p.supportId!=="ground"&&!p.wet?.6:0);
    value-=distance(p,habitatHome(f))*.15;
    if(value>score){score=value;best=link;}
  }
  return best;
}
// Radial clearance, not merely a preference for deep water. A valid
// outward stroke never decreases its distance to the player anywhere
// along its straight prechecked wet segment.
function outwardSwim(f,from,awayFrom){
  const here=f.nodes[from],ax=here.x-awayFrom.x,az=here.z-awayFrom.z;
  let best=null,score=-Infinity;
  for(const link of f.links[from]){
    if(link.kind!=="swim")continue;
    const p=f.nodes[link.to],dx=p.x-here.x,dz=p.z-here.z,d=Math.hypot(dx,dz);
    const gain=distance(p,awayFrom)-distance(here,awayFrom);
    if(ax*dx+az*dz<-.0001||gain<.025)continue;
    const depth=waterAt(p.x,p.z)?.depth??0,alignment=(ax*dx+az*dz)/Math.max(.001,Math.hypot(ax,az)*d);
    const value=gain*3.2+alignment*.85+depth*2.5-Math.abs(d-1.25)*2.0;
    if(value>score){score=value;best={to:link.to,gain};}
  }
  return best;
}
function escapeRoute(f,threat){
  const steps=f.waterSteps??=waterSteps(f),here=f.nodes[f.node];let best=null,score=-Infinity;
  for(const link of f.links[f.node]){
    const p=f.nodes[link.to],path=steps[link.to];
    if(path<0||path>=steps[f.node])continue;
    const clearance=threat?distance(p,threat)-distance(here,threat):0;
    const depth=p.wet?(waterAt(p.x,p.z)?.depth??0):0;
    const swim=p.wet?outwardSwim(f,link.to,threat??here):null;
    // Choose water entry and the next outward wet segment together.
    // An isolated or blocked entry should lose to a viable swim route.
    const swimRoom=swim?8+swim.gain*2:0;
    const value=-path*5+clearance*1.7+depth*3+swimRoom-distance(here,p)*.25;
    if(value>score){score=value;best=link;}
  }
  return best;
}
function escapeSwim(f,tick,awayFrom){
  const swim=outwardSwim(f,f.node,awayFrom);
  // At a completely boxed-in wet contact, sink with two paddles rather
  // than swim toward the threat. The normal route swims visibly away.
  begin(f,"diveSwim",swim?.to??f.node,tick,frogRules.escapeSwimSeconds);
}
function startTravel(f,link,tick,fast=false,relocating=false,submerged=false){
  const d=distance(f.nodes[f.node],f.nodes[link.to]);
  begin(f,relocating?(submerged?"relocateSubmerged":"relocate"):link.kind,link.to,tick,link.kind==="hop"?(fast?.38+d*.18:.54+d*.27):fast?.48+d*.42:.65+d*.63);
}
export function advanceFrogs(state,layout=null,context=wildlifeDecisionContext(state)){
  const frogs=context.animals("frog"),players=context.players;
  if(!frogs.length||!players.length)return;
  const tick=state.tick,hour=context.hour,night=hour>=17.5||hour<6.5;
  for(const f of frogs){
    const a=f.action,moving=["hop","swim","diveSwim","relocate","relocateSubmerged"].includes(a.kind),complete=tick>=a.endTick;
    if((moving||a.kind==="dive"||a.kind==="surface")&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],near=players.some(p=>distance(p.motion.position,here)<frogRules.awakeRange);
    if(!near&&!complete&&a.kind!=="snap")continue;
    const sense=near?senseVisitors(f,players,frogRules,null,context):{},threat=sense.threat??null,random=rngFor(state.seed,f),nearest=closestPlayer(f,players);
    if(a.kind==="dive"||a.kind==="diveSwim"){
      f.calmUntil=Math.max(f.calmUntil,tick+tickRate*frogRules.hideSeconds);
      if(random()<.78)requestRelocation(f,frogs,random,nearest,context);
      begin(f,"submerged",f.node,tick,frogRules.hideSeconds);continue;
    }
    if(a.kind==="submerged"||a.kind==="relocateSubmerged"){
      if(a.kind==="submerged"&&!complete)continue;
      if(f.roamTarget!=null){
        const l=relocationLink(f,frogs,players,frogRules,nearest);
        if(l&&l.kind==="swim"){startTravel(f,l,tick,true,true,true);continue;}
        if(l){if(sense.refugeBusy){begin(f,"submerged",f.node,tick,3);continue;}f.calmUntil=0;begin(f,"surface",f.node,tick,.52);continue;}
        if(a.kind==="relocateSubmerged"){f.calmUntil=tick+tickRate*frogRules.hideSeconds;begin(f,"submerged",f.node,tick,frogRules.hideSeconds);continue;}
      }
      if(sense.refugeBusy){f.calmUntil=tick+tickRate*frogRules.hideSeconds;continue;}
      if(complete&&tick>=f.calmUntil){f.calmUntil=0;begin(f,"surface",f.node,tick,.52);}
      continue;
    }
    if(f.roamTarget!=null){
      const l=relocationLink(f,frogs,players,frogRules,threat);
      if(l){startTravel(f,l,tick,!!threat,true);continue;}
    }
    if(threat){f.calmUntil=tick+tickRate*frogRules.hideSeconds;f.hunt=null;}
    if(threat||f.calmUntil>tick){
      if(here.wet){escapeSwim(f,tick,nearest??(a.kind==="hop"?f.nodes[a.from]:habitatHome(f)));continue;}
      const link=escapeRoute(f,threat);
      if(link){startTravel(f,link,tick,true);continue;}
      const alternate=f.links[f.node].filter(l=>!threat||distance(f.nodes[l.to],threat)>distance(here,threat)).sort((a,b)=>distance(f.nodes[b.to],threat??habitatHome(f))-distance(f.nodes[a.to],threat??habitatHome(f)))[0];
      if(alternate){startTravel(f,alternate,tick,true);continue;}
    }
    if(a.kind==="snap"){
      if(!threat&&f.hunt)advanceInsectHunt(state,f,layout);
      if(!complete&&!threat)continue;
      f.hunt=null;begin(f,"rest",f.node,tick,1.4);continue;
    }
    if(moving||a.kind==="surface"){
      if(sense.curious&&!here.wet){begin(f,"rest",f.node,tick,1.1+random()*.9,sense.curious);continue;}
      begin(f,"rest",f.node,tick,!near?12+random()*18:here.wet?.8+random()*1.1:2+random()*5);continue;
    }
    if(!threat&&!here.wet&&!sense.watch&&near&&a.kind==="rest"&&tick%30===0&&startInsectHunt(state,f,layout,context))continue;
    if(!complete)continue;
    if(!threat&&!here.wet&&!sense.watch&&near&&startInsectHunt(state,f,layout,context))continue;
    // A distant frog still progresses through infrequent habitat decisions.
    // Normal local croaks/poses are never simulated solely for an unseen player.
    if(!near||!sense.watch&&!sense.curious){
      if(random()<(!near?.42:.045)&&requestRelocation(f,frogs,random,null,context)){
        const l=relocationLink(f,frogs,players,frogRules);
        if(l){startTravel(f,l,tick,false,true);continue;}
      }
      if(!near){begin(f,"rest",f.node,tick,15+random()*25);continue;}
    }
    if(sense.watch&&!here.wet){begin(f,"rest",f.node,tick,.65+random()*.45,sense.watch);continue;}
    if(sense.curious&&random()<.58){
      const link=curiosityStep(f,frogs,sense.curious,frogRules,(p,l)=>localContact(f,p)&&!p.wet&&quietLinkClear(f,l,players,frogRules)&&(f.waterSteps??=waterSteps(f))[l.to]>=0);
      if(link){startTravel(f,link,tick);continue;}
      if(!here.wet){begin(f,"rest",f.node,tick,1.1+random()*1.1,sense.curious);continue;}
    }
    const answering=frogs.some(o=>o!==f&&o.action.kind==="croak"&&tick-o.action.startTick>18&&tick-o.action.startTick<65&&distance(here,o.nodes[o.node])<4.2);
    if(!threat&&!here.wet&&a.kind!=="croak"&&random()<(answering?.64:night?.56:.31)){begin(f,"croak",f.node,tick,1.65);continue;}
    const link=choice(f,frogs,random,players);
    if(link&&!threat&&(here.wet||random()<.43))startTravel(f,link,tick);
    else begin(f,"rest",f.node,tick,3+random()*7);
  }
}
