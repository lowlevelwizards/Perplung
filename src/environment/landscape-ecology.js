// Additional landscape uses the same authored models, hulls, habitat
// sampler and item rules as camp. Source chunk IDs survive render unloads.
import { coordinateSeed,chunkRandom,woodlandDensity,landscapeNoise } from "./landscape.js";
import { campExtent,terrainExtent,playableExtent,surfaceAt,clearOfTrails,trailsInBounds,sampleLocalTrail,terrainSlope,clearOfWater,clearOfSteepTerrain } from "./terrain.js";
import { chunkSize,chunkBounds,chunkEntityId,createSpatialIndex,around,indexHulls } from "../game/spatial.js";
import { rockWorldVertices,rockGeometry } from "./rock-geometry.js";
import { placedWoodFacts,woodPlacementGeometry,rememberTreeFacts,woodForms,treeDimensions } from "./wood-geometry.js";
import { ecologyAnchors,bushRadius,habitatRules,weightedHabitat,anchorPoint,resourceAnchorId } from "./ecology.js";
import { stonePalette,rockShapes,blackberryBushScale } from "../game/catalog.js";
import { solidHull } from "../game/collision.js";
import { generateRuins } from "./ruins.js";
import {definitionForLayout} from "../game/world-definition.js";
import {createGrassCatalog} from "./grass-catalog.js";
import { seededItemSurface } from "../game/item-surfaces.js";

const families=["oak","hazel","elder"],forms=Object.keys(woodForms).filter(k=>woodForms[k].kind==="tree"),minerals=Object.values(stonePalette);
const ages=["sapling","young","adolescent","adult","elder"];
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const rockGap=habitatRules.rock.separation;
const overlap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<a.radius+b.radius+(a.kind==="rock"&&b.kind==="rock"?rockGap:0);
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
    bounds,contains(x,z,r=0){return x-r>=bounds.minX&&x+r<bounds.maxX&&z-r>=bounds.minZ&&z+r<bounds.maxZ&&Math.max(Math.abs(x),Math.abs(z))+r<playableExtent;},
    point(random){return [bounds.minX+random()*chunkSize,bounds.minZ+random()*chunkSize];},
    trail(random,edge){return sampleLocalTrail(random,segments,edge);}
  };
}
function proposals(seed,chunk){
  const {x:cx,z:cz,bounds}=chunk,r=chunkRandom(seed,cx,cz,0x671e),range=(a,b)=>a+r()*(b-a),pick=rows=>rows[Math.floor(r()*rows.length)],rows=[];
  const density=woodlandDensity(seed,(cx+.5)*chunkSize,(cz+.5)*chunkSize);
  const habitat=density<.24?"meadow":density>.49?"woodland":"grove";
  const family=families[Math.min(families.length-1,Math.floor(landscapeNoise(seed^0x51a,cx*chunkSize,cz*chunkSize,30)*families.length))];
  const count={tree:habitat==="meadow"?Math.floor(range(2,5)):habitat==="grove"?Math.floor(range(8,12)):Math.floor(range(12,16)),
    rock:Math.floor(range(1,habitat==="meadow"?4:3)),wood:habitat==="meadow"?+(r()<.40):Math.floor(range(1,3)),bush:habitat==="meadow"?Math.floor(range(.25,1.75)):habitat==="grove"?Math.floor(range(1,3)):Math.floor(range(2,4))};
  for(const [kind,n] of Object.entries(count))for(let i=0;i<n;i++){
    const id=chunkEntityId(kind,cx,cz,i),x=range(bounds.minX+.5,bounds.maxX-.5),z=range(bounds.minZ+.5,bounds.maxZ-.5);
    const priority=coordinateSeed(seed,cx,cz,Math.imul(i+1,0x51a)^(kind.charCodeAt(0)*0x7f31)),spec={id,x,z};let radius,geo;
    if(kind==="tree"){
      const initialAge=habitat==="woodland"?pick(["sapling","young","adolescent","adult","adult","adult","elder","elder"]):pick(ages),
        understory=i%7===6||(initialAge==="sapling"||initialAge==="young")&&i%3!==0,
        species=understory?(priority%3===0?"elder":"hazel"):"oak",
        age=species==="elder"?ages[(priority>>>5)%ages.length]:initialAge,
        form=species==="elder"?pick(["crooked","crooked","forked","leaning","spreading","upright"]):age==="sapling"||age==="young"?pick(["upright","leaning","spreading"]):pick(forms);
      const {height,diameter}=treeDimensions(species,age,form,r);
      Object.assign(spec,{species,age,form,family:species,seed:Math.floor(r()*2**32),diameter,height,length:height,yaw:range(0,Math.PI*2),roll:0});
      geo=woodPlacementGeometry(spec);
      radius=Math.max(...geo.collisionPositions.map(p=>Math.hypot(p[0],p[2])))*1.14+.23;
    }else if(kind==="rock"){
      const size=habitat==="meadow"&&r()<.47?range(1.45,2.8):range(.8,1.95);
      Object.assign(spec,{scale:[size*range(.83,1.14),size*range(.70,1.75),size*range(.76,1.22)],rotation:[range(-.24,.24),range(0,Math.PI*2),range(-.24,.24)],
        color:pick(minerals),burial:range(.12,.28),lean:null,shape:pick(rockShapes),bands:r()<.40,moss:r()<(habitat==="woodland"?.66:.43)});
      radius=Math.max(...rockWorldVertices(spec,surfaceAt(x,z).y).map(p=>Math.hypot(p.x-x,p.z-z)))+.12;
    }else if(kind==="wood"){
      const form=pick(["flared","weathered"]),stump=woodForms[form].kind==="stump",diameter=range(.65,1.42),height=stump?diameter*range(.35,.9):diameter;
      Object.assign(spec,{form,family,seed:Math.floor(r()*2**32),diameter,height,length:stump?diameter:range(1.45,3.45),yaw:range(0,Math.PI*2),roll:stump?0:range(-.20,.20)});
      geo=woodPlacementGeometry(spec);const placed=placedWoodFacts(spec,surfaceAt(x,z).y,geo);
      radius=Math.max(...placed.points.map(p=>Math.hypot(p.x-x,p.z-z)))+.17;
    }else{
      const width=range(.91,1.72)*blackberryBushScale,depth=width*range(.78,1.06),hue=range(-.13,.13);
      Object.assign(spec,{width,depth,height:width*range(.46,.60),yaw:range(0,Math.PI*2),layers:4+Math.floor(r()*2),seed:Math.floor(r()*2**32),color:[1+hue,range(.92,1.03),1-hue]});
      radius=bushRadius(spec)+.06;
    }
    if(!clearOfWater(x,z,radius)||!clearOfSteepTerrain(x,z,radius)||kind!=="bush"&&(Math.max(Math.abs(x),Math.abs(z))+radius+.65>=playableExtent||!clearOfTrails(x,z,radius+.06)||
       Math.hypot(...terrainSlope(x,z))>.39))continue;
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
  return rows.filter(a=>!core.query(around(a.x,a.z,a.radius+rockGap)).some(b=>overlap(a,b))&&
    !index.query(around(a.x,a.z,a.radius+rockGap)).some(b=>b!==a&&higher(b,a)&&overlap(a,b)))
    .sort(byId);
}
function hullFor(row){
  const {spec,kind,id}=row;
  if(kind==="rock"){
    const points=rockWorldVertices(spec,surfaceAt(spec.x,spec.z).y),geo=rockGeometry[spec.shape]??rockGeometry.round;
    return solidHull(points,spec.x,spec.z,{id,indices:geo.indices});
  }
  const geo=placedWoodFacts(spec,surfaceAt(spec.x,spec.z).y,row.geo??woodPlacementGeometry(spec));
  if(kind==="tree"){
    rememberTreeFacts(spec,geo);
    const h=solidHull(geo.collisionPoints,spec.x,spec.z,{id,indices:[]});
    h.surface={points:geo.points.slice(0,geo.trunkVertices),indices:geo.indices.slice(0,geo.trunkIndices)};
    h.maxY=Math.max(...h.surface.points.map(p=>p.y));h.traversable=false;
    const r=chunkRandom(spec.seed,0,0,0x5c3),tone=.94+r()*.115,hue=(r()-.5)*.07+(spec.age==="sapling"?.025:spec.age==="elder"?-.025:0);
    row.crowns=geo.crowns.map((c,j)=>{const v=.95+r()*.12;return {...c,seed:(spec.seed+j*1397)>>>0,color:[tone*v*(1+hue),tone*v,tone*v*(1-hue)]};});
    return h;
  }
  const indices=geo.indices.filter((_,i)=>!geo.indices.slice(i-i%3,i-i%3+3).some(j=>geo.surfaces[j]==="inner"));
  const h=solidHull(geo.points,spec.x,spec.z,{id,indices});h.kind=woodForms[spec.form].kind;h.yaw=spec.yaw;return h;
}

function planLandscape(seed,core){
  const chunks=landscapeChunks().map(chunk=>proposals(seed,chunk));
  const majorCore=[...core.rockHulls.map((h,i)=>({...h,kind:"rock",spec:core.placements.boulder[i],hull:h})),
    ...core.woodHulls.map((h,i)=>({...h,kind:"wood",spec:core.deadwood[i],hull:h})),
    ...core.treeHulls.map((h,i)=>({...h,kind:"tree",spec:core.trees[i],hull:h})),
    ...core.bushes.map(spec=>({x:spec.x,z:spec.z,radius:bushRadius(spec),kind:"bush",spec}))];
  if(core.version>=41)for(const row of majorCore){row.chunk=Math.floor(row.x/chunkSize)+":"+Math.floor(row.z/chunkSize);row.id=resourceAnchorId(row.hull??row.spec);}
  const ruins=generateRuins(seed,majorCore,definitionForLayout(core).geography),reservations=[
    ...ruins.sites.flatMap(site=>[{x:site.x,z:site.z,radius:1.85},{...site.entry,radius:.88},{...site.cache,radius:.62}]),
    ...ruins.parts.map(p=>({...p,radius:Math.max(...rockWorldVertices(p,surfaceAt(p.x,p.z).y).map(q=>Math.hypot(q.x-p.x,q.z-p.z)))+.12}))
  ].map(row=>({...row,kind:"ruin"}));
  // Resolve primary trees, stumps and rocks first. Other proposals are
  // dependent scenery, not competitors that can evict their anchors.
  const primary=[],companions=[],bushRows=[],understoryRows=[];
  for(const c of chunks){
    const rocks=c.rows.filter(r=>r.kind==="rock");
    primary.push(...c.rows.filter(r=>r.kind!=="rock"&&r.kind!=="bush"&&(r.kind!=="tree"||r.spec.species==="oak")),...rocks.slice(0,1));
    understoryRows.push(...c.rows.filter(r=>r.kind==="tree"&&r.spec.species!=="oak"));
    companions.push(...rocks.slice(1));bushRows.push(...c.rows.filter(r=>r.kind==="bush"));
  }
  const accepted=resolveLandscapeProposals(primary,[...majorCore,...reservations]),occupied=[...majorCore,...reservations,...accepted];
  const occupiedIndex=createSpatialIndex(6);
  function reserve(row){occupied.push(row);occupiedIndex.set(row,row,around(row.x,row.z,row.radius));}
  for(const row of occupied)occupiedIndex.set(row,row,around(row.x,row.z,row.radius));
  const boundsByChunk=new Map(chunks.map(c=>[c.chunk.key,c.chunk.bounds]));
  function valid(row,x,z){
    const b=boundsByChunk.get(row.chunk);
    return (!b||x>=b.minX+.10&&x<b.maxX-.10&&z>=b.minZ+.10&&z<b.maxZ-.10)&&
      Math.max(Math.abs(x),Math.abs(z))+row.radius+.65<playableExtent&&clearOfTrails(x,z,row.radius+.10)&&clearOfWater(x,z,row.radius)&&clearOfSteepTerrain(x,z,row.radius)&&
      Math.hypot(...terrainSlope(x,z))<.36&&!occupiedIndex.query(around(x,z,row.radius+rockGap)).some(other=>overlap({...row,x,z},other));
  }
  function placeNear(row,parents,r,gap){
    for(let i=0;i<24&&parents.length;i++){
      const parent=parents[Math.floor(r()*parents.length)],a=r()*Math.PI*2;
      const [x,z]=anchorPoint(parent,a,row.radius,gap[0]+r()*(gap[1]-gap[0]));
      if(valid(row,x,z)){row.x=row.spec.x=x;row.z=row.spec.z=z;return parent;}
    }
    return null;
  }
  function nearby(row,kind,range=12){
    return occupiedIndex.query(around(row.x,row.z,range)).filter(p=>p.kind===kind);
  }
  for(const row of companions.sort(byId)){
    const r=chunkRandom(row.priority,0,0,0xa19),parents=nearby(row,"rock",16).sort((a,b)=>b.radius-a.radius);
    const parent=r()<.85?placeNear(row,parents.slice(0,5),r,habitatRules.rock.gap):null;
    if(!parent&&!valid(row,row.x,row.z))continue;
    if(parent&&r()<.96)row.spec.color=parent.spec.color;
    accepted.push(row);reserve(row);
  }
  // Hazel and elder fill remaining pockets without evicting the oak canopy.
  for(const row of understoryRows.sort(byId)){
    const r=chunkRandom(row.priority,0,0,0x621),parents=nearby(row,"tree",12).filter(p=>p.spec.species==="oak");
    const elder=row.spec.species==="elder";
    const parent=r()<(elder?.45:.68)?placeNear(row,parents,r,elder?[.75,2.25]:[.35,1.50]):null;
    if(!parent&&!valid(row,row.x,row.z))continue;
    accepted.push(row);reserve(row);
  }
  // Fallen trunks radiate from their parent stump and inherit its family.
  // Keep their original source IDs even if the branch reaches a border.
  for(const stump of accepted.filter(r=>r.kind==="wood").sort(byId)){
    const r=chunkRandom(stump.spec.seed,0,0,0x7fa1);if(r()>.83)continue;
    const diameter=stump.spec.diameter*(.64+r()*.28),length=1.45+r()*1.9,
      id=stump.id+":fallen",spec={id,x:0,z:0,form:r()<.44?"hollow":"fallen",family:stump.spec.family,seed:Math.floor(r()*2**32),diameter,height:diameter,length,yaw:r()*Math.PI*2,roll:(r()-.5)*.32};
    const local=woodPlacementGeometry(spec),shape=placedWoodFacts(spec,0,local),radius=Math.max(...shape.points.map(p=>Math.hypot(p.x,p.z)))+.20;
    const heading=r()*Math.PI*2;
    for(let i=0;i<12;i++){
      const a=heading+i*Math.PI/6,distance=stump.radius+radius+habitatRules.log.gap[0]+r()*(habitatRules.log.gap[1]-habitatRules.log.gap[0]);
      if(distance>=4.48)continue;
      const x=stump.x+Math.cos(a)*distance,z=stump.z+Math.sin(a)*distance;
      const row={id,x,z,radius,priority:stump.priority,kind:"wood",spec:{...spec,x,z,yaw:Math.atan2(x-stump.x,z-stump.z)+(r()-.5)*.42},chunk:stump.chunk,geo:local};
      if(!valid(row,x,z))continue;
      accepted.push(row);reserve(row);break;
    }
  }
  // Understory is added after solids. A weighted grove/rock preference
  // still leaves occasional independent meadow shrubs.
  for(const row of bushRows.sort(byId)){
    const r=chunkRandom(row.priority,0,0,0xb054),kind=weightedHabitat(r,habitatRules.bush.weights);
    let parent=kind==="meadow"?null:placeNear(row,nearby(row,kind,14),r,habitatRules.bush.gap);
    if(!parent&&kind==="tree")parent=placeNear(row,nearby(row,"rock",14),r,habitatRules.bush.gap);
    if(!parent&&!valid(row,row.x,row.z))continue;
    accepted.push(row);reserve(row);
  }
  accepted.sort(byId);
  const index=createSpatialIndex(6);
  for(const row of [...majorCore,...accepted]){
    if(row.kind!=="bush")row.hull??=hullFor(row);
    index.set(row,row,around(row.x,row.z,row.radius));
  }
  for(const h of ruins.hulls){const row={...h,kind:"ruin",hull:h,chunk:Math.floor(h.x/chunkSize)+":"+Math.floor(h.z/chunkSize)};index.set(row,row,h);}
  const owned=kind=>accepted.filter(r=>r.kind===kind),rocks=owned("rock"),wood=owned("wood"),trees=owned("tree"),bushes=owned("bush");
  core.placements.boulder.push(...rocks.map(r=>r.spec));core.rockHulls.push(...rocks.map(r=>r.hull));core.woodHulls.push(...wood.map(r=>r.hull));core.treeHulls.push(...trees.map(r=>r.hull));
  core.deadwood.push(...wood.map(r=>r.spec));core.trees.push(...trees.map(r=>r.spec));core.treeCrowns.push(...trees.flatMap(r=>r.crowns));core.bushes.push(...bushes.map(r=>r.spec));
  core.ruins=ruins.parts;core.landmarks=ruins.sites;core.ruinHulls=ruins.hulls;
  core.solidHulls=[...core.rockHulls,...core.woodHulls,...core.treeHulls,...core.ruinHulls];indexHulls(core.solidHulls);
  // Primary outer props can extend across the campsite boundary. The camp
  // was generated first, so reject only its grass that meets those hulls.
  const outside=ecologyAnchors(rocks.map(r=>r.spec),bushes.map(r=>r.spec),rocks.map(r=>r.hull),wood.map(r=>r.hull),trees.map(r=>r.hull)),removed=new Set();
  core.grass.tufts=core.grass.tufts.filter(t=>{
    if(t.rootY!=null||outside.clear(t.x,t.z,t.width*.5+Math.abs(t.bend)+Math.abs(t.lean)))return true;
    removed.add(t.x+":"+t.z);return false;
  });
  if(removed.size)core.grass.contacts=core.grass.contacts.filter(c=>!removed.has(c[0]+":"+c[1]));
  // The macro geography is resolved once; compact source facts, not the
  // temporary proposal geometry or a renderer, own each chunk.
  for(const row of accepted){delete row.geo;delete row.crowns;}
  return {chunks,index};
}

export function expandLandscape(seed,core,{generateScatter,generateGrass,profiles}){
  const {chunks,index}=planLandscape(seed,core),regions=[],recipes=[];
  const middle=[];
  if(core.version>=41)for(let z=-2;z<2;z++)for(let x=-2;x<2;x++){
    if(x>=-1&&x<1&&z>=-1&&z<1)continue;
    const density=woodlandDensity(seed,(x+.5)*chunkSize,(z+.5)*chunkSize);
    middle.push({chunk:{x,z,key:x+":"+z,bounds:chunkBounds(x,z)},density,habitat:density<.24?"meadow":density>.49?"woodland":"grove",core:true});
  }
  const reserved=core.version>=41?core.items.map(p=>[p.x,p.z,Math.max(.18,p.scale[0]*.55)]):null;
  const claimed=core.version>=41?Object.fromEntries(["stick","stone","mushroom"].map(k=>[k,new Set(core.placements[k].map(p=>p.anchorId).filter(Boolean))])):null;
  for(const c of [...middle,...chunks]){
    const {chunk,habitat,density}=c,{bounds}=chunk,domain=makeDomain(bounds);
    const local=index.query({minX:bounds.minX-4,maxX:bounds.maxX+4,minZ:bounds.minZ-4,maxZ:bounds.maxZ+4})
      .sort((a,b)=>Number(b.chunk===chunk.key)-Number(a.chunk===chunk.key));
    const group=kind=>local.filter(r=>r.kind===kind),ownedHere=kind=>group(kind).filter(r=>r.chunk===chunk.key);
    const localRocks=group("rock"),localWood=group("wood"),localTrees=group("tree");
    const anchorFacts=[localRocks.map(r=>r.spec),group("bush").map(r=>r.spec),localRocks.map(r=>r.hull),localWood.map(r=>r.hull),localTrees.map(r=>r.hull),group("ruin").map(r=>r.hull)];
    const anchors=ecologyAnchors(...anchorFacts);
    const r=chunkRandom(seed,chunk.x,chunk.z,0x51ba),options={domain,worldSeed:seed,id:(kind,i)=>chunkEntityId(kind,chunk.x,chunk.z,i),
      ownsAnchor:new Set(local.filter(row=>row.chunk===chunk.key).map(row=>row.id)),
      counts:{stick:Math.floor(r()*2.2),stone:Math.floor(r()*1.8),mushroom:+(r()<.55),pebble:Math.floor(1+r()*2)}};
    if(core.version>=41){
      const patch=chunkRandom(seed,chunk.x,chunk.z,0x87b3),rich=patch()<.55;
      if(c.core)options.counts={stick:+(rich||patch()<.35),stone:+(patch()<.58),mushroom:+(rich||patch()<.25),pebble:Math.floor(patch()*3)};
      else if(!rich){for(const k of ["stick","stone","mushroom"])if(patch()<.15)options.counts[k]=0;}
      options.claimed=claimed;
      options.occupied=reserved.filter(p=>domain.contains(p[0],p[1])||p[0]>=bounds.minX-2&&p[0]<bounds.maxX+2&&p[1]>=bounds.minZ-2&&p[1]<bounds.maxZ+2);
    }
    const localSeed=coordinateSeed(seed,chunk.x,chunk.z,0x9315);
    const placements=generateScatter(ownedHere("rock").map(r=>r.spec),anchors,localSeed,ownedHere("wood").map(r=>r.spec),options);
    // Grass needs the original local allocation (before later stick-to-
    // branch conversions), but does not need to allocate tufts yet.
    const pad=Math.max(0,...ownedHere("rock").map(r=>r.radius))+.1;
    const sourceBounds={minX:bounds.minX-pad,minZ:bounds.minZ-pad,maxX:bounds.maxX+pad,maxZ:bounds.maxZ+pad};
    if(!c.core)recipes.push({key:chunk.key,bounds:sourceBounds,groundBounds:bounds,make:()=>generateGrass(ecologyAnchors(...anchorFacts),placements,localSeed,options)});
    for(const [kind,rows] of Object.entries(placements)){
      if(kind==="boulder")continue;
      core.placements[kind].push(...rows);
      if(profiles[kind].collectible===false)continue;
      for(const p of rows){
        const support=seededItemSurface(core.solidHulls,p);p.supportId=support.supportId;const {habitat,anchorId,...row}=p;
        core.items.push({...row,...support,kind});
        if(reserved)reserved.push([p.x,p.z,Math.max(.18,p.scale[0]*.55)]);
      }
    }
    if(!c.core)regions.push({key:chunk.key,habitat,density});
  }
  core.grass=createGrassCatalog(core.grass,recipes);
  return {...core,regions};
}
