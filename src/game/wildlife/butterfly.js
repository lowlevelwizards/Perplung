// Woodland butterflies share flight authority with dragonflies, but use
// sunny ground and actual sheltered foliage instead of water territories.
import {foliageLayers,foliageSurface} from "../../environment/foliage-shape.js";
import {grassNear} from "../../environment/grass-catalog.js";
import {around} from "../spatial.js";
import {terrainHeight,waterAt,playableExtent,dirtCoverage} from "../../environment/terrain.js";
import {birdHabitat} from "./bird.js";
import {randomStream} from "../../environment/generation.js";
import {distance,stepsTo} from "./common.js";
import {connectPopulation,spreadScore,appendHabitat,finalizeHabitats,habitatOf} from "./habitats.js";
import {insectHabitat,dist3,validInsectContact,insectLink,insectBank,advanceInsects,insectSample} from "./insect-flight.js";
import {tickRate} from "../day-clock.js";
import {spawn} from "../layout.js";
export const butterflyVariants=["brimstone","peacock","smallBlue","speckledWood","comma","hollyBlue","smallWhite"];
export const butterflyRules=Object.freeze({count:8,decisionTicks:6,awakeRange:12,stillAlarm:.18,walkAlarm:.83,runAlarm:3.1,curiosityRange:0,curiosityStop:0,hearingHeight:2,heightWeight:.55});
const flutterLink=(h,a,b)=>insectLink(h,a,b,4.5,true);
function bank(h,layout,origin,id,random,mask){
  const nodes=[];
  function add(p){
    if(p&&nodes.length<15&&Math.max(Math.abs(p.x),Math.abs(p.z))<playableExtent-.2&&nodes.every(q=>dist3(q,p)>.24)&&validInsectContact(h,p))nodes.push(p);
  }
  function air(x,z,y){if(waterAt(x,z)?.depth>.18)return;add({x,y:terrainHeight(x,z)+y,z,perched:false,supportId:"air"});}
  // Broad low passes, varying height and directional arcs.
  const phase=random()*Math.PI*2;
  air(origin.x,origin.z,.30);
  for(let i=0;i<8;i++){
    const a=phase+i*Math.PI*.25,r=.65+(i%3)*.58;
    air(origin.x+Math.cos(a)*r,origin.z+Math.sin(a)*r,[.32,.82,.53,1.13][i%4]);
  }
  // Leaves and grass tips are actual authored support points, with a
  // shaded low limb as the preferred sleeping place when present.
  const perches=h.perches.filter(p=>p.above<1.8&&distance(p,origin)<2.9).sort((a,b)=>(b.branch!=null)-(a.branch!=null)||distance(a,origin)-distance(b,origin));
  for(const p of perches.slice(0,3))add({...p,y:p.y+.045,perched:true,sheltered:p.branch!=null});
  if(layout.version>=41&&!nodes.some(p=>p.perched&&p.sheltered)){
    // Rest on actual nearby leaf cards before asking for a cold grass
    // recipe merely to manufacture a perch. Shared card surface math.
    const shrubs=h.bushes.query(around(origin.x,origin.z,2.8)).filter(b=>distance(b,origin)<2.8).sort((a,b)=>distance(a,origin)-distance(b,origin));
    for(const b of shrubs.slice(0,2)){
      const layer=foliageLayers(b).at(-1);
      for(const [u,v] of [[.5,.5],[.70,.55],[.30,.55]]){
        const p=foliageSurface(layer,u,v);add({...p,y:p.y+.045,perched:true,sheltered:true,supportId:"air"});
        if(nodes.some(p=>p.perched&&p.sheltered))break;
      }
    }
  }
  const grass=(layout.version>=41&&nodes.some(p=>p.perched&&p.sheltered)?[]:grassNear(layout.grass,around(origin.x,origin.z,2.6),true)).filter(t=>t.height>.20&&distance(t,origin)<2.6&&dirtCoverage(t.x,t.z,mask)<.48).sort((a,b)=>distance(a,origin)-distance(b,origin));
  // A tall tuft also provides a protected low blade when the bank
  // has no accessible woody perch.
  for(const t of grass.filter(t=>t.height>.29).slice(0,3)){
    const n=nodes.length;
    add({x:t.x,y:terrainHeight(t.x,t.z)+t.height*.48,z:t.z,perched:true,sheltered:true,supportId:"air"});
    if(nodes.length>n)break;
  }
  for(const t of grass.slice(0,8)){
    // Tree/bush bordering tufts give sheltered roosts; meadow grass
    // remains usable as a lower daytime rest point.
    add({x:t.x,y:terrainHeight(t.x,t.z)+t.height*.83,z:t.z,perched:true,sheltered:["tree","bush"].includes(t.habitat),supportId:"air"});
    if(nodes.length>=15)break;
  }
  const result=insectBank(h,id,origin,nodes,flutterLink);
  return result&&result.nodes.some((p,i)=>p.perched&&result.links[i].length)?result:null;
}
export function generateButterflies(layout,existing){
  const h=insectHabitat(layout),mask=birdHabitat(layout).mask,random=randomStream((layout.seed^0x4b12a1e5)>>>0),banks=[],result={};
  const animals=Object.values(existing??{}),origins=[];
  // Put a few potential banks by the first walking routes; the rest
  // follow real animal habitats around woodland edges and waterways.
  if(layout.version<41)for(const [x,z] of [[spawn.x-4,spawn.z+2],[spawn.x+5,spawn.z-3],[spawn.x+1,spawn.z+7],[spawn.x-8,spawn.z-5]])origins.push({x,z});
  if(layout.version>=41){
    // Sample neighboring woodland edges in distributed regions. Only a
    // bounded number of actual perch/grass banks are built.
    const shrubs=layout.bushes.filter(b=>Math.max(Math.abs(b.x),Math.abs(b.z))<playableExtent-3)
      .map(b=>({b,roll:random()}));
    const chosen=[];
    for(let i=0;i<10&&shrubs.length;i++){
      shrubs.sort((a,b)=>spreadScore(b.b,chosen,b.roll,13)-spreadScore(a.b,chosen,a.roll,13));
      const {b}=shrubs.shift();chosen.push(b);
      const a=random()*Math.PI*2;
      origins.push({x:b.x+Math.cos(a)*(b.width*.65+.5),z:b.z+Math.sin(a)*(b.depth*.65+.5)});
      const nearby=shrubs.filter(q=>distance(q.b,b)>4.8&&distance(q.b,b)<10).sort((a,b)=>b.roll-a.roll)[0];
      if(nearby){origins.push(nearby.b);shrubs.splice(shrubs.indexOf(nearby),1);}
    }
  }
  for(const species of ["frog","bird"])for(const f of animals.filter(f=>f.species===species))for(const area of f.habitats){
    const p=f.nodes[area.homeNode];origins.push(p);
  }
  for(let i=0;i<origins.length&&banks.length<20;i++){
    const p=origins[i];if(banks.some(b=>distance(b.home,p)<4.7))continue;
    const b=bank(h,layout,p,"woodland:"+i,random,mask);if(b)banks.push(b);
  }
  // Prefer geographically spread starts with reachable alternate areas.
  // Each network is compact and immutable; no per-frame habitat searches.
  const candidates=banks.slice(),placed=[],rolls=new Map(layout.version>=41?banks.map(b=>[b,random()]):[]);
  while(candidates.length&&placed.length<butterflyRules.count){
    let best=0,value=-Infinity;
    for(let i=0;i<candidates.length;i++){
      const b=candidates[i],gap=placed.length?Math.min(...placed.map(p=>distance(p,b.home))):0;
      // Retain encounters near camp, then spread the remaining insects.
      const score=layout.version>=41?spreadScore(b.home,placed,rolls.get(b),14):placed.length?Math.min(gap,15)-distance(b.home,spawn)*.13:-distance(b.home,spawn);
      if(score>value){best=i;value=score;}
    }
    // Only build a graph if this bank is actually chosen.
    const b=candidates.splice(best,1)[0];
    const network={nodes:b.nodes.slice(),links:b.links.map(l=>l.slice()),homeNode:b.homeNode,home:b.nodes[b.homeNode]};
    const others=banks.filter(o=>o!==b&&distance(b.home,o.home)>=4.5).sort((a,c)=>distance(a.home,b.home)-distance(c.home,b.home));
    for(const other of others.slice(0,5)){
      if(network.habitats?.length>=3)break;
      appendHabitat(network,other,(a,c)=>insectLink(h,a,c,13,true));
    }
    finalizeHabitats(network);
    if(network.habitats.length<2)continue;
    const sheltered=new Set(network.nodes.filter((p,i)=>p.perched&&p.sheltered&&network.links[i].length).map(habitatOf));
    const local={...network,links:network.links.map((ls,i)=>ls.filter(l=>habitatOf(network.nodes[i])===habitatOf(network.nodes[l.to])))};
    network.restSteps=stepsTo(local,p=>p.perched&&(!sheltered.has(habitatOf(p))||p.sheltered));
    const i=placed.length,id="butterfly:"+b.id,node=network.homeNode;
    const variant=butterflyVariants[i%butterflyVariants.length],size=(.24+random()*.035)*(variant==="smallBlue"?.90:1);
    result[id]={id,species:"butterfly",variant,size,...network,node,serial:0,yaw:random()*Math.PI*2,calmUntil:0,action:{kind:"hover",from:node,to:node,startTick:0,endTick:Math.round((.8+random()*1.4)*tickRate)}};
    placed.push(b.home);
  }
  if(layout.version>=42)connectPopulation(Object.values(result),banks,{edge:(a,b)=>insectLink(h,a,b,13,true),
    pointAt:(x,z)=>[.9,1.5,2.3].map(y=>({x,y:Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity)+y,z,perched:false,supportId:"air"})).find(p=>validInsectContact(h,p))??null,
    stride:4,range:36,bridgeLimit:35,rest:f=>{
      const sheltered=new Set(f.nodes.filter((p,i)=>p.perched&&p.sheltered&&f.links[i].length).map(habitatOf));
      return stepsTo(f,p=>p.perched&&(!sheltered.has(habitatOf(p))||p.sheltered));
    }});
  return result;
}
export const butterflySample=insectSample;
export const advanceButterflies=(state,layout=null,context)=>advanceInsects(state,"butterfly",butterflyRules,context);
