// Small deterministic insect habitats, built from the same water and
// physical bank contacts that already support frogs. Only decisions are
// replicated; flight curves and wing movement are presentation.
import {waterAt,terrainHeight} from "../../environment/terrain.js";
import {indexHulls,around,nearbyHulls,sweptBounds,createSpatialIndex} from "../spatial.js";
import {hullContains} from "../collision.js";
import {bushRadius} from "../../environment/ecology.js";
import {randomStream} from "../../environment/generation.js";
import {clamp,lerp,smooth,angleDelta} from "../../math.js";
import {birdHabitat} from "./bird.js";
import {worldHour,tickRate} from "../day-clock.js";
import {begin,distance,rngFor,senseVisitors,quietLinkClear,stepsTo} from "./common.js";
import {appendHabitat,finalizeHabitats,habitatOf,localContact,relocationLink} from "./habitats.js";
export const dragonflyVariants=["azure","jade","amber"];
export const dragonflyRules=Object.freeze({count:8,decisionTicks:6,awakeRange:12,stillAlarm:.25,walkAlarm:.95,runAlarm:2.6,curiosityRange:0,curiosityStop:0,hearingHeight:2,heightWeight:.55});
const spacing=2.4;
const cache=new WeakMap(),dist3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function insectHabitat(layout){
  let h=cache.get(layout);if(h)return h;
  const hulls=indexHulls(layout.solidHulls),grass=createSpatialIndex(2),bushes=createSpatialIndex(3);
  for(const t of layout.grass?.tufts??[])if(t.rootY==null&&t.x>1&&t.x<26&&t.z>-18&&t.z<49)grass.set(t,t,around(t.x,t.z,.05));
  for(const b of layout.bushes??[])bushes.set(b,b,around(b.x,b.z,bushRadius(b)));
  h={hulls,grass,bushes,perches:birdHabitat(layout).perches};cache.set(layout,h);return h;
}
const floor=(x,z)=>Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity);
function valid(h,p){
  if(p.y<floor(p.x,p.z)-.01)return false;
  return !nearbyHulls(h.hulls,around(p.x,p.z,.12)).some(q=>q.id!==p.supportId&&p.y+.10>q.minY&&p.y-.035<q.maxY&&hullContains(q,p.x,p.z,.075))&&
    !h.bushes.query(around(p.x,p.z,.10)).some(b=>distance(p,b)<bushRadius(b)*.80&&p.y<terrainHeight(b.x,b.z)+.68);
}
export function dragonflyPath(a,b,edge,t){
  const u=smooth(clamp(t,0,1)),d=distance(a,b)||1,w=Math.sin(Math.PI*u);
  return {x:lerp(a.x,b.x,u)-(b.z-a.z)/d*(edge.bend??0)*w,y:lerp(a.y,b.y,u)+(edge.lift??.15)*w,z:lerp(a.z,b.z,u)+(b.x-a.x)/d*(edge.bend??0)*w};
}
export function dragonflyPathClear(h,a,b,edge){
  const solids=nearbyHulls(h.hulls,sweptBounds(a,b,.35)),n=Math.max(8,Math.ceil(dist3(a,b)/.17));
  for(let i=0;i<=n;i++){
    const t=i/n,p=dragonflyPath(a,b,edge,t),end=t<.18?a:t>.82?b:null;
    if(p.y<floor(p.x,p.z)-.007||solids.some(q=>q.id!==end?.supportId&&p.y+.085>q.minY&&p.y-.02<q.maxY&&hullContains(q,p.x,p.z,.085)))return false;
    if(h.bushes.query(around(p.x,p.z,.09)).some(q=>distance(p,q)<bushRadius(q)*.72&&p.y<terrainHeight(q.x,q.z)+.68))return false;
  }
  return true;
}
function link(h,a,b,limit=4.5){
  const d=dist3(a,b);if(d<.22||d>limit)return null;
  for(const lift of [.13,.38,.74,1.25])for(const bend of [0,.18,-.18]){
    const edge={kind:"flight",lift,bend};if(dragonflyPathClear(h,a,b,edge))return edge;
  }
  return null;
}
function bank(h,f,habitat){
  const origin=f.nodes[habitat.homeNode],nodes=[],links=[];
  function add(p){if(p&&nodes.length<22&&nodes.every(q=>dist3(q,p)>.24)&&valid(h,p))nodes.push(p);}
  const contacts=f.nodes.filter(p=>habitatOf(p)===habitat.id).sort((a,b)=>distance(a,origin)-distance(b,origin));
  const dry=contacts.filter(p=>!p.wet),wet=contacts.filter(p=>p.wet);
  // Lower shoreline hover points are physically within a frog's reach;
  // the rest of the graph is above water or higher up along the bank.
  for(const p of dry.slice(0,6)){
    const sign=p.x<origin.x?-1:1;
    add({...p,x:p.x+sign*.27,y:p.y+.22,z:p.z+.22,perched:false,supportId:p.supportId==="ground"?"air":p.supportId});
    add({...p,y:p.y+.71,perched:false,supportId:"air"});
  }
  for(const p of wet.slice(0,3))add({...p,y:floor(p.x,p.z)+.40,wet:false,perched:false,supportId:"air"});
  // Rest on the actual tops of the low props and one authored grass tuft.
  for(const p of dry.filter(p=>p.supportId!=="ground").slice(0,2))add({...p,y:p.y+.028,perched:true});
  for(const p of h.perches.filter(p=>p.branch!=null&&p.above<1.85&&distance(p,origin)<2.2).slice(0,2))add({...p,y:p.y+.025,perched:true});
  const grass=h.grass.query(around(origin.x,origin.z,2)).filter(t=>distance(t,origin)<2&&t.height>.17).sort((a,b)=>distance(a,origin)-distance(b,origin));
  for(const t of grass.slice(0,3))add({x:t.x,y:terrainHeight(t.x,t.z)+t.height*.87,z:t.z,supportId:"air",perched:true,wet:false});
  for(const p of dry.slice(0,3))add({...p,y:p.y+.035,perched:true});
  for(let i=0;i<nodes.length;i++)links.push([]);
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const e=link(h,nodes[i],nodes[j]);if(e){links[i].push({...e,to:j});links[j].push({...e,bend:-e.bend,to:i});}
  }
  const homeNode=nodes.findIndex((p,i)=>!p.perched&&links[i].length),steps=homeNode<0?[]:stepsTo({nodes,links},(_p,i)=>i===homeNode);
  if(homeNode<0||steps.filter(n=>n>=0).length<4)return null;
  for(let i=0;i<links.length;i++)links[i]=steps[i]>=0?links[i].filter(l=>steps[l.to]>=0):[];
  return {id:f.id+":"+habitat.id,home:origin,nodes,links,homeNode};
}
export function generateDragonflies(layout,existing){
  const h=insectHabitat(layout),random=randomStream((layout.seed^0x6dd1e2c3)>>>0),result={},frogs=Object.values(existing??{}).filter(f=>f.species==="frog");
  const banks=frogs.flatMap(f=>f.habitats.map(hab=>bank(h,f,hab)).filter(Boolean));
  for(let i=0;i<frogs.length;i++){
    const f=frogs[i],own=banks.filter(b=>b.id.startsWith(f.id+":"));if(!own.length)continue;
    const base=own[0],network={nodes:base.nodes.slice(),links:base.links.map(l=>l.slice()),homeNode:base.homeNode,home:base.nodes[base.homeNode]};
    const others=[...own.slice(1),...banks.filter(b=>!own.includes(b)).sort((a,b)=>distance(a.home,base.home)-distance(b.home,base.home))];
    for(const b of others.slice(0,5)){if(network.habitats?.length>=3)break;appendHabitat(network,b,(a,b)=>link(h,a,b,13));}
    finalizeHabitats(network);network.restSteps=stepsTo(network,p=>!!p.perched);
    const starts=network.nodes.map((p,n)=>({p,n})).filter(({p,n})=>!p.perched&&network.links[n].length&&habitatOf(p)===0);
    for(let j=0;j<2;j++){
      const id="dragonfly:"+f.id+":"+j,node=starts[(j*3+i)%starts.length].n,variant=dragonflyVariants[(i*2+j)%3],size=(.24+random()*.055)*.88;
      result[id]={id,species:"dragonfly",variant,size,...network,node,serial:0,yaw:random()*Math.PI*2,calmUntil:0,
        action:{kind:"hover",from:node,to:node,startTick:0,endTick:Math.round((1.3+random()*3)*tickRate)}};
    }
  }
  // Keep the same seeded banks, graph indices and IDs for existing saves.
  // Disperse the second insect of each bank to a real alternate habitat,
  // preferring empty stretches over spawning both beside the same frog.
  const insects=Object.values(result),placed=insects.filter(f=>f.id.endsWith(":0"));
  for(const f of insects.filter(f=>f.id.endsWith(":1"))){
    const options=f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.perched&&f.links[i].length&&habitatOf(p)!==0);
    const best=mostSpaced(options,placed,f);
    if(best){f.node=best.i;f.action.from=f.node;f.action.to=f.node;}
    placed.push(f);
  }
  return result;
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
function mostSpaced(options,others,f){
  let best=null,score=-Infinity;
  for(const option of options){const v=separation(option.p,others,f);if(!best||v>score){best=option;score=v;}}
  return best;
}
function disperse(f,others,rand,crowded,threat){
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
export const dragonflyTravel=k=>["dart","flight","relocate","escape"].includes(k);
export function dragonflySample(f,tick,out={}){
  const a=f.action,from=f.nodes[a.from],to=f.nodes[a.to],t=clamp((tick-a.startTick)/Math.max(1,a.endTick-a.startTick),0,1),moving=dragonflyTravel(a.kind);
  let p=from,pitch=0,roll=0,yaw=a.yawFrom==null?f.yaw:a.yawFrom+angleDelta(a.yawFrom,f.yaw)*smooth(t/.28);
  if(moving){
    const edge=f.links[a.from].find(l=>l.to===a.to)??{lift:.20,bend:0};p=dragonflyPath(from,to,edge,t);
    const u=dragonflyPath(from,to,edge,Math.max(0,t-.02)),v=dragonflyPath(from,to,edge,Math.min(1,t+.02)),tangent=Math.atan2(u.x-v.x,u.z-v.z);
    yaw+=angleDelta(yaw,tangent)*Math.sin(Math.PI*t);pitch=clamp(Math.atan2(v.y-u.y,Math.hypot(v.x-u.x,v.z-u.z))*.5,-.55,.55)*Math.sin(Math.PI*t);
    roll=(edge.bend??0)*1.4*Math.sin(Math.PI*t)+(a.kind==="escape"?.3:0)*Math.sin(Math.PI*2*t);
  }else if(a.kind==="hover"){const s=Math.sin(Math.PI*t);p={x:from.x+Math.sin(t*7)*.045*s,y:from.y+.025*Math.sin(t*12)*s,z:from.z+Math.cos(t*6)*.035*s};roll=.09*Math.sin(t*8)*s;}
  return Object.assign(out,{...p,t,motion:t,kind:a.kind,serial:f.serial,yaw,pitch,roll,opacity:a.kind==="absent"?0:a.kind==="emerge"?smooth(t):1,airborne:moving||a.kind==="hover",perched:!moving&&!!from.perched});
}
function travel(f,l,tick,kind){const d=dist3(f.nodes[f.node],f.nodes[l.to]);begin(f,kind,l.to,tick,kind==="escape"?.25+d*.21:kind==="dart"?.27+d*.22:kind==="relocate"?.44+d*.29:.48+d*.34);}
export function consumeDragonfly(state,f){
  if(!f||f.species!=="dragonfly"||f.action.kind==="absent")return false;
  f.node=f.action.to;f.roamTarget=null;
  begin(f,"absent",f.node,state.tick,95+rngFor(state.seed,f)()*70);return true;
}
const randForHunt=(state,f,g)=>rngFor(state.seed,{id:f.id+":hunt:"+g.id,serial:g.serial})();
export function advanceDragonflies(state){
  const animals=Object.values(state.wildlife??{}),insects=animals.filter(f=>f.species==="dragonfly"),hunters=animals.filter(f=>f.species==="frog"&&f.action.kind==="snap"&&f.hunt&&!f.hunt.tried),players=Object.values(state.players??{}).filter(p=>p.connected),tick=state.tick,hour=worldHour(tick),night=hour<7||hour>19;
  if(!players.length)return;
  for(const f of insects){
    const a=f.action,complete=tick>=a.endTick,moving=dragonflyTravel(a.kind),rand=rngFor(state.seed,f);
    if(a.kind==="absent"){
      if(!complete)continue;
      const options=f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.perched&&f.links[i].length&&habitatOf(p)!==habitatOf(f.nodes[f.node])&&players.every(v=>distance(v.motion.position,p)>5));
      const safe=options.length?options:f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>!p.perched&&f.links[i].length&&players.every(v=>distance(v.motion.position,p)>5));
      if(!safe.length){begin(f,"absent",f.node,tick,8);continue;}
      f.node=mostSpaced(safe,insects,f).i;begin(f,"emerge",f.node,tick,.6);continue;
    }
    if((moving||a.kind==="emerge")&&!complete)continue;
    if(moving)f.node=a.to;
    const here=f.nodes[f.node],near=players.some(p=>distance(p.motion.position,here)<dragonflyRules.awakeRange);
    if(!near&&!complete)continue;
    const threat=near?senseVisitors(f,players,dragonflyRules).threat:null;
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
    if(!night&&f.roamTarget==null&&(crowded||rand()<(a.kind==="escape"?.55:!near?.35:.08)))disperse(f,insects,rand,crowded,threat);
    if(!night&&f.roamTarget!=null){const l=relocationLink(f,insects,players,dragonflyRules);if(l){travel(f,l,tick,"relocate");continue;}}
    if(night&&here.perched){begin(f,"perch",f.node,tick,22+rand()*20);continue;}
    if(!night&&moving&&!here.perched&&rand()<.65){begin(f,"hover",f.node,tick,.9+rand()*2.8);continue;}
    if(!night&&here.perched&&rand()<.36){begin(f,"perch",f.node,tick,3+rand()*5);continue;}
    const steps=night?f.restSteps:null;
    let best=null,value=-Infinity;
    for(const l of f.links[f.node]){
      const p=f.nodes[l.to];if(!quietLinkClear(f,l,players,dragonflyRules)||!localContact(f,p)||insects.some(o=>o!==f&&o.action.kind!=="absent"&&dist3(p,o.nodes[o.action.to])<.23))continue;
      if(night&&(steps[l.to]<0||steps[l.to]>=steps[f.node]))continue;
      const v=rand()*1.7+(night?-steps[l.to]*4:p.perched?.2:1.2)-dist3(p,here)*.12+(night?0:Math.min(separation(p,insects,f),spacing)*.8);if(v>value){best=l;value=v;}
    }
    if(best){travel(f,best,tick,!night&&rand()<.52?"dart":"flight");continue;}
    begin(f,here.perched?"perch":"hover",f.node,tick,near?1.2+rand()*2:10+rand()*12);
  }
}
