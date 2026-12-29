// Dragonflies favor water and low shoreline contacts in the frog habitat.
import {terrainHeight,waterAt} from "../../environment/terrain.js";
import {around} from "../spatial.js";
import {randomStream} from "../../environment/generation.js";
import {tickRate} from "../day-clock.js";
import {distance,stepsTo} from "./common.js";
import {appendHabitat,finalizeHabitats,habitatOf} from "./habitats.js";
import {insectHabitat,dist3,validInsectContact,insectLink,insectBank,mostSpaced,advanceInsects,consumeInsect} from "./insect-flight.js";
export {insectHabitat,insectPath as dragonflyPath,insectPathClear as dragonflyPathClear,insectTravel as dragonflyTravel,insectSample as dragonflySample} from "./insect-flight.js";
export const dragonflyVariants=["azure","jade","amber"];
export const dragonflyRules=Object.freeze({count:8,decisionTicks:6,awakeRange:12,stillAlarm:.25,walkAlarm:.95,runAlarm:2.6,curiosityRange:0,curiosityStop:0,hearingHeight:2,heightWeight:.55});
const floor=(x,z)=>Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity);
function bank(h,f,habitat){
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
  const grass=h.grass.query(around(origin.x,origin.z,2)).filter(t=>distance(t,origin)<2&&t.height>.17).sort((a,b)=>distance(a,origin)-distance(b,origin));
  for(const t of grass.slice(0,3))add({x:t.x,y:terrainHeight(t.x,t.z)+t.height*.87,z:t.z,supportId:"air",perched:true,wet:false});
  for(const p of dry.slice(0,3))add({...p,y:p.y+.035,perched:true});
  return insectBank(h,f.id+":"+habitat.id,origin,nodes,insectLink);
}
export function generateDragonflies(layout,existing){
  const h=insectHabitat(layout),random=randomStream((layout.seed^0x6dd1e2c3)>>>0),result={},frogs=Object.values(existing??{}).filter(f=>f.species==="frog");
  const banks=frogs.flatMap(f=>f.habitats.map(hab=>bank(h,f,hab)).filter(Boolean));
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
