import {waterAt,terrainHeight,terrainSlope,playableExtent,surfaceAt,dirtMaskForLayout} from "../../environment/terrain.js";
import {vegetationForLayout} from "../../environment/vegetation-query.js";
import {bushRadius} from "../../environment/ecology.js";
import {randomStream} from "../../environment/generation.js";
import {nearbyHulls,sweptBounds,indexHulls,chunkAt,createSpatialIndex,around} from "../spatial.js";
import {hullContains} from "../collision.js";
import {tickRate} from "../day-clock.js";
import {clamp,lerp,smooth,angleDelta} from "../../math.js";
import {distance,point,rngFor,solidAt,begin,stepsTo,reverseContacts,closestPlayer,senseVisitors,curiosityStep,quietLinkClear,wildlifeDecisionContext} from "./common.js";

import {connectPopulation,spreadScore,habitatBank,alternateHabitats,appendHabitat,finalizeHabitats,habitatHome,habitatOf,localContact,requestRelocation,relocationLink} from "./habitats.js";

export const rabbitVariants=["chestnut","gray","sandy"];
export const rabbitRules=Object.freeze({size:.51,count:6,candidateBudget:10,awakeRange:15,stillAlarm:.78,walkAlarm:1.95,runAlarm:5.2,curiosityRange:4.8,curiosityStop:1.12,hideSeconds:9,decisionTicks:6,bodyRadius:.23,bodyHeight:.52});
const isMoving=kind=>["hop","bound","return","relocate"].includes(kind);
const grounded=(hulls,x,z,margin=rabbitRules.bodyRadius)=>{
  if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-.7||waterAt(x,z)?.depth>.015||Math.hypot(...terrainSlope(x,z))>.49)return null;
  const p=point(x,terrainHeight(x,z),z);
  return solidAt(hulls,p,margin,rabbitRules.bodyHeight)?null:p;
};
const arcHeight=d=>.10+d*.12;
export function rabbitHopClear(hulls,a,b){
  const dx=b.x-a.x,dz=b.z-a.z;
  if(Math.abs(dx)>1.17||Math.abs(dz)>1.17||Math.abs(a.y-b.y)>.34)return false;
  const d=Math.hypot(dx,dz);if(d<.20||d>1.17)return false;
  const candidates=nearbyHulls(hulls,sweptBounds(a,b,.44));
  const vx=dx/d,vz=dz/d;
  for(let i=0,n=Math.max(7,Math.ceil(d/.10));i<=n;i++){
    const t=i/n,x=lerp(a.x,b.x,t),z=lerp(a.z,b.z,t),y=terrainHeight(x,z)+4*arcHeight(d)*t*(1-t);
    if(waterAt(x,z)?.depth>.025||Math.hypot(...terrainSlope(x,z))>.62)return false;
    if(candidates.some(h=>y+ rabbitRules.bodyHeight>h.minY&&y<h.maxY+.015&&[-.22,0,.17].some(offset=>hullContains(h,x+vx*offset,z+vz*offset,.19))))return false;
  }
  return true;
}
function territory(hulls,bush,localBushes,mask,compact=false){
  const nodes=[],coverRadius=bushRadius(bush),stride=.72;
  const add=(x,z)=>{
    const p=grounded(hulls,x,z);if(!p||nodes.some(q=>distance(p,q)<.24))return;
    const cover=localBushes.find(b=>distance(p,b)<Math.min(b.width,b.depth)*.28&&b.height>.37);
    p.refuge=!!cover;
    p.covered=localBushes.some(b=>distance(p,b)<bushRadius(b)*.79);
    p.grass=surfaceAt(x,z,mask).kind==="grass";
    nodes.push(p);
  };
  // Real cover centers plus a connected, slightly irregular local lattice.
  // Never move the placement RNG or terrain to accommodate an animal.
  for(const b of localBushes)if(distance(b,bush)<2.8&&b.height>.37)add(b.x,b.z);
  const extent=compact?3:4;
  for(let i=-extent;i<=extent;i++)for(let j=-extent;j<=extent;j++){
    const x=bush.x+i*stride,z=bush.z+j*stride;
    if(Math.hypot(i,j)*stride<=(compact?2.6:3.25))add(x,z);
  }
  const links=nodes.map((a,i)=>nodes.map((b,j)=>i!==j&&rabbitHopClear(hulls,a,b)?{to:j,kind:"hop"}:null).filter(Boolean));
  const f={nodes,links},coverSteps=stepsTo(f,p=>p.refuge),homes=nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.covered&&p.grass&&coverSteps[i]>=2&&coverSteps[i]<=5&&distance(p,bush)>coverRadius+.35&&links[i].length>=2);
  if(homes.length<4)return null;
  // Every used contact must lead back to cover, with at least one route
  // to another feeding spot. Keep node indices stable for checkpoints.
  return {...f,coverSteps,homes};
}
export function generateRabbits(layout){
  const hulls=indexHulls(layout.solidHulls??[]),random=randomStream((layout.seed^0x6c720d39)>>>0),rabbits={},selected=[];
  const camps=[{x:0,z:0},...(layout.campsites??[])],mask=dirtMaskForLayout(layout),vegetation=vegetationForLayout(layout);
  const nearbyBushes=b=>vegetation.nearbyBushes(b,4.8).filter(p=>distance(p,b)<4.8);
  const candidates=(layout.bushes??[]).filter(b=>b.height>.37&&camps.every(c=>distance(c,b)>3.3)&&Math.max(Math.abs(b.x),Math.abs(b.z))<playableExtent-4)
    .map((b,i)=>({b,i,roll:random()}));
  // Spread across the map, but guarantee an accessible first encounter
  // if a suitable bush exists near the starting woodland.
  const near=candidates.filter(({b})=>distance(b,{x:0,z:0})<14);
  let attempts=0,pairs=0;
  while(selected.length<rabbitRules.candidateBudget&&candidates.length&&attempts++<50){
    const score=c=>layout.version>=41?spreadScore(c.b,selected,c.roll,16):selected.length===0?-Math.abs(distance(c.b,{x:0,z:0})-8)+c.roll:
      Math.min(18,Math.min(...selected.map(q=>distance(q,c.b))))+c.roll*10;
    const core=candidates.filter(({b})=>distance(b,{x:0,z:0})<23);
    const pool=layout.version>=41?candidates:selected.length===0&&near.some(c=>candidates.includes(c))?near.filter(c=>candidates.includes(c)):selected.length<4&&core.length?core:candidates;
    const companions=selected.length>1&&pairs<2&&random()<.26?pool.filter(({b})=>selected.some(q=>distance(q,b)>=2.6&&distance(q,b)<4.7)&&selected.every(q=>distance(q,b)>=2.6)):[];
    const paired=companions.length>0;
    const chosen=(paired?companions:pool).reduce((a,b)=>score(a)>score(b)?a:b);
    candidates.splice(candidates.indexOf(chosen),1);const bush=chosen.b;
    if(selected.some(q=>distance(q,bush)<(paired?2.6:5.3)))continue;
    const neighbors=nearbyBushes(bush);
    const t=territory(hulls,bush,neighbors,mask);if(!t)continue;
    const possibleHomes=t.homes.filter(({p})=>Object.values(rabbits).every(r=>distance(r.home,p)>1.0));
    if(!possibleHomes.length)continue;
    const home=possibleHomes[Math.floor(random()*possibleHomes.length)],id="rabbit:"+chunkAt(bush.x,bush.z)+":"+chosen.i;
    selected.push(bush);if(paired)pairs++;
    const {nodes,links,coverSteps}=t;
    const variant=rabbitVariants[Math.floor(random()*rabbitVariants.length)],size=rabbitRules.size*(.89+random()*.22);
    rabbits[id]={id,species:"rabbit",variant,size,home:home.p,homeNode:home.i,nodes,links,coverSteps,
      node:home.i,serial:0,yaw:random()*Math.PI*2,action:{kind:"graze",from:home.i,to:home.i,startTick:0,endTick:Math.round((2+random()*5)*60)},calmUntil:0};
  }
  // Keep authored/seeded identities and the first two core encounters.
  // Thin the remaining population spatially rather than rerolling homes.
  const rows=Object.values(rabbits);
  const banks=rows.map(habitatBank),initial=layout.version>=41?1:2,kept=rows.slice(0,initial),pool=rows.slice(initial);
  while(kept.length<rabbitRules.count&&pool.length){
    const score=f=>Math.min(...kept.map(q=>distance(q.home,f.home)));
    const best=pool.reduce((a,b)=>score(a)>=score(b)?a:b);
    pool.splice(pool.indexOf(best),1);kept.push(best);
  }
  const edge=(a,b)=>rabbitHopClear(hulls,a,b)?{kind:"hop"}:null;
  const pointAt=(x,z)=>{const p=grounded(hulls,x,z);if(p){p.refuge=false;p.covered=false;p.grass=surfaceAt(x,z,mask).kind==="grass";}return p;};
  function connectAreas(f){
    alternateHabitats(f,banks,edge,pointAt,.72,16);
    if(f.habitats.length<2){
      // A nearby real bush is cheaper than inventing a new full world's
      // population. Generate one viable alternate for isolated rabbits.
      const choices=layout.bushes.filter(b=>b.height>.37&&distance(b,f.home)>(layout.version>=41?3.5:5)&&distance(b,f.home)<(layout.version>=41?14:11))
        .sort((a,b)=>Math.abs(distance(a,f.home)-7.5)-Math.abs(distance(b,f.home)-7.5));
      for(const bush of choices.slice(0,layout.version>=41?8:2)){
        const t=territory(hulls,bush,nearbyBushes(bush),mask);
        if(!t)continue;const home=layout.version>=41?t.homes.find(({p})=>distance(p,f.home)>=4.5):t.homes[0];if(!home)continue;
        if(appendHabitat(f,habitatBank({id:"alternate",home:home.p,homeNode:home.i,...t}),edge,pointAt,.72)){finalizeHabitats(f);break;}
      }
    }
    f.coverSteps=stepsTo(f,p=>p.refuge);
    return f.habitats.length>=2;
  }
  for(let i=0;i<kept.length;i++){
    if(connectAreas(kept[i])||layout.version<41)continue;
    // An isolated pocket is unsuitable for a resident that needs to
    // disperse after a disturbance. Try another already validated bank.
    while(pool.length){
      const next=pool.shift();
      if(connectAreas(next)){kept[i]=next;break;}
    }
  }
  if(layout.version>=42){
    // Additional empty feeding/refuge banks fill genuine woodland gaps.
    // Smaller lattices reuse the identical collision and cover rules.
    const centers=banks.map(b=>b.home),options=layout.bushes.filter(b=>b.height>.37&&camps.every(c=>distance(c,b)>3.3))
      .map((b,i)=>({b,i,roll:random()}));
    for(let n=0;n<24&&options.length;n++){
      const eligible=options.filter(({b})=>centers.every(p=>distance(p,b)>5));
      if(!eligible.length)break;
      const c=eligible.reduce((a,b)=>spreadScore(a.b,centers,a.roll,13)>=spreadScore(b.b,centers,b.roll,13)?a:b);
      options.splice(options.indexOf(c),1);
      const t=territory(hulls,c.b,nearbyBushes(c.b),mask,true);
      if(!t)continue;
      const home=t.homes[Math.floor(c.roll*t.homes.length)];
      banks.push(habitatBank({id:"rabbit:refuge:"+c.i,home:home.p,homeNode:home.i,...t}));centers.push(home.p);
    }
    connectPopulation(kept,banks,{edge,pointAt,stride:.72,range:25,bridgeLimit:60,rest:f=>stepsTo(f,p=>p.refuge)});
    for(const f of kept){coverContacts(f);coverWorkspace(f);}
  }
  return Object.fromEntries(kept.map(f=>[f.id,f]));
}
export function rabbitSample(f,tick,out={}){
  const a=f.action,s=f.nodes[a.from],d=f.nodes[a.to],t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1);
  let x=s.x,y=s.y,z=s.z,motion=0,arc=0,opacity=1;
  if(isMoving(a.kind)){
    const fast=a.kind==="bound"||a.kind==="relocate";
    motion=clamp((t-(fast?.09:.17))/(fast?.81:.67),0,1);
    const u=fast?motion:smooth(motion);
    x=lerp(s.x,d.x,u);z=lerp(s.z,d.z,u);arc=4*arcHeight(distance(s,d))*motion*(1-motion);
    y=terrainHeight(x,z)+arc;
  }
  if(a.kind==="hidden")opacity=0;
  else if(a.kind==="hide")opacity=1-smooth(t);
  else if(a.kind==="emerge")opacity=smooth(t);
  const yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(t/(a.kind==="bound"||a.kind==="relocate"?.28:.45));
  const [sx,sz]=terrainSlope(x,z),groundWeight=1-clamp(arc/.16,0,1)*.8;
  const pitch=Math.atan(-sx*Math.sin(yaw)-sz*Math.cos(yaw))*groundWeight,
    roll=Math.atan(sx*Math.cos(yaw)-sz*Math.sin(yaw))*groundWeight;
  return Object.assign(out,{x,y,z,yaw,t,motion,arc,wet:false,opacity,pitch,roll,kind:a.kind==="relocate"?"bound":a.kind,serial:f.serial});
}
function startMove(f,link,tick,kind){
  const d=distance(f.nodes[f.node],f.nodes[link.to]);
  begin(f,kind,link.to,tick,kind==="bound"||kind==="relocate"?.22+d*.19:.48+d*.27);
}
// An alarmed rabbit may detour around a visitor blocking the direct
// path to its bush. Costs are solved only when committing the next bound;
// the chosen foot contacts remain fixed until landing.
const coverContactIndices=new WeakMap(),coverWorkspaces=new WeakMap();
function coverContacts(f){
  let index=coverContactIndices.get(f.nodes);
  if(!index){index=createSpatialIndex(4);for(let i=0;i<f.nodes.length;i++)index.set(i,i,around(f.nodes[i].x,f.nodes[i].z));coverContactIndices.set(f.nodes,index);}
  return index;
}
function coverWorkspace(f){
  let work=coverWorkspaces.get(f.nodes);
  if(!work){const n=f.nodes.length;work={distances:new Float64Array(n),costs:new Float64Array(n),local:new Uint8Array(n),done:new Uint8Array(n),queue:[]};coverWorkspaces.set(f.nodes,work);}
  return work;
}
function coverCosts(f,threat){
  // Decisions are synchronous: one scratch workspace per immutable
  // regional graph, never thousands of temporary arrays per pursuit.
  const work=coverWorkspace(f),{distances,costs,done,queue}=work;
  costs.fill(Infinity);done.fill(0);queue.length=0;
  const here=f.nodes[f.node],indices=f.livingHabitat?coverContacts(f).query(around(here.x,here.z,10)).filter(i=>distance(f.nodes[i],here)<10):f.nodes.map((_,i)=>i),local=f.livingHabitat?work.local:null;
  if(local){local.fill(0);for(const i of indices)local[i]=1;}
  // If the animal is between refuge banks, use its cached escape field.
  // Local threat detours never traverse the entire regional population.
  if(local&&!indices.some(i=>f.nodes[i].refuge))return null;
  const incoming=reverseContacts(f,true);
  for(const i of indices)distances[i]=distance(f.nodes[i],threat);
  const edge=(i,j)=>1+Math.max(0,2.4-distances[j])*5+Math.max(0,distances[i]-distances[j])*Math.max(0,4-distances[j])*3;
  for(const i of indices){
    if(f.nodes[i].refuge){costs[i]=Math.max(0,3.5-distances[i])*4;queue.push(i);}
  }
  while(queue.length){
    let best=0;for(let i=1;i<queue.length;i++)if(costs[queue[i]]<costs[queue[best]])best=i;
    const j=queue.splice(best,1)[0];if(done[j])continue;done[j]=1;
    // Once the current node is settled, every lower-cost next step has
    // already been settled as well; no need to traverse the entire region.
    if(j===f.node)break;
    for(const i of incoming[j]){if(done[i]||local&&!local[i])continue;const cost=costs[j]+edge(i,j);if(cost<costs[i]){costs[i]=cost;queue.push(i);}}
  }
  return Number.isFinite(costs[f.node])?{costs,edge}:null;
}
function route(f,threat,others,goal="cover",random=null){
  const here=f.nodes[f.node],steps=goal==="cover"?f.coverSteps:(f.habitatSteps?.[Math.max(0,habitatOf(here))]??stepsTo(f,p=>p===habitatHome(f)||distance(p,habitatHome(f))<.30));
  const alarmRoute=goal==="cover"&&threat?coverCosts(f,threat):null;
  let best=null,value=-Infinity;
  for(const l of f.links[f.node]){
    const p=f.nodes[l.to];if(steps[l.to]<0)continue;
    const crowded=others.some(o=>o!==f&&o.action.kind!=="hidden"&&distance(p,o.nodes[o.action.to])<.42);
    let score;
    if(alarmRoute){
      if(alarmRoute.costs[l.to]>=alarmRoute.costs[f.node])continue;
      score=-(alarmRoute.costs[l.to]+alarmRoute.edge(f.node,l.to))-(crowded?.2:0);
    }else{
      if(steps[l.to]>=steps[f.node])continue;
      score=-steps[l.to]*4-(crowded?4:0);
    }
    if(random)score+=random()*.08;
    if(score>value){best=l;value=score;}
  }
  return best;
}
export function advanceRabbits(state,layout=null,context=wildlifeDecisionContext(state)){
  const rabbits=context.animals("rabbit"),players=context.players,tick=state.tick;
  if(!players.length)return;
  const hour=context.hour,active=hour<10||hour>16&&hour<21;
  for(const f of rabbits){
    const a=f.action,complete=tick>=a.endTick,moving=isMoving(a.kind);
    if((moving||a.kind==="hide"||a.kind==="emerge")&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],nearest=closestPlayer(f,players,1.8),d=nearest?distance(here,nearest):Infinity,near=d<rabbitRules.awakeRange;
    if(!near&&!complete)continue;
    const sense=near?senseVisitors(f,players,rabbitRules,null,context):{},random=rngFor(state.seed,f),{threat:panic,watch,curious}=sense;
    if(a.kind==="hide"){
      f.calmUntil=tick+rabbitRules.hideSeconds*tickRate;
      if(random()<.75)requestRelocation(f,rabbits,random,nearest,context);
      begin(f,"hidden",f.node,tick,rabbitRules.hideSeconds);continue;
    }
    if(a.kind==="hidden"){
      if(!complete)continue;
      if(sense.refugeBusy){
        // A quiet observer can wait at cover, but sustained active
        // pursuit can provoke a different departure route.
        if(!panic||!players.some(p=>p.motion.position===panic&&context.visitor(p).speed>.25)||f.roamTarget==null||!relocationLink(f,rabbits,players,rabbitRules,panic)){f.calmUntil=tick+rabbitRules.hideSeconds*tickRate;continue;}
      }else if(tick<f.calmUntil)continue;
      f.calmUntil=0;begin(f,"emerge",f.node,tick,.55);continue;
    }
    if(f.roamTarget!=null&&a.kind!=="bound"){
      const l=relocationLink(f,rabbits,players,rabbitRules,panic);
      if(l){startMove(f,l,tick,"relocate");continue;}
    }
    if(panic)f.calmUntil=tick+rabbitRules.hideSeconds*tickRate;
    if(panic||f.calmUntil>tick||a.kind==="bound"){
      if(here.refuge){begin(f,"hide",f.node,tick,.35);continue;}
      const l=route(f,panic??nearest,rabbits);
      if(l){startMove(f,l,tick,"bound");continue;}
      f.calmUntil=0;begin(f,"alert",f.node,tick,.7,panic??nearest);continue;
    }
    if(a.kind==="relocate"){begin(f,"rest",f.node,tick,8+random()*8);continue;}
    if(a.kind==="emerge"||a.kind==="return"&&distance(here,habitatHome(f))>.35){
      const l=route(f,null,rabbits,"home");if(l){startMove(f,l,tick,"return");continue;}
    }
    if(!complete&&!watch)continue;
    if(!near||!watch&&!curious){
      if(complete&&random()<(!near?.44:.045)&&requestRelocation(f,rabbits,random,null,context)){
        const l=relocationLink(f,rabbits,players,rabbitRules);if(l){startMove(f,l,tick,"relocate");continue;}
      }
      if(!near){if(complete)begin(f,"rest",f.node,tick,12+random()*24);continue;}
    }
    if(watch){if(a.kind!=="alert"||complete)begin(f,"alert",f.node,tick,1.8+random()*.7,watch);continue;}
    if(!complete)continue;
    if(curious){
      const canApproach=curiosityStep(f,rabbits,curious,rabbitRules,(p,l)=>localContact(f,p)&&!p.covered&&p.grass&&quietLinkClear(f,l,players,rabbitRules)&&f.coverSteps[l.to]>=0);
      if(canApproach&&random()<.64){startMove(f,canApproach,tick,"hop");continue;}
      if(random()<.66){begin(f,"curious",f.node,tick,1.4+random()*1.6,curious);continue;}
    }
    if(!moving&&random()<(active?.72:.45)){
      const options=f.links[f.node].filter(l=>localContact(f,f.nodes[l.to])&&quietLinkClear(f,l,players,rabbitRules)&&f.coverSteps[l.to]>=0&&!f.nodes[l.to].covered&&f.nodes[l.to].grass&&distance(f.nodes[l.to],habitatHome(f))<2.7&&!rabbits.some(o=>o!==f&&distance(f.nodes[l.to],o.nodes[o.action.to])<.55));
      if(options.length){startMove(f,options[Math.floor(random()*options.length)],tick,"hop");continue;}
    }
    const roll=random(),kind=roll<(active?.37:.25)?"graze":roll<.65?"sniff":roll<.77?"survey":roll<.88?"groom":"rest";
    begin(f,kind,f.node,tick,kind==="groom"?2.2:kind==="survey"?2.8:kind==="sniff"?1.2+random()*.9:1.6+random()*(active?1.8:3.0));
  }
}
