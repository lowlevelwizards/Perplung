// Shared compact habitat graph: existing species validate movement and
// surface contacts. Only generation searches for paths; runtime follows
// cached routes between the same physical contacts as normal locomotion.
import {distance,stepsTo,quietLinkClear} from "./common.js";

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
function bridgePath(a,b,pointAt,edge,stride,maxExpanded=100){
  const direct=edge(a,b);if(direct&&edge(b,a))return {points:[],edges:[direct]};
  if(!pointAt||distance(a,b)>12)return null;
  const root={p:a,i:0,j:0,g:0,from:null},open=[root],seen=new Map([["0:0",root]]);
  const goal=(r)=>{const l=edge(r.p,b);return l&&edge(b,r.p)?l:null;};
  for(let count=0;open.length&&count<maxExpanded;count++){
    let best=0;for(let i=1;i<open.length;i++)if(open[i].g+distance(open[i].p,b)<open[best].g+distance(open[best].p,b))best=i;
    const r=open.splice(best,1)[0];if(r.done){count--;continue;}r.done=true;
    const last=goal(r);
    if(last){const points=[],edges=[last];for(let q=r;q.from;q=q.from){points.unshift(q.p);edges.unshift(q.edge);}return {points,edges};}
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const i=r.i+dx,j=r.j+dz,key=i+":"+j,g=r.g+Math.hypot(dx,dz)*stride,old=seen.get(key);
      if(g+distance({x:a.x+i*stride,z:a.z+j*stride},b)>distance(a,b)*1.8+2.5||old&&old.g<=g)continue;
      const p=old?.p??pointAt(a.x+i*stride,a.z+j*stride);if(!p)continue;
      const l=edge(r.p,p);if(!l||!edge(p,r.p))continue;
      const next={p,i,j,g,from:r,edge:l};seen.set(key,next);open.push(next);
    }
  }
  return null;
}
export function appendHabitat(f,bank,edge,pointAt=null,stride=.8){
  if(f.nodes.length+bank.nodes.length+25>245)return false;
  // Closest usable pairs, preferring a single valid physical crossing.
  const pairs=[],bankSteps=stepsTo(bank,(_p,i)=>i===bank.homeNode),
    sourceSteps=stepsTo(f,(_p,i)=>(f.habitats??[{homeNode:f.homeNode??0}]).some(h=>i===h.homeNode));
  for(let i=0;i<f.nodes.length;i++)if(f.links[i].length&&sourceSteps[i]>=0&&habitatOf(f.nodes[i])>=0)
    for(let j=0;j<bank.nodes.length;j++)if(bank.links[j].length&&bankSteps[j]>=0){
      const d=distance(f.nodes[i],bank.nodes[j]);if(d>.20&&d<=12)pairs.push({i,j,d});
    }
  pairs.sort((a,b)=>a.d-b.d);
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
export function chooseHabitat(f,others,random,threat=null){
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
  if(f.node===f.habitats?.[target]?.homeNode){f.roamTarget=null;return null;}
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
export function requestRelocation(f,others,random,threat=null){
  if(f.roamTarget!=null)return true;
  const target=chooseHabitat(f,others,random,threat);
  if(target==null)return false;f.roamTarget=target;return true;
}
