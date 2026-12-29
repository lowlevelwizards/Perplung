// Shared compact habitat graph: existing species validate movement and
// surface contacts. Only generation searches for paths; runtime follows
// cached routes between the same physical contacts as normal locomotion.
import {tickRate} from "../day-clock.js";
import {distance,stepsTo,reverseContacts,quietLinkClear,visitorSpeed} from "./common.js";

// Prefer a spread of real habitats with seeded variation, not a fixed camp
// encounter or a maximum-distance race to the boundary.
export function spreadScore(point,occupied,roll,spacing=15){
  const gap=occupied.length?Math.min(spacing,...occupied.map(p=>distance(p,point))):0;
  return gap+roll*spacing*.55;
}
export const habitatOf=p=>p.habitat??0;
export const localContact=(f,p)=>habitatOf(p)===habitatOf(f.nodes[f.node]);
export const habitatHome=f=>f.nodes[f.habitats?.find(h=>h.id===habitatOf(f.nodes[f.node]))?.homeNode??f.homeNode??0]??f.home;
export function habitatBank(f){
  return {id:f.id,home:f.home,homeNode:f.homeNode??0,nodes:f.nodes.slice(),links:f.links.map(l=>l.slice())};
}
// Use canonical positive zero for straight paths so live graphs and
// JSON checkpoints have identical numeric state after restoration.
export function reverseLink(l,to){return {...l,to,...(l.bend==null?{}:{bend:0-l.bend}),...(l.flutter==null?{}:{flutter:0-l.flutter})};}
// Bounded A* over a tiny lattice only when two authentic habitat graphs
// do not already touch. All points and both directions are checked.
function bridgePath(a,b,pointAt,edge,stride,maxExpanded=100,maxDistance=12){
  const direct=edge(a,b);if(direct&&edge(b,a))return {points:[],edges:[direct]};
  if(!pointAt||distance(a,b)>maxDistance)return null;
  const root={p:a,i:0,j:0,g:0,from:null,key:"0:0"},open=[root],seen=new Map([["0:0",root]]),contacts=new Map([["0:0",a]]),checks=new Map();
  function checked(from,to,fromKey,toKey){
    const key=fromKey+">"+toKey;
    if(checks.has(key))return checks.get(key);
    const forward=edge(from,to),reverse=forward?edge(to,from):null;
    const result=forward&&reverse?forward:null;
    checks.set(key,result);
    // A failed first direction also proves the opposite pair unusable.
    checks.set(toKey+">"+fromKey,forward&&reverse?reverse:null);
    return result;
  }
  const goal=r=>checked(r.p,b,r.key,"goal");
  for(let count=0;open.length&&count<maxExpanded;count++){
    let best=0;for(let i=1;i<open.length;i++)if(open[i].g+distance(open[i].p,b)<open[best].g+distance(open[best].p,b))best=i;
    const r=open.splice(best,1)[0];if(r.done){count--;continue;}r.done=true;
    const last=goal(r);
    if(last){const points=[],edges=[last];for(let q=r;q.from;q=q.from){points.unshift(q.p);edges.unshift(q.edge);}return {points,edges};}
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const i=r.i+dx,j=r.j+dz,key=i+":"+j,g=r.g+Math.hypot(dx,dz)*stride,old=seen.get(key);
      if(g+distance({x:a.x+i*stride,z:a.z+j*stride},b)>distance(a,b)*1.8+2.5||old&&old.g<=g)continue;
      if(!contacts.has(key))contacts.set(key,pointAt(a.x+i*stride,a.z+j*stride));
      const p=contacts.get(key);if(!p)continue;
      const l=checked(r.p,p,r.key,key);if(!l)continue;
      const next={p,i,j,g,from:r,edge:l,key};seen.set(key,next);open.push(next);
    }
  }
  return null;
}
// Only the original nearest 12/32 candidate pairs ever get validated.
// Keep that exact stable prefix rather than allocate and sort the entire
// cross product of two banks on every prospective bridge.
function nearestContactPairs(a,b,source,target,range,limit,inclusive=false){
  const best=[];
  for(const i of source)for(const j of target){
    const d=distance(a[i],b[j]);
    if(d<=.20||(inclusive?d>range:d>=range)||best.length===limit&&d>=best.at(-1).d)continue;
    let k=best.length;while(k&&best[k-1].d>d)k--;
    best.splice(k,0,{i,j,d});if(best.length>limit)best.pop();
  }
  return best;
}
export function appendHabitat(f,bank,edge,pointAt=null,stride=.8){
  if(f.nodes.length+bank.nodes.length+25>245)return false;
  // Closest usable pairs, preferring a single valid physical crossing.
  const bankSteps=stepsTo(bank,(_p,i)=>i===bank.homeNode),
    sourceSteps=stepsTo(f,(_p,i)=>(f.habitats??[{homeNode:f.homeNode??0}]).some(h=>i===h.homeNode));
  const source=f.nodes.map((_,i)=>i).filter(i=>f.links[i].length&&sourceSteps[i]>=0&&habitatOf(f.nodes[i])>=0),
    target=bank.nodes.map((_,i)=>i).filter(i=>bank.links[i].length&&bankSteps[i]>=0),
    pairs=nearestContactPairs(f.nodes,bank.nodes,source,target,12,32,true);
  let found=null;
  for(const pair of pairs.slice(0,32)){
    const a=f.nodes[pair.i],b=bank.nodes[pair.j],l=edge(a,b);
    if(l&&edge(b,a)){found={...pair,points:[],edges:[l]};break;}
  }
  if(!found&&pointAt)for(const pair of pairs.slice(0,4)){
    const path=bridgePath(f.nodes[pair.i],bank.nodes[pair.j],pointAt,edge,stride);
    if(path){found={...pair,...path};break;}
  }
  if(!found||f.nodes.length+bank.nodes.length+found.points.length>=250)return false;
  f.habitats??=[{id:0,homeNode:f.homeNode??0}];
  const id=f.habitats.length,offset=f.nodes.length;
  for(const p of bank.nodes)f.nodes.push({...p,habitat:id});
  for(const ls of bank.links)f.links.push(ls.map(l=>({...l,to:l.to+offset})));
  f.habitats.push({id,homeNode:offset+bank.homeNode});
  let from=found.i;
  for(let i=0;i<=found.points.length;i++){
    const to=i===found.points.length?offset+found.j:f.nodes.length;
    if(i<found.points.length){f.nodes.push({...found.points[i],habitat:-1});f.links.push([]);}
    const l=found.edges[i];
    f.links[from].push({...l,to});f.links[to].push(reverseLink(l,from));from=to;
  }
  return true;
}
export function finalizeHabitats(f){
  f.habitats??=[{id:0,homeNode:f.homeNode??0}];f.roamTarget??=null;
  // One cached distance field per real destination, no runtime routing
  // searches when changing area or crossing a bridge.
  f.habitatSteps=f.habitats.map(h=>stepsTo(f,(_p,i)=>i===h.homeNode));
  return f;
}
export function alternateHabitats(f,banks,edge,pointAt=null,stride=.8,maxRange=20){
  const candidates=banks.filter(b=>b.id!==f.id&&distance(b.home,f.home)>4.5&&distance(b.home,f.home)<=maxRange)
    .sort((a,b)=>Math.abs(distance(a.home,f.home)-9)-Math.abs(distance(b.home,f.home)-9));
  for(const bank of candidates.slice(0,5)){
    if(f.habitats?.length>=3)break;
    if(f.habitats?.some(h=>distance(f.nodes[h.homeNode],bank.home)<4.5))continue;
    // Only one bounded lattice search per alternative after the first
    // success. Further areas must already have a validated direct join.
    appendHabitat(f,bank,edge,(f.habitats?.length??1)<2?pointAt:null,stride);
  }
  return finalizeHabitats(f);
}
export function chooseHabitat(f,others,random,threat=null,context=null,crowded=false){
  if(f.livingHabitat){
    const here=f.nodes[f.node],current=habitatOf(here),hour=context?.hour??12,players=context?.players??[];
    if(!threat&&!crowded&&(context?.tick??0)<(f.settledUntil??0))return null;
    let best=null,score=-Infinity;
    for(const h of f.habitats){
      const steps=f.habitatSteps[h.id][f.node];if(h.id===current||steps<1)continue;
      const p=f.nodes[h.homeNode],d=distance(p,here);if(d<3.5)continue;
      if(threat&&distance(p,threat)<distance(here,threat)+3)continue;
      let occupants=0;
      for(const o of others)if(o!==f&&o.action.kind!=="absent"){
        const q=o.nodes[o.habitats[o.roamTarget]?.homeNode??o.action.to];
        if(distance(p,q)<4.2)occupants++;
      }
      const disturbance=players.reduce((v,a)=>Math.max(v,Math.max(0,9-distance(p,a.motion.position))*((context?.visitor?.(a)?.speed??visitorSpeed(a.motion))>1?1.1:.4)),0);
      const q=h.quality??{},night=hour<6.5||hour>18.5,demand=threat?20:10+random()*10;
      const habitatValue=f.species==="frog"?(q.wet??0)*(night?3:1.4):f.species==="rabbit"?(q.cover??0)*(night?3:1.5):
        f.species==="bird"?f.variant==="blueTit"?(q.branch??0)*3:f.variant==="blackbird"?(q.litter??0)*4:0:(q.cover??0)*(night?3:1);
      const v=4+habitatValue+random()*5-Math.abs(d-demand)*.14-steps*.045-occupants*4-disturbance-(h.id===f.lastHabitat?3.5:0)+(threat?Math.min(20,distance(p,threat))*.45:0);
      if(v>score){score=v;best=h.id;}
    }
    return best;
  }
  const here=f.nodes[f.node],current=habitatOf(here);
  let best=null,score=-Infinity;
  for(const h of f.habitats??[]){
    if(h.id===current||f.habitatSteps[h.id][f.node]<1)continue;
    const p=f.nodes[h.homeNode],occupied=others.some(o=>o!==f&&distance(p,o.nodes[o.action.to])<1.8);
    if(threat&&distance(p,threat)<distance(here,threat)+1.8)continue;
    const value=random()*3+(threat?distance(p,threat)*.6:0)-(occupied?3:0);
    if(value>score){best=h.id;score=value;}
  }
  return best;
}
export function relocationLink(f,others,players,rules,threat=null){
  const target=f.roamTarget;if(target==null||target<0)return null;
  if(f.node===f.habitats?.[target]?.homeNode){f.roamTarget=null;if(f.livingHabitat)f.settledUntil=(f.action.endTick??0)+tickRate*(f.species==="rabbit"?22:f.species==="frog"?18:12);return null;}
  const steps=f.habitatSteps?.[target];if(!steps||steps[f.node]<=0){f.roamTarget=null;return null;}
  let best=null,value=-Infinity;
  for(const l of f.links[f.node]){
    if(steps[l.to]<0||steps[l.to]>=steps[f.node]||!quietLinkClear(f,l,players,rules))continue;
    const p=f.nodes[l.to],crowd=others.some(o=>o!==f&&distance(p,o.nodes[o.action.to])<.45);
    const score=-steps[l.to]*5-(crowd?3:0)+(threat?distance(p,threat)*.5:0);
    if(score>value){best=l;value=score;}
  }
  if(!best&&habitatOf(f.nodes[f.node])>=0)f.roamTarget=null;
  return best;
}
export function requestRelocation(f,others,random,threat=null,context=null,crowded=false){
  if(f.roamTarget!=null)return true;
  const target=chooseHabitat(f,others,random,threat,context,crowded);
  if(target==null)return false;if(f.livingHabitat){const from=habitatOf(f.nodes[f.node]);f.lastHabitat=from>=0?from:null;}f.roamTarget=target;return true;
}

// Assemble existing validated local habitats into shared connected
// populations. Equal bank/contact facts are stored once, and only actual
// disconnected neighboring networks need a bounded bridge search.
// Unconnected terrain remains separate, never linked by a teleport.
export function connectPopulation(residents,extraBanks,{edge,pointAt=null,stride=.8,range=22,bridgeLimit=24,rest=null}){
  if(!residents.length)return residents;
  const nodes=[],links=[],banks=[],bankByKey=new Map(),nodeByKey=new Map(),maps=new Map();
  const coord=p=>[p.x,p.y,p.z,p.supportId,p.branch??"",!!p.wet,!!p.perched,!!p.refuge].join("|");
  function addGraph(f,isExtra=false){
    const areas=f.habitats??[{id:0,homeNode:f.homeNode??0}],areaMap=new Map();
    for(const a of areas){
      const p=f.nodes[a.homeNode],key=coord(p);
      let bank=bankByKey.get(key);
      if(!bank){bank={id:banks.length,homeNode:-1,members:[]};banks.push(bank);bankByKey.set(key,bank);}
      areaMap.set(a.id,bank);
    }
    const mapping=f.nodes.map(p=>{
      const b=areaMap.get(isExtra?0:habitatOf(p)),area=b?.id??-1,key=area+":"+coord(p);
      let n=nodeByKey.get(key);
      if(n==null){n=nodes.length;nodeByKey.set(key,n);nodes.push({...p,habitat:area});links.push([]);b?.members.push(n);}
      else if(p.hang&&!nodes[n].hang||p.litter&&!nodes[n].litter)nodes[n]={...nodes[n],...(p.hang?{hang:p.hang}:{}),...(p.litter?{litter:p.litter}:{})};
      return n;
    });
    for(const a of areas){const b=areaMap.get(a.id);if(b.homeNode<0)b.homeNode=mapping[a.homeNode];}
    for(let i=0;i<f.links.length;i++)for(const l of f.links[i]){
      const from=mapping[i],to=mapping[l.to];if(from!==to&&!links[from].some(e=>e.to===to))links[from].push({...l,to});
    }
    if(!isExtra)maps.set(f,mapping);
  }
  for(const f of residents)addGraph(f);
  for(const bank of extraBanks)addGraph(bank,true);
  const parent=nodes.map((_,i)=>i);
  function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
  function unite(a,b){a=root(a);b=root(b);if(a!==b)parent[b]=a;}
  for(let i=0;i<links.length;i++)for(const l of links[i])unite(i,l.to);
  const pairs=[];
  for(let i=0;i<banks.length;i++)for(let j=i+1;j<banks.length;j++){
    const a=banks[i],b=banks[j],d=distance(nodes[a.homeNode],nodes[b.homeNode]);
    if(d<range)pairs.push({a,b,d});
  }
  pairs.sort((a,b)=>a.d-b.d||a.a.id-b.a.id||a.b.id-b.b.id);
  let searches=0;
  for(const {a,b} of pairs){
    if(root(a.homeNode)===root(b.homeNode))continue;
    if(searches++>=bridgeLimit)break;
    const aRoot=root(a.homeNode),bRoot=root(b.homeNode),
      source=a.members.filter(i=>links[i].length&&root(i)===aRoot),
      target=b.members.filter(i=>links[i].length&&root(i)===bRoot),
      contacts=nearestContactPairs(nodes,nodes,source,target,range,12);
    let route=null;
    for(const p of contacts.slice(0,12)){
      const l=edge(nodes[p.i],nodes[p.j]);if(l&&edge(nodes[p.j],nodes[p.i])){route={...p,points:[],edges:[l]};break;}
    }
    if(!route&&pointAt)for(const p of contacts.slice(0,3)){
      const path=bridgePath(nodes[p.i],nodes[p.j],pointAt,edge,stride,180,range);
      if(path){route={...p,...path};break;}
    }
    if(!route)continue;
    let from=route.i;
    for(let i=0;i<route.edges.length;i++){
      const to=i===route.points.length?route.j:nodes.length;
      if(i<route.points.length){nodes.push({...route.points[i],habitat:-1});links.push([]);parent.push(to);}
      const l=route.edges[i];links[from].push({...l,to});links[to].push(reverseLink(l,from));unite(from,to);from=to;
    }
  }
  // Cache one immutable graph and one distance field per destination in
  // each actual connected component. Per resident only decisions differ.
  const components=new Map(),residentRoots=new Set(residents.map(f=>root(maps.get(f)[f.node])));
  for(let i=0;i<nodes.length;i++){
    const r=root(i);if(!residentRoots.has(r))continue;
    let c=components.get(r);if(!c){c={vertices:[],mapping:new Map(),areas:new Map(),habitats:[]};components.set(r,c);}
    c.mapping.set(i,c.vertices.length);c.vertices.push(i);
  }
  for(const b of banks){
    const c=components.get(root(b.homeNode));if(!c)continue;
    const id=c.habitats.length,homeNode=c.mapping.get(b.homeNode);c.areas.set(b.id,id);
    const local=b.members.filter(i=>c.mapping.has(i)).map(i=>nodes[i]);
    c.habitats.push({id,homeNode,quality:{wet:local.filter(p=>p.wet).length/local.length,cover:local.filter(p=>p.refuge||p.covered||p.sheltered).length/local.length,branch:local.filter(p=>p.branch!=null).length/local.length,litter:local.filter(p=>p.litter).length/local.length}});
  }
  for(const c of components.values()){
    c.nodes=c.vertices.map(i=>({...nodes[i],habitat:c.areas.get(nodes[i].habitat)??-1}));
    c.links=c.vertices.map(i=>links[i].filter(l=>c.mapping.has(l.to)).map(l=>({...l,to:c.mapping.get(l.to)})));
    reverseContacts(c,true);
    c.habitatSteps=c.habitats.map(h=>stepsTo(c,(_p,i)=>i===h.homeNode));
    if(rest)c.restSteps=rest(c);
  }
  for(const f of residents){
    const old=maps.get(f),c=components.get(root(old[f.node])),remap=i=>c.mapping.get(old[i]);
    const home=remap(f.homeNode??0),node=remap(f.node),act={...f.action,from:remap(f.action.from),to:remap(f.action.to)};
    if(f.roostNode!=null){f.roostNode=remap(f.roostNode);if(f.nest)f.nest={...f.nest,node:remap(f.nest.node)};}
    for(const k of ["groundNodes","airNodes"])if(f[k])f[k]=f[k].map(remap).filter(i=>i!=null);
    Object.assign(f,{nodes:c.nodes,links:c.links,habitats:c.habitats,habitatSteps:c.habitatSteps,homeNode:home,node,action:act,livingHabitat:true,lastHabitat:null,settledUntil:0});
    if(f.species==="frog")f.waterSteps=c.restSteps;
    else if(f.species==="rabbit")f.coverSteps=c.restSteps;
    else if(f.species==="bird")f.roostSteps=stepsTo(f,(_p,i)=>i===f.roostNode);
    else f.restSteps=c.restSteps;
  }
  return residents;
}
