// Additional landscape uses the same authored models, hulls, habitat
// sampler and item rules as camp. Source chunk IDs survive render unloads.
import { coordinateSeed,chunkRandom,woodlandDensity,landscapeNoise } from "./landscape.js";
import { campExtent,terrainExtent,playableExtent,surfaceAt,clearOfTrails,trailsInBounds,sampleLocalTrail,terrainSlope } from "./terrain.js";
import { chunkSize,chunkBounds,chunkEntityId,createSpatialIndex,around,indexHulls } from "../game/spatial.js";
import { rockWorldVertices,rockGeometry } from "./rock-geometry.js";
import { placedWood,woodGeometry,woodFamilies,woodForms,treeAges } from "./wood-geometry.js";
import { ecologyAnchors,bushRadius } from "./ecology.js";
import { stonePalette,rockShapes } from "../game/catalog.js";
import { solidHull } from "../game/collision.js";
import { seededItemSurface } from "../game/item-surfaces.js";

const families=Object.keys(woodFamilies),forms=Object.keys(woodForms).filter(k=>woodForms[k].kind==="tree"),minerals=Object.values(stonePalette);
const ages=["sapling","young","adolescent","adult","elder"];
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const overlap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<a.radius+b.radius;
export function landscapeChunks(extent=terrainExtent){
  const chunks=[],n=extent/chunkSize,core=campExtent/chunkSize;
  for(let z=-n;z<n;z++)for(let x=-n;x<n;x++){
    if(x>=-core&&x<core&&z>=-core&&z<core)continue;
    chunks.push({x,z,key:x+":"+z,bounds:chunkBounds(x,z)});
  }
  return chunks;
}
function makeDomain(bounds){
  const segments=trailsInBounds(bounds);
  return {
    contains(x,z,r=0){return x-r>=bounds.minX&&x+r<bounds.maxX&&z-r>=bounds.minZ&&z+r<bounds.maxZ&&Math.max(Math.abs(x),Math.abs(z))+r<playableExtent;},
    point(random){return [bounds.minX+random()*chunkSize,bounds.minZ+random()*chunkSize];},
    trail(random,edge){return sampleLocalTrail(random,segments,edge);}
  };
}
function proposals(seed,chunk){
  const {x:cx,z:cz,bounds}=chunk,r=chunkRandom(seed,cx,cz,0x671e),range=(a,b)=>a+r()*(b-a),pick=rows=>rows[Math.floor(r()*rows.length)],rows=[];
  const density=woodlandDensity(seed,(cx+.5)*chunkSize,(cz+.5)*chunkSize);
  const habitat=density<.38?"meadow":density>.59?"woodland":"grove";
  const family=families[Math.min(families.length-1,Math.floor(landscapeNoise(seed^0x51a,cx*chunkSize,cz*chunkSize,30)*families.length))];
  const count={tree:habitat==="meadow"?Math.floor(range(0,3)):habitat==="grove"?Math.floor(range(3,6)):Math.floor(range(6,9)),
    rock:Math.floor(range(1,habitat==="meadow"?4:3)),wood:habitat==="meadow"?+(r()<.40):Math.floor(range(1,3)),bush:Math.floor(range(2,habitat==="woodland"?5:4))};
  for(const [kind,n] of Object.entries(count))for(let i=0;i<n;i++){
    const id=chunkEntityId(kind,cx,cz,i),x=range(bounds.minX+.5,bounds.maxX-.5),z=range(bounds.minZ+.5,bounds.maxZ-.5);
    const priority=coordinateSeed(seed,cx,cz,Math.imul(i+1,0x51a)^(kind.charCodeAt(0)*0x7f31)),spec={id,x,z};let radius,geo;
    if(kind==="tree"){
      const age=habitat==="woodland"?pick(["young","adolescent","adult","adult","elder"]):pick(ages),
        growth=treeAges[age],form=age==="sapling"||age==="young"?pick(["upright","leaning","spreading"]):pick(forms);
      const height=range(...growth.height)*(form==="upright"?1.06:form==="crooked"?.94:1);
      Object.assign(spec,{age,form,family,seed:Math.floor(r()*2**32),diameter:height*range(...growth.width),height,length:height,yaw:range(0,Math.PI*2),roll:0});
      geo=woodGeometry(spec);
      radius=Math.max(...geo.collisionPositions.map(p=>Math.hypot(p[0],p[2])))*1.14+.23;
    }else if(kind==="rock"){
      const size=habitat==="meadow"&&r()<.47?range(1.45,2.8):range(.8,1.95);
      Object.assign(spec,{scale:[size*range(.83,1.14),size*range(.70,1.75),size*range(.76,1.22)],rotation:[range(-.24,.24),range(0,Math.PI*2),range(-.24,.24)],
        color:pick(minerals),burial:range(.12,.28),lean:null,shape:pick(rockShapes),bands:r()<.40,moss:r()<(habitat==="woodland"?.66:.43)});
      radius=Math.max(...rockWorldVertices(spec,surfaceAt(x,z).y).map(p=>Math.hypot(p.x-x,p.z-z)))+.12;
    }else if(kind==="wood"){
      const form=pick(["flared","weathered"]),stump=woodForms[form].kind==="stump",diameter=range(.65,1.42),height=stump?diameter*range(.35,.9):diameter;
      Object.assign(spec,{form,family,seed:Math.floor(r()*2**32),diameter,height,length:stump?diameter:range(1.45,3.45),yaw:range(0,Math.PI*2),roll:stump?0:range(-.20,.20)});
      const placed=placedWood(spec,surfaceAt(x,z).y);
      radius=Math.max(...placed.points.map(p=>Math.hypot(p.x-x,p.z-z)))+.17;
    }else{
      const width=range(.91,1.72),depth=width*range(.78,1.06),hue=range(-.13,.13);
      Object.assign(spec,{width,depth,height:width*range(.46,.60),yaw:range(0,Math.PI*2),layers:4+Math.floor(r()*2),seed:Math.floor(r()*2**32),color:[1+hue,range(.92,1.03),1-hue]});
      radius=bushRadius(spec)+.06;
    }
    if(Math.max(Math.abs(x),Math.abs(z))+radius+.65>=playableExtent||!clearOfTrails(x,z,radius+.06)||
       Math.hypot(...terrainSlope(x,z))>.39)continue;
    rows.push({id,x,z,radius,priority,kind,spec,geo,chunk:chunk.key});
  }
  return {chunk,habitat,density,rows};
}
// Local priority rejection uses every higher-priority overlapping
// proposal, not accepted rows from a traversal-order dependent pass.
export function resolveLandscapeProposals(rows,coreRows=[]){
  const index=createSpatialIndex(6),core=createSpatialIndex(6);
  for(const row of rows)index.set(row.id,row,around(row.x,row.z,row.radius));
  for(const row of coreRows)core.set(row,row,around(row.x,row.z,row.radius));
  const higher=(a,b)=>a.priority>b.priority||a.priority===b.priority&&a.id<b.id;
  return rows.filter(a=>!core.query(around(a.x,a.z,a.radius)).some(b=>overlap(a,b))&&
    !index.query(around(a.x,a.z,a.radius)).some(b=>b!==a&&higher(b,a)&&overlap(a,b)))
    .sort(byId);
}
function hullFor(row){
  const {spec,kind,id}=row;
  if(kind==="rock"){
    const points=rockWorldVertices(spec,surfaceAt(spec.x,spec.z).y),geo=rockGeometry[spec.shape]??rockGeometry.round;
    return solidHull(points,spec.x,spec.z,{id,indices:geo.indices});
  }
  const geo=placedWood(spec,surfaceAt(spec.x,spec.z).y,row.geo??woodGeometry(spec));
  if(kind==="tree"){
    const h=solidHull(geo.collisionPoints,spec.x,spec.z,{id,indices:[]});
    h.surface={points:geo.points.slice(0,geo.trunkVertices),indices:geo.indices.slice(0,geo.trunkIndices)};
    h.maxY=Math.max(...h.surface.points.map(p=>p.y));h.traversable=false;
    const r=chunkRandom(spec.seed,0,0,0x5c3),tone=.91+r()*.15,hue=(r()-.5)*.19+(spec.age==="sapling"?.065:spec.age==="elder"?-.065:0);
    row.crowns=geo.crowns.map((c,j)=>{const v=.95+r()*.12;return {...c,seed:(spec.seed+j*1397)>>>0,color:[tone*v*(1+hue),tone*v,tone*v*(1-hue)]};});
    return h;
  }
  const indices=geo.indices.filter((_,i)=>!geo.indices.slice(i-i%3,i-i%3+3).some(j=>geo.surfaces[j]==="inner"));
  return solidHull(geo.points,spec.x,spec.z,{id,indices});
}

export function expandLandscape(seed,core,{generateScatter,generateGrass,profiles}){
  const chunks=landscapeChunks().map(chunk=>proposals(seed,chunk));
  const majorCore=[...core.rockHulls.map((h,i)=>({...h,kind:"rock",spec:core.placements.boulder[i],hull:h})),
    ...core.woodHulls.map((h,i)=>({...h,kind:"wood",spec:core.deadwood[i],hull:h})),
    ...core.treeHulls.map((h,i)=>({...h,kind:"tree",spec:core.trees[i],hull:h})),
    ...core.bushes.map(spec=>({x:spec.x,z:spec.z,radius:bushRadius(spec),kind:"bush",spec}))];
  const accepted=resolveLandscapeProposals(chunks.flatMap(c=>c.rows),majorCore);
  const occupied=[...majorCore,...accepted],stumpIndex=createSpatialIndex(6),logs=[];
  for(const row of occupied)stumpIndex.set(row,row,around(row.x,row.z,row.radius));
  for(const stump of accepted.filter(r=>r.kind==="wood")){
    const r=chunkRandom(stump.spec.seed,0,0,0x7fa1);if(r()>.83)continue;
    const diameter=stump.spec.diameter*(.64+r()*.28),length=1.45+r()*1.9,
      id=stump.id+":fallen",spec={id,x:0,z:0,form:r()<.44?"hollow":"fallen",family:stump.spec.family,seed:Math.floor(r()*2**32),diameter,height:diameter,length,yaw:r()*Math.PI*2,roll:(r()-.5)*.32};
    const shape=placedWood(spec),radius=Math.max(...shape.points.map(p=>Math.hypot(p.x,p.z)))+.20;
    const heading=r()*Math.PI*2;
    for(let i=0;i<8;i++){
      const a=heading+i*Math.PI*.25,distance=stump.radius+radius+.30+r()*.40;
      if(distance>=4.48)continue;
      const x=stump.x+Math.cos(a)*distance,z=stump.z+Math.sin(a)*distance;
      if(Math.max(Math.abs(x),Math.abs(z))+radius+.65>=playableExtent||!clearOfTrails(x,z,radius+.10)||Math.hypot(...terrainSlope(x,z))>.36)continue;
      const row={id,x,z,radius,priority:stump.priority,kind:"wood",spec:{...spec,x,z},chunk:stump.chunk};
      if(stumpIndex.query(around(x,z,radius)).some(other=>overlap(row,other)))continue;
      logs.push(row);break;
    }
  }
  accepted.push(...resolveLandscapeProposals(logs,occupied));accepted.sort(byId);
  const index=createSpatialIndex(6);
  for(const row of [...majorCore,...accepted]){
    if(row.kind!=="bush")row.hull??=hullFor(row);
    index.set(row,row,around(row.x,row.z,row.radius));
  }
  const owned=kind=>accepted.filter(r=>r.kind===kind),rocks=owned("rock"),wood=owned("wood"),trees=owned("tree"),bushes=owned("bush");
  core.placements.boulder.push(...rocks.map(r=>r.spec));core.rockHulls.push(...rocks.map(r=>r.hull));core.woodHulls.push(...wood.map(r=>r.hull));core.treeHulls.push(...trees.map(r=>r.hull));
  core.deadwood.push(...wood.map(r=>r.spec));core.trees.push(...trees.map(r=>r.spec));core.treeCrowns.push(...trees.flatMap(r=>r.crowns));core.bushes.push(...bushes.map(r=>r.spec));
  core.solidHulls=[...core.rockHulls,...core.woodHulls,...core.treeHulls];indexHulls(core.solidHulls);
  const regions=[];
  for(const c of chunks){
    const {chunk,habitat,density}=c,{bounds}=chunk,domain=makeDomain(bounds);
    const local=index.query({minX:bounds.minX-4,maxX:bounds.maxX+4,minZ:bounds.minZ-4,maxZ:bounds.maxZ+4})
      .sort((a,b)=>Number(b.chunk===chunk.key)-Number(a.chunk===chunk.key));
    const group=kind=>local.filter(r=>r.kind===kind),ownedHere=kind=>group(kind).filter(r=>r.chunk===chunk.key);
    const localRocks=group("rock"),localWood=group("wood"),localTrees=group("tree");
    const anchors=ecologyAnchors(localRocks.map(r=>r.spec),group("bush").map(r=>r.spec),localRocks.map(r=>r.hull),localWood.map(r=>r.hull),localTrees.map(r=>r.hull));
    const r=chunkRandom(seed,chunk.x,chunk.z,0x51ba),options={domain,id:(kind,i)=>chunkEntityId(kind,chunk.x,chunk.z,i),
      counts:{stick:Math.floor(1+r()*3),stone:Math.floor(1+r()*2),mushroom:Math.floor(r()*3),pebble:Math.floor(1+r()*2)},
      grassPatches:habitat==="meadow"?Math.floor(3+r()*4):Math.floor(2+r()*3)};
    const localSeed=coordinateSeed(seed,chunk.x,chunk.z,0x9315);
    const placements=generateScatter(ownedHere("rock").map(r=>r.spec),anchors,localSeed,ownedHere("wood").map(r=>r.spec),options);
    const grass=generateGrass(anchors,placements,localSeed,options);
    for(const [kind,rows] of Object.entries(placements)){
      if(kind==="boulder")continue;
      core.placements[kind].push(...rows);
      if(profiles[kind].collectible===false)continue;
      for(const p of rows){
        const support=seededItemSurface(core.solidHulls,p);p.supportId=support.supportId;const {habitat,...row}=p;
        core.items.push({...row,...support,kind});
      }
    }
    core.grass.tufts.push(...grass.tufts);core.grass.contacts.push(...grass.contacts);
    regions.push({key:chunk.key,habitat,density});
  }
  return {...core,regions};
}
