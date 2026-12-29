// Dragonflies favor water and low shoreline contacts in the frog habitat.
import {frogGround,frogWater} from "./frog.js";
import {terrainHeight,waterAt,waterProfile,playableExtent} from "../../environment/terrain.js";
import {around} from "../spatial.js";
import {randomStream} from "../../environment/generation.js";
import {tickRate} from "../day-clock.js";
import {distance,stepsTo} from "./common.js";
import {connectPopulation,spreadScore,appendHabitat,finalizeHabitats,habitatOf} from "./habitats.js";
import {insectHabitat,dist3,validInsectContact,insectLink,insectBank,mostSpaced,advanceInsects,consumeInsect} from "./insect-flight.js";
export {insectHabitat,insectPath as dragonflyPath,insectPathClear as dragonflyPathClear,insectTravel as dragonflyTravel,insectSample as dragonflySample} from "./insect-flight.js";
export const dragonflyVariants=["azure","jade","amber"];
export const dragonflyRules=Object.freeze({count:8,decisionTicks:6,awakeRange:12,stillAlarm:.25,walkAlarm:.95,runAlarm:2.6,curiosityRange:0,curiosityStop:0,hearingHeight:2,heightWeight:.55});
const floor=(x,z)=>Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity);
function bank(h,f,habitat,regional=false){
  const origin=f.nodes[habitat.homeNode],nodes=[];
  function add(p){if(p&&nodes.length<22&&nodes.every(q=>dist3(q,p)>.24)&&validInsectContact(h,p))nodes.push(p);}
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
  const grass=(regional?[]:h.grass.query(around(origin.x,origin.z,2))).filter(t=>distance(t,origin)<2&&t.height>.17).sort((a,b)=>distance(a,origin)-distance(b,origin));
  for(const t of grass.slice(0,3))add({x:t.x,y:terrainHeight(t.x,t.z)+t.height*.87,z:t.z,supportId:"air",perched:true,wet:false});
  for(const p of dry.slice(0,3))add({...p,y:p.y+.035,perched:true});
  return insectBank(h,f.id+":"+habitat.id,origin,nodes,insectLink);
}
export function generateDragonflies(layout,existing){
  const h=insectHabitat(layout),random=randomStream((layout.seed^0x6dd1e2c3)>>>0),result={},frogs=Object.values(existing??{}).filter(f=>f.species==="frog");
  const bankFrogs=layout.version>=42?[...new Map(frogs.map(f=>[f.nodes,f])).values()]:frogs;
  const banks=bankFrogs.flatMap(f=>f.habitats.map(hab=>bank(h,f,hab,layout.version>=41)).filter(Boolean));
  if(layout.version>=41){
    // The stream itself owns opportunities, not the frog population.
    // Use the same dry/wet contact validators and bank flight builder.
    for(let z=-12;z<playableExtent-2;z+=5){
      const profile=waterProfile(z);if(!profile||profile.width<.55)continue;
      for(const side of [1,-1]){
        const points=[];
        for(const dz of [-1.1,0,1.1]){
          const p=waterProfile(z+dz);if(!p)continue;
          const x=p.x+side*(p.width/p.side+.36);
          const dry=frogGround(h.hulls,x,z+dz),wet=frogWater(h.hulls,p.x,z+dz);
          if(dry)points.push({...dry,habitat:0});
          if(wet)points.push({...wet,habitat:0});
        }
        const homeNode=points.findIndex(p=>!p.wet);
        if(homeNode<0||points.length<3)continue;
        const origin=points[homeNode];if(banks.some(b=>distance(b.home,origin)<3.2))continue;
        const b=bank(h,{id:"water:"+z+":"+side,nodes:points},{id:0,homeNode},true);
        if(b&&b.nodes.some((p,i)=>p.perched&&b.links[i].length))banks.push(b);
      }
    }
    const candidates=banks.map(b=>({b,roll:random()})),placed=[];
    while(candidates.length&&placed.length<dragonflyRules.count){
      candidates.sort((a,b)=>spreadScore(b.b.home,placed,b.roll,11)-spreadScore(a.b.home,placed,a.roll,11));
      const {b}=candidates.shift();
      if(placed.some(p=>distance(p,b.home)<2.4))continue;
      const network={nodes:b.nodes.slice(),links:b.links.map(l=>l.slice()),homeNode:b.homeNode,home:b.nodes[b.homeNode]};
      for(const other of banks.filter(q=>q!==b&&distance(q.nodes[q.homeNode],network.home)>=4.5).sort((a,c)=>distance(a.home,b.home)-distance(c.home,b.home)).slice(0,5)){
        if(network.habitats?.length>=3)break;
        if(network.habitats?.some(a=>distance(network.nodes[a.homeNode],other.nodes[other.homeNode])<4))continue;
        appendHabitat(network,other,(a,c)=>insectLink(h,a,c,13));
      }
      finalizeHabitats(network);network.restSteps=stepsTo(network,p=>!!p.perched);
      const starts=network.nodes.map((p,n)=>({p,n})).filter(({p,n})=>!p.perched&&network.links[n].length&&habitatOf(p)===0);
      if(!starts.length||network.habitats.length<2)continue;
      const options=starts.filter(({p})=>placed.every(q=>distance(q,p)>=2.4));
      if(!options.length)continue;
      const node=options[Math.floor(random()*options.length)].n,id="dragonfly:"+b.id,variant=dragonflyVariants[placed.length%3],size=(.24+random()*.055)*.88;
      result[id]={id,species:"dragonfly",variant,size,...network,node,serial:0,yaw:random()*Math.PI*2,calmUntil:0,
        action:{kind:"hover",from:node,to:node,startTick:0,endTick:Math.round((1.3+random()*3)*tickRate)}};
      placed.push(network.nodes[node]);
    }
    if(layout.version>=42)connectPopulation(Object.values(result),banks,{edge:(a,b)=>insectLink(h,a,b,13),
      pointAt:(x,z)=>waterAt(x,z)?[.65,1.2,1.8].map(y=>({x,y:floor(x,z)+y,z,perched:false,supportId:"air"})).find(p=>validInsectContact(h,p))??null:null,
      stride:3,range:20,rest:f=>stepsTo(f,p=>!!p.perched)});
    return result;
  }
  for(let i=0;i<frogs.length;i++){
    const f=frogs[i],own=banks.filter(b=>b.id.startsWith(f.id+":"));if(!own.length)continue;
    const base=own[0],network={nodes:base.nodes.slice(),links:base.links.map(l=>l.slice()),homeNode:base.homeNode,home:base.nodes[base.homeNode]};
    const others=[...own.slice(1),...banks.filter(b=>!own.includes(b)).sort((a,b)=>distance(a.home,base.home)-distance(b.home,base.home))];
    for(const b of others.slice(0,5)){if(network.habitats?.length>=3)break;appendHabitat(network,b,(a,b)=>insectLink(h,a,b,13));}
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
export const advanceDragonflies=(state,layout=null,context)=>advanceInsects(state,"dragonfly",dragonflyRules,context);
export const consumeDragonfly=(state,f)=>f?.species==="dragonfly"&&consumeInsect(state,f);
