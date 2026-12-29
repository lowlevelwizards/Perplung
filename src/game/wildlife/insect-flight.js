// Shared physical flight contacts, flight curves, spacing, and insect decisions.
import {waterAt,terrainHeight} from "../../environment/terrain.js";
import {indexHulls,around,nearbyHulls,sweptBounds,createSpatialIndex} from "../spatial.js";
import {hullContains} from "../collision.js";
import {bushRadius} from "../../environment/ecology.js";
import {clamp,lerp,smooth,angleDelta} from "../../math.js";
import {birdHabitat} from "./bird.js";
import {worldHour,tickRate} from "../day-clock.js";
import {begin,distance,rngFor,senseVisitors,quietLinkClear,stepsTo} from "./common.js";
import {habitatOf,localContact,relocationLink} from "./habitats.js";
const defaultSpacing=2.4;
const cache=new WeakMap();
export const dist3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function insectHabitat(layout){
  let h=cache.get(layout);if(h)return h;
  const hulls=indexHulls(layout.solidHulls),grass=createSpatialIndex(2),bushes=createSpatialIndex(3);
  for(const t of layout.grass?.tufts??[])if(t.rootY==null&&t.x>1&&t.x<26&&t.z>-18&&t.z<49)grass.set(t,t,around(t.x,t.z,.05));
  for(const b of layout.bushes??[])bushes.set(b,b,around(b.x,b.z,bushRadius(b)));
  h={hulls,grass,bushes,perches:birdHabitat(layout).perches};cache.set(layout,h);return h;
}
const floor=(x,z)=>Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity);
export function validInsectContact(h,p){
  if(p.y<floor(p.x,p.z)-.01)return false;
  return !nearbyHulls(h.hulls,around(p.x,p.z,.12)).some(q=>q.id!==p.supportId&&p.y+.10>q.minY&&p.y-.035<q.maxY&&hullContains(q,p.x,p.z,.075))&&
    !h.bushes.query(around(p.x,p.z,.10)).some(b=>distance(p,b)<bushRadius(b)*.80&&p.y<terrainHeight(b.x,b.z)+.68);
}
export function insectPath(a,b,edge,t){
  const u=smooth(clamp(t,0,1)),d=distance(a,b)||1,w=Math.sin(Math.PI*u);
  const sideways=(edge.bend??0)*w+(edge.flutter??0)*Math.sin(3*Math.PI*u)*w;
  const rise=(edge.lift??.15)*w+(edge.flutterLift??0)*Math.sin(5*Math.PI*u)*w;
  return {x:lerp(a.x,b.x,u)-(b.z-a.z)/d*sideways,y:lerp(a.y,b.y,u)+rise,z:lerp(a.z,b.z,u)+(b.x-a.x)/d*sideways};
}
export function insectPathClear(h,a,b,edge){
  const solids=nearbyHulls(h.hulls,sweptBounds(a,b,.35+(edge.flutter==null?0:Math.abs(edge.bend)+Math.abs(edge.flutter)))),n=Math.max(8,Math.ceil(dist3(a,b)/.17));
  for(let i=0;i<=n;i++){
    const t=i/n,p=insectPath(a,b,edge,t),end=t<.18?a:t>.82?b:null;
    if(p.y<floor(p.x,p.z)-.007||solids.some(q=>q.id!==end?.supportId&&p.y+.085>q.minY&&p.y-.02<q.maxY&&hullContains(q,p.x,p.z,.085)))return false;
    if(h.bushes.query(around(p.x,p.z,.09)).some(q=>distance(p,q)<bushRadius(q)*.72&&p.y<terrainHeight(q.x,q.z)+.68))return false;
  }
  return true;
}
export function insectLink(h,a,b,limit=4.5,butterfly=false){
  const d=dist3(a,b);if(d<.22||d>limit)return null;
  for(const lift of butterfly?[.24,.48,.85,1.3]:[.13,.38,.74,1.25])for(const bend of butterfly?[.24,-.24,0]:[0,.18,-.18]){
    const edge={kind:"flight",lift,bend,...(butterfly?{flutter:(bend<0?-1:1)*.085,flutterLift:.09}:{})};if(insectPathClear(h,a,b,edge))return edge;
  }
  return null;
}
export function insectBank(h,id,origin,nodes,makeLink){
  const links=nodes.map(()=>[]);
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const e=makeLink(h,nodes[i],nodes[j]);if(e){links[i].push({...e,to:j});links[j].push({...e,bend:-e.bend,...(e.flutter!=null?{flutter:-e.flutter}:{}),to:i});}
  }
  const homeNode=nodes.findIndex((p,i)=>!p.perched&&links[i].length),steps=homeNode<0?[]:stepsTo({nodes,links},(_p,i)=>i===homeNode);
  if(homeNode<0||steps.filter(n=>n>=0).length<4)return null;
  for(let i=0;i<links.length;i++)links[i]=steps[i]>=0?links[i].filter(l=>steps[l.to]>=0):[];
  return {id,home:origin,nodes,links,homeNode};
}
function separation(p,others,f){
  let nearest=Infinity;
  for(const o of others)if(o!==f&&o.action.kind!=="absent"){
    nearest=Math.min(nearest,distance(p,o.nodes[o.action.to]));
    // A distant insect already travelling to this bank also reserves space.
    const destination=o.habitats[o.roamTarget]?.homeNode;
    if(destination!=null)nearest=Math.min(nearest,distance(p,o.nodes[destination]));
  }
  return nearest;
}
export function mostSpaced(options,others,f){
  let best=null,score=-Infinity;
  for(const option of options){const v=separation(option.p,others,f);if(!best||v>score){best=option;score=v;}}
  return best;
}
function disperse(f,others,rand,crowded,threat,spacing){
  const here=f.nodes[f.node],current=habitatOf(here);
  let best=null,value=-Infinity;
  for(const h of f.habitats){
    if(h.id===current||f.habitatSteps[h.id][f.node]<1)continue;
    const p=f.nodes[h.homeNode],gap=separation(p,others,f);
    if(crowded&&gap<spacing||threat&&distance(p,threat)<distance(here,threat)+1.8)continue;
    const score=Math.min(gap,spacing*2)*2+rand()*1.5+(threat?distance(p,threat)*.6:0);
    if(score>value){best=h.id;value=score;}
  }
  if(best!=null)f.roamTarget=best;
}
export const insectTravel=k=>["dart","flight","relocate","escape"].includes(k);
export function insectSample(f,tick,out={}){
  const a=f.action,from=f.nodes[a.from],to=f.nodes[a.to],t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1),moving=insectTravel(a.kind);
  let p=from,pitch=0,roll=0,yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(t/.28);
  if(moving){
    const edge=f.links[a.from].find(l=>l.to===a.to)??{lift:.20,bend:0};p=insectPath(from,to,edge,t);
    const u=insectPath(from,to,edge,Math.max(0,t-.02)),v=insectPath(from,to,edge,Math.min(1,t+.02)),tangent=Math.atan2(u.x-v.x,u.z-v.z);
    yaw+=angleDelta(yaw,tangent)*Math.sin(Math.PI*t);pitch=clamp(Math.atan2(v.y-u.y,Math.hypot(v.x-u.x,v.z-u.z))*.5,-.55,.55)*Math.sin(Math.PI*t);
    roll=(edge.bend??0)*1.4*Math.sin(Math.PI*t)+(a.kind==="escape"?.3:0)*Math.sin(Math.PI*2*t);
    if(f.species==="butterfly"||f.species==="firefly")roll+=.16*Math.sin(t*Math.PI*4)*Math.sin(t*Math.PI);
  }else if(a.kind==="hover"){const s=Math.sin(Math.PI*t);p={x:from.x+Math.sin(t*7)*.045*s,y:from.y+.025*Math.sin(t*12)*s,z:from.z+Math.cos(t*6)*.035*s};roll=.09*Math.sin(t*8)*s;}
  return Object.assign(out,{...p,t,motion:t,kind:a.kind,serial:f.serial,yaw,pitch,roll,opacity:a.kind==="absent"?0:a.kind==="emerge"?smooth(t):1,airborne:moving||a.kind==="hover",perched:!moving&&!!from.perched});
}
function travel(f,l,tick,kind){
  const d=dist3(f.nodes[f.node],f.nodes[l.to]),base=kind==="escape"?.25+d*.21:kind==="dart"?.27+d*.22:kind==="relocate"?.44+d*.29:.48+d*.34;
  begin(f,kind,l.to,tick,base*(f.species==="firefly"?(kind==="escape"?1.7:3.5):f.species==="butterfly"?(kind==="escape"?1.5:2.35):1));
}
export const isFlyingInsect=f=>f?.species==="dragonfly"||f?.species==="butterfly"||f?.species==="firefly";
export function consumeInsect(state,f){
  if(!isFlyingInsect(f)||f.action.kind==="absent")return false;
  f.node=f.action.to;f.roamTarget=null;
  begin(f,"absent",f.node,state.tick,95+rngFor(state.seed,f)()*70);return true;
}
// Dusk activity is a shared clock, not a client-side particle timer.
// Daylight resting fireflies never become prey while hidden in foliage.
export function fireflyActivity(hour){
  return hour>=17.8?smooth((hour-17.8)/1.4):hour<=6.3?1-smooth((hour-4.8)/1.5):0;
}
export const activeInsect=(f,tick)=>f.species!=="firefly"||fireflyActivity(worldHour(tick))>.12;
function restTime(species,hour){
  if(species==="firefly")return fireflyActivity(hour)<=.12;
  return hour<(species==="butterfly"?7.6:7)||hour>(species==="butterfly"?18.4:19);
}
const randForHunt=(state,f,g)=>rngFor(state.seed,{id:f.id+":hunt:"+g.id,serial:g.serial})();
export function advanceInsects(state,species,rules){
  const butterfly=species==="butterfly",firefly=species==="firefly",spacing=rules.spacing??defaultSpacing;
  const animals=Object.values(state.wildlife??{}),insects=animals.filter(f=>f.species===species),hunters=animals.filter(f=>f.species==="frog"&&f.action.kind==="snap"&&f.hunt&&!f.hunt.tried),players=Object.values(state.players??{}).filter(p=>p.connected),tick=state.tick,hour=worldHour(tick),resting=restTime(species,hour);
  if(!players.length)return;
  for(const f of insects){
    const a=f.action,moving=insectTravel(a.kind),complete=tick>=a.endTick||firefly&&!resting&&a.kind==="perch"&&restTime(species,worldHour(a.startTick)),rand=rngFor(state.seed,f);
    if(a.kind==="absent"){
      if(!complete||firefly&&resting)continue;
      const options=f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.perched&&f.links[i].length&&habitatOf(p)!==habitatOf(f.nodes[f.node])&&players.every(v=>distance(v.motion.position,p)>5));
      const safe=options.length?options:f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.perched&&f.links[i].length&&players.every(v=>distance(v.motion.position,p)>5));
      if(!safe.length){begin(f,"absent",f.node,tick,8);continue;}
      f.node=mostSpaced(safe,insects,f).i;begin(f,"emerge",f.node,tick,.6);continue;
    }
    if((moving||a.kind==="emerge"||firefly&&resting&&a.kind==="perch")&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],near=players.some(p=>distance(p.motion.position,here)<rules.awakeRange);
    if(!near&&!complete)continue;
    const threat=near&&!(firefly&&resting)?senseVisitors(f,players,rules).threat:null;
    if(threat){
      f.calmUntil=tick+tickRate*3;f.roamTarget=null;
      const candidates=f.links[f.node].filter(l=>distance(f.nodes[l.to],threat)>distance(here,threat)+.1);
      candidates.sort((a,b)=>distance(f.nodes[b.to],threat)-distance(f.nodes[a.to],threat));
      if(candidates.length){travel(f,candidates[0],tick,"escape");continue;}
    }
    // Detect the frog's committed windup. Some insects can actually
    // dart out of reach before the tongue arrives; others stay too long.
    const hunter=hunters.find(g=>g.hunt.id===f.id&&tick>=g.action.startTick+6&&tick<g.hunt.strikeTick);
    if(hunter&&randForHunt(state,f,hunter)<(a.kind==="perch"?.18:.30)){
      const p=hunter.nodes[hunter.node],moves=f.links[f.node].filter(l=>distance(f.nodes[l.to],p)>distance(here,p)+.35);
      moves.sort((a,b)=>distance(f.nodes[b.to],p)-distance(f.nodes[a.to],p));
      if(moves.length){f.calmUntil=tick+tickRate*2;travel(f,moves[0],tick,"escape");continue;}
    }
    if(!complete)continue;
    const crowded=separation(here,insects,f)<spacing;
    if(!resting&&f.roamTarget==null&&(crowded||rand()<(a.kind==="escape"?.55:!near?.35:.08)))disperse(f,insects,rand,crowded,threat,spacing);
    if(!resting&&f.roamTarget!=null){const l=relocationLink(f,insects,players,rules);if(l){travel(f,l,tick,"relocate");continue;}}
    if(resting&&here.perched&&(!(butterfly||firefly)||here.sheltered||f.restSteps[f.node]===0)){begin(f,"perch",f.node,tick,firefly?8+rand()*6:22+rand()*20);continue;}
    if(!resting&&moving&&!here.perched&&rand()<(butterfly?.22:firefly?.72:.65)){begin(f,"hover",f.node,tick,.9+rand()*2.8);continue;}
    if(!resting&&here.perched&&rand()<(butterfly?.62:firefly?.20:.36)){begin(f,"perch",f.node,tick,(butterfly?5:3)+rand()*5);continue;}
    const steps=resting?f.restSteps:null;
    let best=null,value=-Infinity;
    for(const l of f.links[f.node]){
      const p=f.nodes[l.to];if(!quietLinkClear(f,l,players,rules)||!localContact(f,p)||insects.some(o=>o!==f&&o.action.kind!=="absent"&&dist3(p,o.nodes[o.action.to])<.23))continue;
      if(resting&&(steps[l.to]<0||steps[l.to]>=steps[f.node]))continue;
      const v=rand()*1.7+(resting?-steps[l.to]*4:p.perched?(butterfly?1.3:.2):1.2)-dist3(p,here)*.12+(resting?0:Math.min(separation(p,insects,f),spacing)*.8);if(v>value){best=l;value=v;}
    }
    if(best){travel(f,best,tick,!resting&&!butterfly&&!firefly&&rand()<.52?"dart":"flight");continue;}
    begin(f,here.perched?"perch":"hover",f.node,tick,near?1.2+rand()*2:10+rand()*12);
  }
}
