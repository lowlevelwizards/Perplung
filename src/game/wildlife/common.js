// Shared deterministic wildlife contacts, action clock and graph distances.
import {randomStream} from "../../environment/generation.js";
import {around,nearbyHulls} from "../spatial.js";
import {hullContains} from "../collision.js";
import {tickRate,worldHour} from "../day-clock.js";
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const point=(x,y,z,wet=false,supportId="ground")=>({x,y,z,wet,supportId});
const hash=(seed,id)=>{let n=seed>>>0;for(let i=0;i<id.length;i++)n=Math.imul(n^id.charCodeAt(i),16777619);return n>>>0;};
export const rngFor=(seed,f)=>randomStream(hash(seed,f.id+":"+f.serial));
export function solidAt(hulls,p,margin=.19,height=.28){
  return nearbyHulls(hulls,around(p.x,p.z,margin)).some(h=>h.id!==p.supportId&&p.y+height>h.minY&&p.y<h.maxY-.025&&hullContains(h,p.x,p.z,margin));
}
export function begin(f,kind,to,tick,seconds,face=null){
  const from=f.node,a=f.nodes[from],b=f.nodes[to],yawFrom=f.yaw;
  if(to!==from||face)f.yaw=Math.atan2(a.x-(face??b).x,a.z-(face??b).z);
  f.serial++;f.action={kind,from,to,yawFrom,startTick:tick,endTick:tick+Math.max(1,Math.round(seconds*tickRate))};
}
// Reverse breadth-first traversal works for directed contacts too. Build
// once during generation or on a rare decision, not repeated relaxation.
const reverseGraphs=new WeakMap();
export function reverseContacts(f,stable=false){
  const cached=reverseGraphs.get(f.links);if(cached)return cached;
  const incoming=f.nodes.map(()=>[]);
  for(let i=0;i<f.links.length;i++)for(const l of f.links[i])incoming[l.to].push(i);
  if(stable)reverseGraphs.set(f.links,incoming);
  return incoming;
}
export function stepsTo(f,goal){
  const steps=f.nodes.map(()=>-1),incoming=reverseContacts(f),queue=[];
  for(let i=0;i<f.nodes.length;i++){
    if(goal(f.nodes[i],i)){steps[i]=0;queue.push(i);}
  }
  for(let q=0;q<queue.length;q++)for(const i of incoming[queue[q]])if(steps[i]===-1){steps[i]=steps[queue[q]]+1;queue.push(i);}
  return steps;
}
// A decision tick sees one connected visitor cohort and one ordered
// population partition. Keep references, not a second wildlife state:
// frog decisions are visible to the insect pass later in the same tick.
export function wildlifeDecisionContext(state){
  const players=Object.values(state.players??{}).filter(p=>p.connected),species=new Map(),insects=[];
  for(const f of Object.values(state.wildlife??{})){
    let rows=species.get(f.species);if(!rows)species.set(f.species,rows=[]);rows.push(f);
    if(f.species==="dragonfly"||f.species==="butterfly")insects.push(f);
  }
  const facts=new Map();let hunters=null;
  return {players,insects,tick:state.tick,hour:worldHour(state.tick),animals:kind=>species.get(kind)??[],
    visitor(actor){
      let fact=facts.get(actor);
      if(!fact){const m=actor.motion,speed=visitorSpeed(m);fact={speed,still:speed<.045&&(m.idleTime??0)>=1.5};facts.set(actor,fact);}
      return fact;
    },
    hunterFor(id){
      if(!hunters){
        hunters=new Map();const tick=state.tick;
        // Build only after the frog pass, preserving first eligible frog
        // and the exact decision clock/strike interval.
        for(const f of species.get("frog")??[])if(f.action.kind==="snap"&&f.hunt&&!f.hunt.tried&&
          tick>=f.action.startTick+6&&tick<f.hunt.strikeTick&&!hunters.has(f.hunt.id))hunters.set(f.hunt.id,f);
      }
      return hunters.get(id);
    }
  };
}
export function closestPlayer(f,players,vertical=Infinity){
  const here=f.nodes[f.node];let nearest=null,best=Infinity;
  for(const p of players){
    if(!p.connected)continue;
    const pos=p.motion.position,d=distance(here,pos);
    if(Math.abs(pos.y-here.y)<=vertical&&d<best){best=d;nearest=pos;}
  }
  return nearest;
}

// Shared movement-sensitive awareness. Use the authoritative motor's
// current gait, not the requested input or the render-time animation.
export function visitorSpeed(motion){
  const a=motion.traversal;
  if(a)return Math.max(2.6,Math.hypot(a.velocityX??0,a.velocityZ??0),a.launchSpeed??0);
  if(motion.step?.turnOnly)return .35;
  return Math.max(0,motion.step?.average??(motion.walking?motion.lastSpeed:0)??0);
}
export function alarmRange(speed,rules){
  // Continuous through creep, walk, jog and run; personal space remains
  // even for a motionless visitor.
  const walkT=Math.min(1,speed/1.15),runT=Math.max(0,Math.min(1,(speed-1.15)/1.45));
  return rules.stillAlarm+(rules.walkAlarm-rules.stillAlarm)*walkT+(rules.runAlarm-rules.walkAlarm)*runT;
}
export function senseVisitors(f,players,baseRules,adapt=null,context=null){
  const here=f.nodes[f.node];let threat=null,watch=null,curious=null,urgent=-Infinity,watchDistance=Infinity,curiousDistance=Infinity,refugeBusy=false;
  for(const actor of players){
    if(!actor.connected)continue;
    const rules=adapt?adapt(f,actor.id,baseRules,actor):baseRules,m=actor.motion,pos=m.position,dy=Math.abs(pos.y-here.y),d=rules.heightWeight?Math.hypot(distance(here,pos),dy*rules.heightWeight):distance(here,pos);
    if(dy>(rules.hearingHeight??1.4))continue;
    const fact=context?.visitor(actor),speed=fact?.speed??visitorSpeed(m),range=alarmRange(speed,rules),still=fact?.still??(speed<.045&&(m.idleTime??0)>=1.5);
    if(d<range&&range-d>urgent){threat=pos;urgent=range-d;}
    if(d<Math.max(range+.45,rules.stillAlarm+.1))refugeBusy=true;
    // Motion is audible outside the actual flee radius. A patient visitor
    // is no longer treated as perpetual danger after settling.
    if(d<Math.max(rules.stillAlarm+.4,range+(still?0:1.65))&&d<watchDistance){watch=pos;watchDistance=d;}
    if(still&&d<=rules.curiosityRange&&d>rules.curiosityStop&&d<curiousDistance){curious=pos;curiousDistance=d;}
  }
  return {threat,watch,curious:threat||watch?null:curious,refugeBusy};
}
function segmentClearance(a,b,p){
  const dx=b.x-a.x,dz=b.z-a.z,l=dx*dx+dz*dz,t=l?Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.z-a.z)*dz)/l)):0;
  return Math.hypot(a.x+dx*t-p.x,a.z+dz*t-p.z);
}
// Curiosity never invents paths. Select a prevalidated contact closer to
// the quiet visitor, without jumping through their personal space.
export function curiosityStep(f,others,visitor,rules,eligible){
  const here=f.nodes[f.node],d=distance(here,visitor);let best=null,score=-Infinity;
  for(const l of f.links[f.node]){
    const p=f.nodes[l.to],next=distance(p,visitor),gain=d-next;
    if(gain<.16||next<rules.curiosityStop||segmentClearance(here,p,visitor)<rules.curiosityStop||!eligible(p,l))continue;
    if(others.some(o=>o!==f&&distance(p,o.nodes[o.action.to])<.46))continue;
    const s=gain-.23*distance(here,p);
    if(s>score){score=s;best=l;}
  }
  return best;
}

// Normal foraging should also avoid accidentally hopping through a
// spectator and startling itself into another flight on landing.
export function quietLinkClear(f,link,players,rules){
  const a=f.nodes[f.node],b=f.nodes[link.to],margin=rules.stillAlarm+.12;
  return players.every(actor=>{
    if(!actor.connected||Math.abs(actor.motion.position.y-a.y)>1.4)return true;
    const p=actor.motion.position,start=distance(a,p),end=distance(b,p),closest=segmentClearance(a,b,p);
    return start<margin?end>start+.05&&closest>=start-.01:closest>=margin;
  });
}
