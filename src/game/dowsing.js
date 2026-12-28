import {randomStream,footprintIndex} from "../environment/generation.js";
import {ecologyAnchors,anchorPoint} from "../environment/ecology.js";
import {createSpatialIndex,around} from "./spatial.js";
import {foliageLayers} from "../environment/foliage-shape.js";
import {woodFamilies} from "../environment/wood-geometry.js";
import {surfaceAt,clearOfWater,clearOfTrails,clearOfSteepTerrain,playableExtent} from "../environment/terrain.js";
import {resolveItemSurface,pickupReachable,groundSupport} from "./item-surfaces.js";
import {itemIndex,itemsChanged} from "./item-index.js";
import {smooth,angleDelta} from "../math.js";

export const isDiscovery=kind=>kind==="leafCache"||kind==="relicCache";
export const dowsingRange=9;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const point=(x,z)=>({x,z,y:surfaceAt(x,z).y});
const clear=(anchors,x,z,r)=>Math.max(Math.abs(x),Math.abs(z))<playableExtent-1&&anchors.clear(x,z,r)&&clearOfWater(x,z,r)&&clearOfSteepTerrain(x,z,r);
function accessible(layout,anchors,p,kind){
  return [.40,.54,.66].some(r=>Array.from({length:8},(_,i)=>i*Math.PI/4).some(a=>{
    const q=point(p.x+r*Math.cos(a),p.z+r*Math.sin(a));
    return clear(anchors,q.x,q.z,.23)&&pickupReachable(q,{...p,kind},layout.solidHulls);
  }));
}
// Replace a few existing tree-anchored sticks, never add to the wood budget.
// Pigment, stable placement and the original anchor are retained.
export function addForkedSticks(layout){
  const rng=randomStream((layout.seed^0xf029e1)>>>0),
    trees=new Map(layout.treeHulls.map((h,i)=>[h.id,layout.trees[i]])),
    anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls),
    candidates=layout.placements.stick.filter(p=>trees.has(p.anchorId)).map(p=>({p,tree:trees.get(p.anchorId),rank:rng()}));
  const chosen=new Set(),byId=new Map(layout.items.map(i=>[i.id,i]));
  function replace({p,tree}){
    const d=dist(p,tree)||1,nx=(p.x-tree.x)/d,nz=(p.z-tree.z)/d,base=Math.atan2(-nx,-nz);
    for(const outward of [0,.10,.20])for(const twist of [0,Math.PI,.25,-.25]){
      const x=p.x+nx*outward,z=p.z+nz*outward,yaw=base+twist,s=.68,c=Math.cos(yaw),sn=Math.sin(yaw),
        q=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},"forkedStick");
      if(q?.supportId!==groundSupport||!clear(anchors,x,z,.16))continue;
      const valid=[[.55,0],[0,0],[-.45,.36],[-.45,-.36]].every(([u,v])=>{
        const xx=x+(u*c+v*sn)*s,zz=z+(-u*sn+v*c)*s;
        return clear(anchors,xx,zz,.09)&&Math.abs(surfaceAt(xx,zz).y-q.surfaceY)<.16&&
          !layout.items.some(i=>i.id!==p.id&&dist(i,{x:xx,z:zz})<.20);
      });
      if(!valid||!accessible(layout,anchors,q,"forkedStick"))continue;
      const spec={...p,...q,scale:[s,s,s],rotation:[Math.PI/2,yaw,0],burial:.08,color:woodFamilies[tree.family].bark};
      const {habitat,anchorId,...data}=spec;Object.assign(byId.get(p.id),data,{kind:"forkedStick"});
      layout.placements.forkedStick.push(spec);chosen.add(p.id);return true;
    }
    return false;
  }
  // Ensure at least one find in the local woodland if there is a valid
  // anchor; thereafter prefer hazel and spread the rest farther afield.
  const near=candidates.slice().sort((a,b)=>Math.hypot(a.p.x,a.p.z)-Math.hypot(b.p.x,b.p.z));
  near.find(c=>replace(c));
  const sorted=candidates.sort((a,b)=>a.rank/(a.tree.family==="hazel"?2.7:1)-b.rank/(b.tree.family==="hazel"?2.7:1));
  for(const c of sorted){if(chosen.size>=Math.min(5,Math.max(2,Math.ceil(candidates.length*.45))))break;
    if(chosen.has(c.p.id)||layout.placements.forkedStick.some(p=>dist(p,c.p)<8))continue;replace(c);}
  layout.placements.stick=layout.placements.stick.filter(p=>!chosen.has(p.id));return layout;
}
const loot=[{kind:"cloth",scale:.24},{kind:"thread",scale:.28},{kind:"rope",scale:.22}];
export function addDiscoveries(layout){
  const rng=randomStream((layout.seed^0xcac4e5)>>>0),anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls),placed=[];
  function tryPlace(x,z,id,kind){
    if(!clear(anchors,x,z,.35)||layout.items.some(i=>dist(i,{x,z})<.65)||placed.some(i=>dist(i,{x,z})<9)||layout.campsites?.some(i=>dist(i,{x,z})<1.8))return false;
    const q=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},kind);
    if(q?.supportId!==groundSupport||!accessible(layout,anchors,q,kind))return false;
    const find=kind==="relicCache"?{kind:"relic",scale:.28}:loot[Math.min(2,Math.floor(rng()*3))],
      spec={...q,id,kind,scale:[.44,.44,.44],rotation:[0,rng()*Math.PI*2,0],burial:.20,find};
    layout.items.push(spec);layout.placements[kind].push(spec);placed.push(spec);return true;
  }
  for(const site of layout.landmarks??[]){
    for(const r of [1.2,1.8,2.4,3.0]){let found=false;for(let i=0;i<12;i++){
      const a=site.yaw+i*Math.PI/6;if(r<site.radius-.55&&tryPlace(site.x+r*Math.cos(a),site.z+r*Math.sin(a),"relic-cache:"+site.id,"relicCache")){found=true;break;}
    }if(found)break;}
  }
  // Sparse root-side leaf litter, including one local training opportunity
  // in the same woodland as the nearest fork, then distinct regions.
  const near=layout.placements.forkedStick[0]??{x:0,z:0};
  const trees=layout.treeHulls.map((h,i)=>({h,tree:layout.trees[i],rank:rng()})).filter(({tree})=>Math.hypot(tree.x,tree.z)>4.5);
  const groups=[trees.slice().sort((a,b)=>dist(a.tree,near)-dist(b.tree,near)),...Array.from({length:4},(_,n)=>trees.filter(({tree})=>Math.cos(Math.atan2(tree.z,tree.x)-n*Math.PI/2)>.6).sort((a,b)=>a.rank-b.rank))];
  for(const group of groups){let found=false;for(const {h,tree} of group){if(found)break;
    for(let i=0;i<8;i++){const a=i*Math.PI/4+(tree.yaw??0),[x,z]=anchorPoint(h,a,.38,.16);
      if(clearOfTrails(x,z,.25)&&tryPlace(x,z,"leaf-cache:"+h.id,"leafCache")){found=true;break;}}
  }}
  // Loose stones well away from the ruins can conceal a relic too.
  // Reuse the same safe footprint and reach check as the root sites.
  for(const sector of [0,1]){
    const rocks=layout.rockHulls.filter(h=>Math.hypot(h.x,h.z)>10&&(sector===0?h.x<0:h.x>0)).map(h=>({h,rank:rng()})).sort((a,b)=>a.rank-b.rank);
    let found=false;for(const {h} of rocks){if(found)break;for(let i=0;i<8;i++){
      const [x,z]=anchorPoint(h,i*Math.PI/4,.40,.16);
      if(tryPlace(x,z,"rock-cache:"+h.id,"relicCache")){found=true;break;}
    }}
  }
  return layout;
}
// Project the actual seeded foliage layers once, not the trunk footprint or
// a guess based on the closest tree. Only allow mixed patches in overlapping
// species' crowns (using a conservative inner ellipse of each leaf card).
export function litterCanopies(crowns){
  const index=createSpatialIndex(4);
  for(const crown of crowns)for(const layer of foliageLayers(crown)){
    const r=Math.max(layer.rx,layer.rz),row={...layer,species:crown.foliage};
    index.set(row,row,around(layer.cx,layer.cz,r));
  }
  return (x,z)=>new Set(index.query(around(x,z)).filter(l=>{
    const dx=x-l.cx,dz=z-l.cz,u=(dx*l.c-dz*l.s)/l.rx,v=(dx*l.s+dz*l.c)/l.rz;
    return u*u+v*v<.85**2;
  }).map(l=>l.species));
}
// Pure cosmetic scatter: ordinary leaf litter shares the exact concealment
// model without creating items, loot, colliders, or a second interaction index.
export function addWoodlandLitter(layout){
  const rng=randomStream((layout.seed^0x6ea9c1)>>>0),
    anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls),
    rows=[],canopies=litterCanopies(layout.treeCrowns),trees=new Map(layout.treeHulls.map((h,i)=>[h.id,layout.trees[i]])),occupied=footprintIndex(layout.items.filter(i=>i.supportId===groundSupport).map(i=>[i.x,i.z,.15]));
  for(let i=0;i<layout.treeHulls.length;i++){
    const h=layout.treeHulls[i],tree=layout.trees[i],mature=tree.age==="adult"||tree.age==="elder";
    const species=tree.species??"oak",density=species==="oak"?1:species==="hazel"?.76:.56;
    const count=mature?1+(rng()<.65*density?1:0):rng()<.65*density?1:0;
    const phase=rng()*Math.PI*2;
    for(let n=0;n<count;n++)for(let attempt=0;attempt<6;attempt++){
      const scale=.38+rng()*.16,r=1.03*scale,angle=phase+n*2.65+attempt*1.17,
        [x,z]=anchorPoint(h,angle,r,.025+rng()*.16);
      if(!clear(anchors,x,z,r)||!clearOfTrails(x,z,r*.65)||surfaceAt(x,z).kind!=="grass"||
         occupied.near(x,z,r).some(([px,pz,pr])=>(px-x)**2+(pz-z)**2<(r+pr)**2)||
         layout.campsites?.some(p=>dist(p,{x,z})<1.7))continue;
      occupied.reserve([x,z,scale*.62]);
      const over=canopies(x,z),neighbor=over.has(species)?[...over].find(s=>s!==species):null;
      rows.push({leafSpecies:species,...(neighbor?{leafNeighbor:neighbor}:{}),x,z,scale:[scale,scale,scale],rotation:[0,rng()*Math.PI*2,0],burial:.20,color:"#FFFFFF",habitat:"tree",anchorId:h.id,supportId:groundSupport});
      break;
    }
  }
  // A real cache has the same parent-species clump as its ordinary
  // decoys. This is renderer-only metadata; don't alter persisted item data.
  layout.placements.leafCache=layout.placements.leafCache.map(p=>({...p,
    leafSpecies:trees.get(p.id.slice("leaf-cache:".length))?.species??"oak"}));
  layout.placements.leafLitter=rows;return layout;
}

// Derived from confirmed world state, with no timers or networked pose data.
export function dowsingItem(state,p){
  if(!p?.equipped||p.selected>=4||p.slots[4]||p.slots[5]||p.transfer||p.fishing||p.resting||p.motion?.traversal)return null;
  const i=state.items[p.slots[p.selected]];return i?.kind==="forkedStick"?i:null;
}
export function dowsingSignal(state,position,yaw){
  let source=null,distance=dowsingRange;
  for(const i of itemIndex(state).near(position.x,position.z,dowsingRange)){
    if(!isDiscovery(i.kind)||i.location.type!=="ground"||Math.abs(i.surfaceY-position.y)>2.1)continue;
    const d=Math.hypot(i.x-position.x,i.z-position.z,(i.surfaceY-position.y)*1.7);
    if(d<distance){source=i;distance=d;}
  }
  if(!source)return {strength:0,bearing:0,close:0};
  const bearing=angleDelta(yaw,Math.atan2(position.x-source.x,position.z-source.z));
  return {strength:smooth(1-distance/dowsingRange),bearing,close:smooth(1-distance/2.2),distance};
}
export function uncoverDiscovery(state,site,actor,hulls){
  if(!isDiscovery(site?.kind)||site.location.type!=="ground"||!site.find||!pickupReachable(actor,site,hulls))return null;
  const id=site.id+":find";if(state.items[id])return null;
  const {kind,scale}=site.find,angle=Math.atan2(actor.z-site.z,actor.x-site.x);
  let landing=null;
  for(const r of [.22,.38,.52,0]){for(const delta of [0,Math.PI/3,-Math.PI/3,Math.PI]){
    const x=site.x+Math.cos(angle+delta)*r,z=site.z+Math.sin(angle+delta)*r,q=resolveItemSurface(hulls,{x,z,supportId:groundSupport},kind);
    if(q?.supportId===groundSupport&&pickupReachable(actor,{...q,kind},hulls)&&!itemIndex(state).near(x,z,.18).some(i=>i.id!==site.id&&dist(i,q)<.16)){landing=q;break;}
  }if(landing)break;}
  if(!landing)return null;
  const item={...landing,id,kind,scale:[scale,scale,scale],rotation:[0,angle,0],burial:.025,location:{type:"ground"},popped:true,popFrom:{x:site.x,z:site.z,y:site.surfaceY+.04}};
  site.location={type:"consumed"};state.items[id]=item;itemsChanged(state,[site.id,id]);return item;
}
