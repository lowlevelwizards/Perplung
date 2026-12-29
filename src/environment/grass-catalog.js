// Source-chunk recipes own grass placement independently of render meshes.
// The core was authored as one legacy seed stream; retain its original order.
import {campExtent,campsiteCoverage} from "./terrain.js";
import {around,createSpatialIndex} from "../game/spatial.js";

const catalogs=new WeakMap();
const contains=(b,p)=>p.x>=b.minX&&p.x<=b.maxX&&p.z>=b.minZ&&p.z<=b.maxZ;
const coreBounds=around(0,0,campExtent+4),coreGroundBounds=around(0,0,campExtent);
const overlaps=(a,b)=>a.minX<=b.maxX&&a.maxX>=b.minX&&a.minZ<=b.maxZ&&a.maxZ>=b.minZ;
const cacheLimit=12;

function trim(data,camps){
  if(!camps.length)return data;
  const removed=new Set(),tufts=data.tufts.filter(g=>{
    if(g.rootY!=null||!camps.some(s=>campsiteCoverage(g.x,g.z,s)>.24))return true;
    removed.add(g.x+":"+g.z);return false;
  });
  return {tufts,contacts:data.contacts.filter(([x,z])=>!removed.has(x+":"+z))};
}

export function createGrassCatalog(base,recipes){
  const sources=[{key:"camp",bounds:coreBounds,groundBounds:coreGroundBounds},...recipes.map(({key,bounds,groundBounds})=>({key,bounds,groundBounds}))],
    factories=new Map(recipes.map(r=>[r.key,r.make])),index=createSpatialIndex(),cache=new Map();
  for(const source of sources)index.set(source.key,source,source.bounds);
  let camps=[],core=base,all=null,builds=0;
  function read(key){
    if(key==="camp")return core;
    if(cache.has(key)){const value=cache.get(key);cache.delete(key);cache.set(key,value);return value;}
    const make=factories.get(key);if(!make)return {tufts:[],contacts:[]};
    const value=trim(make(),camps);builds++;cache.set(key,value);
    while(cache.size>cacheLimit)cache.delete(cache.keys().next().value);
    return value;
  }
  // Legacy inspection/tests can still serialize the original flat arrays.
  // No production authority or renderer needs to ask for the full map.
  function flatten(){
    if(!all){all={tufts:[],contacts:[]};for(const {key} of sources){const data=read(key);all.tufts.push(...data.tufts);all.contacts.push(...data.contacts);}}
    return all;
  }
  const grass={get tufts(){return flatten().tufts;},get contacts(){return flatten().contacts;}};
  catalogs.set(grass,{sources,read,query:bounds=>index.query(bounds),exclude(sites){
    camps=sites;core=trim(base,camps);cache.clear();all=null;
  },metrics:()=>({sources:sources.length,resident:cache.size,builds,flattened:!!all})});
  return grass;
}

export function excludeCampGrass(grass,sites){
  const catalog=catalogs.get(grass);
  if(catalog){catalog.exclude(sites);return grass;}
  return trim(grass,sites);
}
export function grassSources(grass){return catalogs.get(grass)?.sources??[{key:"camp",bounds:coreBounds}];}
export function grassSource(grass,key){return catalogs.get(grass)?.read(key)??(key==="camp"?grass:{tufts:[],contacts:[]});}
export function grassNear(grass,bounds,groundOnly=false){
  const catalog=catalogs.get(grass);
  if(!catalog)return (grass?.tufts??[]).filter(t=>(!groundOnly||t.rootY==null)&&contains(bounds,t));
  const found=[];
  for(const source of catalog.query(bounds)){
    if(groundOnly&&!overlaps(source.groundBounds,bounds))continue;
    for(const t of catalog.read(source.key).tufts)if((!groundOnly||t.rootY==null)&&contains(bounds,t))found.push(t);
  }
  return found;
}
export function grassCatalogMetrics(grass){return catalogs.get(grass)?.metrics()??null;}
