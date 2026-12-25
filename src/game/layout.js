import { expandLandscape } from "../environment/landscape-ecology.js";
import { indexHulls } from "./spatial.js";
import { randomStream, sampleAnnulus, createAnchorSampler } from "../environment/generation.js";
import { ecologyAnchors, habitatSampler, bushRadius, createCrownSampler, reachableCrown } from "../environment/ecology.js";
import { rockWorldVertices, sampleRockTop } from "../environment/rock-geometry.js";
import { placedWood, woodGeometry, woodForms, woodFamilies, treeAges } from "../environment/wood-geometry.js";
import { seededItemSurface } from "./item-surfaces.js";
import { bodyRadius, rockColliders, solidHull } from "./collision.js";
import { stickSize, potSize, stonePalette, rockShapes } from "./catalog.js";

import { groundY,clearingSize,clearingEdge,surfaceAt,clearOfTrails,sampleTrail } from "../environment/terrain.js";
export { groundY,clearingSize,clearingLift,clearingCoverage,surfaceAt } from "../environment/terrain.js";
export const layoutVersion=9,defaultSeed=0;
export const spawn={x:-1.55,z:-.2,yaw:0};
export const firepitId="campfire-0",firepitScale=.66,firepitRadius=1.15*firepitScale;
const terrain={kindAt:(x,z)=>surfaceAt(x,z).kind,edgeAt:a=>(clearingEdge(a)-.085)*clearingSize/2,edgeRadius:clearingSize/2,sampleTrail};
const potSpot=[-2.25,2.75];
const grassHabitats=[["rock",25],["bush",25],["wood",12],["tree",10],["meadow",20],["edge",13]];

// Atlas pixel bounds include a small transparent margin; the lower edge anchors each tuft.
export const cells = [
  [29, 41, 222, 222], [283, 35, 475, 222],
  [32, 286, 219, 476], [281, 305, 483, 476]
];


export function generateGrass(anchors,placements,seed=0,options=null){
  const tufts=[],contacts=[];
  const random=randomStream((1739^seed)>>>0),variety=randomStream((9137^seed)>>>0);
  const occupied=propFootprints(placements);
  const sampler=habitatSampler(random,anchors,options?{...terrain,domain:options.domain}:terrain,occupied);
  function tuft(x, z, height, cell,habitat,rootY=null) {
    const [left, top, right, bottom] = cell;
    // Independent width and height, both centered on the requested 18% increase.
    const width = height * (right - left) / (bottom - top) * (1.18 + (variety() - 0.5) * 0.24);
    height *= 1.18 + (variety() - 0.5) * 0.24;
    const bend = height * (variety() - 0.5) * 0.28;
    const lean = width * (variety() - 0.5) * 0.20;
    const clearance=width*.50+Math.abs(bend)+Math.abs(lean);
    if(rootY==null&&(options&&!options.domain.contains(x,z,clearance)||surfaceAt(x,z).kind!=="grass"||!sampler.free(x,z,clearance)||
       tufts.some(p=>(p.x-x)**2+(p.z-z)**2<.14**2)))return false;

    const hue = variety() * 2 - 1;
    const brightness = 1 + (variety() - 0.5) * 0.14 + hue * 0.055;
    const color = [brightness * (1 + hue * 0.14), brightness, brightness * (1 - hue * 0.18), 1];
    tufts.push({x,z,width,height,bend,lean,cell,color,habitat,...(rootY==null?{}:{rootY})});
    if(rootY==null)contacts.push([x,z,width*.77,width*.62,.32]);return true;
  }
  // A mixture of open meadow patches, prop skirts and smaller grass
  // at the actual painted dirt boundary. Individual tufts still clear props.
  for(let patch=0;patch<(options?.grassPatches??24);patch++){
    const center=sampler.sample(grassHabitats,.15,11.4,[.14,.75],false);if(!center)continue;
    const count=3+Math.floor(random()*3),edge=center.habitat==="edge";
    let placed=0;
    for(let attempt=0;attempt<count*9&&placed<count;attempt++){
      const [dx,dz]=sampleAnnulus(random,0,edge?.38:.58);
      const height=edge?.17+random()*.11:.30+random()*.20;
      if(tuft(center.x+dx,center.z+dz,height,cells[Math.floor(random()*cells.length)],center.habitat))placed++;
    }
  }
  // Non-mossy stones occasionally get a small crown tuft too. Mossy
  // stones already get color-matched shoots from their pigment renderer.
  for(const rock of placements.boulder)if(!rock.moss&&random()<.30){
    const point=sampleRockTop(rock,surfaceAt(rock.x,rock.z).y,random);
    if(point.y>surfaceAt(rock.x,rock.z).y+.06&&!placements.mushroom.some(m=>Math.hypot(m.x-point.x,m.z-point.z)<.22))
      tuft(point.x,point.z,.13+random()*.07,cells[Math.floor(random()*cells.length)],"rockTop",point.y-.022);
  }

  return {tufts,contacts};
}
// Per-family authored settings. Depth is a fraction of actual rotated height.
// Habitat weights are authored per family; other fields describe grounding and appearance.
export const profiles = {
  pebble:   { align:1, collectible: false, count: 18, habitats: [["rock",53],["dirt",37],["meadow",10]], bury: [0,0],       shadow: [0.80,0.85,0.25], colors: true },
  stick:    { align:1, count: 17, habitats: [["bush",29],["wood",37],["tree",20],["dirt",10],["meadow",4]], bury: [0.12,0.28], shadow: [1.02,0.58,0.34] },
  stone:    { align:.65, count: 17, habitats: [["rock",57],["dirt",33],["meadow",10]], bury: [0.23,0.43], shadow: [0.86,0.80,0.37], colors: true },
  mushroom: { align:.12, count: 13, habitats: [["rock",19],["bush",16],["wood",43],["tree",19],["meadow",3]], bury: [0.05,0.15], shadow: [0.86,0.83,0.33] },
  pot: {align:.78,count:1,bury:[0,0],shadow:[.80,.65,.36]},
  boulder: {collectible:false,count:12,bury:[.12,.28],shadow:[.66,.62,.50],colors:true}
};

export function generateScatter(rocks,anchors,seed=0,wood=[],options=null){
  let random,details;
  function family(salt){random=randomStream((6823^seed^salt)>>>0);details=randomStream((1597^seed^salt)>>>0);}
  const range = (min, max) => min + random() * (max - min);
  const vary = (min,max) => min + details() * (max-min);
  const turn = () => range(0, Math.PI * 2);
  const occupied=options?[]:[[0,0,1.28],[spawn.x,spawn.z,.36],[...potSpot,.62]];
  const anchor=habitatSampler(()=>random(),anchors,options?{...terrain,domain:options.domain}:terrain,occupied);
  const count=kind=>options?.counts[kind]??profiles[kind].count;
  const placements=Object.fromEntries(Object.keys(profiles).map(kind=>[kind,[]]));
  placements.boulder=rocks;
  const minerals = Object.values(stonePalette);
  const mineral = () => minerals[Math.floor(random() * minerals.length)];
  function place(kind, x, z, scale, rotation, color = null,habitat=null,surfaceY=null) {
    const profile = profiles[kind];
    const burial = vary(...profile.bury);
    const lean = kind === "mushroom" ? [vary(-0.16,0.16),vary(-0.16,0.16)] : null;
    placements[kind].push({x,z,scale,rotation,color,burial,lean,habitat,...(options?{id:options.id(kind,placements[kind].length)}:{}),...(surfaceY==null?{}:{surfaceY})});
  }
  const groundAnchor=(kind,index,radius,max=12)=>{
    const habitat=!options&&kind==="stick"&&index<3?[["dirt",100],["bush",0],["meadow",0]]:options&&kind==="mushroom"?[["wood",75],["rock",10],["bush",8],["tree",6],["meadow",1]]:profiles[kind].habitats;
    return anchor.sample(habitat,radius,!options&&kind==="stick"&&index<3?clearingSize/2:max);
  };
  family(17);
  for (let i = 0; i < count("stick"); i++) {
    const length=range(stickSize.length-stickSize.variation,stickSize.length+stickSize.variation),yaw=turn();
    const p = groundAnchor("stick",i,length*0.9);
    if (!p) continue;
    place("stick", p.x,p.z, [length,range(stickSize.thickness-.04,stickSize.thickness+.04),range(stickSize.thickness-.04,stickSize.thickness+.04)],
      [Math.PI/2 + range(-0.16,0.16),yaw,range(-0.05,0.05)],null,p.habitat);
  }
  family(31);
  for (let i = 0; i < count("stone"); i++) {
    const size = range(0.26,0.53), width = size*range(0.8,1.25), depth = size*range(0.75,1.2);
    const p = groundAnchor("stone",i,size*0.75);
    if (!p) continue;
    place("stone", p.x,p.z, [width,size*range(0.55,1.25),depth],
      [range(-0.16,0.16),turn(),range(-0.16,0.16)], mineral(),p.habitat);
  }
  family(53);
  for (let i = 0; i < count("mushroom"); i++) {
    const center = groundAnchor("mushroom",i,.46,i<7?8.5:12);
    if (!center) continue;
    const count = random()<0.54 ? 2 : 1, direction = turn();
    const {x,z,habitat} = center;
    for (let member=0; member<count; member++) {
      const offset = count===1 ? 0 : (member-0.5)*0.36;
      const size = member===0 ? range(0.28,0.43) : range(0.19,0.31);
      if(options&&(!options.domain.contains(x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,size*.5)||!anchors.clear(x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,size*.5)))continue;
      // Yaw remains random; tilt sets the cap plane while lean varies the stem separately.
      place("mushroom", x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,
        [size,size*range(0.87,1.15),size], [range(-0.18,0.18),turn(),range(-0.18,0.18)],null,habitat);
    }
  }

  // Occasionally place one mushroom on a low, reachable crown. A
  // player must be able to stand outside the rock and reach it without climbing.
  family(61);
  for(let i=0,planted=0;i<rocks.length&&planted<2;i++){
    const rock=rocks[i],hull=anchors.rock[i],surface=surfaceAt(rock.x,rock.z).y;
    if(planted&&random()>.65)continue;
    const points=rockWorldVertices(rock,surface);
    for(let attempt=0;attempt<16;attempt++){
      const p=sampleRockTop(rock,surface,random,points);
      if(p.y<surface+.06||p.y>surface+.40)continue;
      if(!reachableCrown(p,hull,anchors,bodyRadius))continue;
      if(placements.mushroom.some(m=>Math.hypot(m.x-p.x,m.z-p.z)<.34))continue;
      const size=range(.24,.32);
      place("mushroom",p.x,p.z,[size,size,size],[range(-.10,.10),turn(),range(-.10,.10)],null,"rockTop",p.y);
      planted++;break;
    }
  }

  // Grow fungi on actual exposed deadwood crowns. Favor low accessible
  // surfaces, keeping the ordinary collectible/stack/transfer rules.
  family(67);
  for(let i=0;i<wood.length;i++){
    const w=wood[i],hull=anchors.wood[i],surface=surfaceAt(w.x,w.z).y;
    if(random()>.90)continue;
    const crown=createCrownSampler(placedWood(w,surface));
    for(let attempt=0;attempt<64;attempt++){
      const x=range(hull.minX,hull.maxX),z=range(hull.minZ,hull.maxZ);
      const p=crown(x,z);
      if(!p||p.y<surface+.12||p.y>surface+.62||!reachableCrown(p,hull,anchors,bodyRadius))continue;
      if(placements.mushroom.some(m=>Math.hypot(m.x-x,m.z-z)<.34))continue;
      const size=range(.23,.32);
      place("mushroom",x,z,[size,size*range(.92,1.10),size],[range(-.10,.10),turn(),range(-.10,.10)],null,"woodTop",p.y);
      break;
    }
  }

  family(71);
  // Sparse groups of tiny, slightly raised stones on both bare dirt and grass.
  for (let patch = 0; patch < count("pebble"); patch++) {
    const center = groundAnchor("pebble",patch,0.38);
    if (!center) continue;
    const {x,z,habitat} = center, count = 3 + Math.floor(random()*4), phase = turn();
    for (let i = 0; i < count; i++) {
      const angle = phase + i/count*Math.PI*2 + range(-0.20,0.20);
      const radius = range(0.07,0.24);
      const width = range(0.055,0.145), depth = width*range(0.60,1.05);
      if(options&&(!options.domain.contains(x+Math.cos(angle)*radius,z+Math.sin(angle)*radius,width*.5)||!anchors.clear(x+Math.cos(angle)*radius,z+Math.sin(angle)*radius,width*.5)))continue;
      place("pebble", x+Math.cos(angle)*radius, z+Math.sin(angle)*radius,
        [width,range(0.035,0.085),depth], [range(-0.13,0.13),turn(),range(-0.13,0.13)],
        mineral(),habitat);
    }
  }
  family(89);
  if(!options)place("pot",...potSpot,[potSize,potSize,potSize],[0,0,0],null,"camp");
  return placements;
}
// Approximate ground footprints for later decorative placement, independent of item generation.
function propFootprints(placements){
  return Object.entries(placements).filter(([kind])=>kind!=="boulder").flatMap(([kind,rows])=>rows.map(({x,z,scale})=>
    [x,z,kind==="pot"?.62:kind==="stick"?scale[0]*.80:Math.max(scale[0],scale[2])*.55]));
}
// Major props own their footprints before smaller ecology is placed.
export function generateBushes(clearingRadius,rockHulls,seed=0){
  const random=randomStream((52741^seed)>>>0);
  const occupied=[...rockHulls.map(r=>[r.x,r.z,r.radius]),[...potSpot,.62]];
  const anchor=createAnchorSampler(random,occupied,clearOfTrails), bushes=[];
  for(let i=0;i<23;i++){
    const size=(.68+random()*.50)*1.4, depth=size*(.78+random()*.28);
    const radius=bushRadius({width:size,depth});
    const spot=anchor(clearingRadius+.20+radius,i<10?7.4:11.8,radius)??anchor(clearingRadius+.20+radius,12.4,radius);
    if(!spot)continue;
    const [x,z]=spot;
    const hue=random()*2-1;
    bushes.push({x,z,width:size,depth,height:size*(.46+random()*.14),yaw:random()*Math.PI*2,
      layers:4+Math.floor(random()*2),seed:Math.floor(random()*4294967296),
      color:[1+hue*.13, .92+random()*.11,1-hue*.13]});
  }
  return bushes;
}
// Larger permanent stones use the same mineral palette and grounding as loose stones,
// but occupy a separate static batch and are not inventory items.
export function generateBoulders(clearingRadius,seed=0){
  const random=randomStream((96319^seed)>>>0),range=(a,b)=>a+(b-a)*random();
  const occupied=[[...potSpot,.62]];
  const anchor=createAnchorSampler(random,occupied,clearOfTrails),rocks=[];
  const minerals=Object.values(stonePalette),profile=profiles.boulder;
  const appearance=randomStream((94303^seed)>>>0);
  for(let i=0;i<profile.count;i++){
    const large=i<5,size=large?range(1.65,2.65):range(.75,1.40);
    const width=size*range(.83,1.14),depth=size*range(.76,1.22);
    const rock={x:0,z:0,scale:[width,size*range(.70,1.75),depth],
      rotation:[range(-.24,.24),range(0,Math.PI*2),range(-.24,.24)],
      color:minerals[Math.floor(random()*minerals.length)],burial:range(...profile.bury),lean:null,
      shape:rockShapes[(i+seed%rockShapes.length)%rockShapes.length],
      bands:appearance()<.40,moss:appearance()<.43};
    const radius=Math.max(...rockWorldVertices(rock).map(p=>Math.hypot(p.x,p.z)))+.06;
    const spot=anchor(clearingRadius+radius+.20,i<7?8.5:13,radius)??anchor(clearingRadius+radius+.20,13,radius);
    if(spot){[rock.x,rock.z]=spot;rocks.push(rock);}
  }
  return rocks;
}

// Deadwood has its own seeded stream, authored forms and species palette.
// Place the large landmarks first; smaller plants use their actual hulls.
function generateDeadwood(rocks,seed){
  const random=randomStream((83261^seed)>>>0),range=(a,b)=>a+random()*(b-a);
  const occupied=[...rocks.map(r=>[r.x,r.z,r.radius]),[...potSpot,.62]];
  const anchor=createAnchorSampler(random,occupied,clearOfTrails),specs=[],hulls=[],families=Object.keys(woodFamilies);
  // The stump comes first; its fallen trunk inherits the same family.
  // Broad independent length/diameter/height ranges avoid a row of clones.
  const forms=["flared","weathered","flared","weathered","hollow","fallen","hollow"];
  const stumps=[];
  for(let i=0;i<forms.length;i++){
    const form=forms[i],stump=woodForms[form].kind==="stump";
    const parent=stump?null:stumps[(i-4)%Math.max(1,stumps.length)];
    const family=parent?.spec.family??families[(i+seed%families.length)%families.length];
    const diameter=stump?range(.70,1.48):parent?parent.spec.diameter*(i===4?range(.43,.59):range(.64,.93)):range(.60,1.22);
    const height=stump?diameter*range(.34,.96):diameter;
    const spec={form,family,seed:Math.floor(random()*2**32),
      x:0,z:0,diameter,height,length:stump?diameter:range(1.42,3.48),yaw:range(0,Math.PI*2),roll:stump?0:range(-.20,.20)};
    const local=placedWood(spec).points,radius=Math.max(...local.map(p=>Math.hypot(p.x,p.z)))+.17;
    const min=clearingSize/2+radius*.4;
    let spot=null;
    if(parent){
      // Try the matching tree first, then the other nearby tree families
      // before falling back to isolated deadwood.
      for(const tree of [parent,...stumps.filter(t=>t!==parent)]){
        spot=anchor(min,13,radius,tree.hull);
        if(spot){spec.family=tree.spec.family;break;}
      }
    }
    spot??=anchor(min,i<3?8.4:12.4,radius)??anchor(min,14,radius);
    if(spot&&!stump){
      const neighbor=stumps.filter(t=>Math.hypot(t.spec.x-spot[0],t.spec.z-spot[1])<4.5)
        .sort((a,b)=>Math.hypot(a.spec.x-spot[0],a.spec.z-spot[1])-Math.hypot(b.spec.x-spot[0],b.spec.z-spot[1]))[0];
      if(neighbor&&!stumps.some(t=>t.spec.family===spec.family&&Math.hypot(t.spec.x-spot[0],t.spec.z-spot[1])<4.5))spec.family=neighbor.spec.family;
    }
    if(!spot)continue;
    [spec.x,spec.z]=spot;specs.push(spec);
    const geo=placedWood(spec,surfaceAt(spec.x,spec.z).y),indices=geo.indices.filter((_,i)=>{
      const a=i-i%3;
      return !geo.indices.slice(a,a+3).some(j=>geo.surfaces[j]==="inner");
    });
    const hull=solidHull(geo.points,spec.x,spec.z,{id:"wood-"+hulls.length,indices});
    hulls.push(hull);
    if(stump)stumps.push({spec,hull});
  }
  return {specs,hulls};
}

// Seeded groves use existing wood families. Reserve trunk/root footprints
// separately from their leafy overhang, keeping paths and the camp open.
function generateTrees(rocks,wood,seed){
  const random=randomStream((47193^seed)>>>0),range=(a,b)=>a+random()*(b-a);
  const occupied=[...rocks,...wood.hulls].map(h=>[h.x,h.z,h.radius]);
  let sector=null;
  const anchor=createAnchorSampler(random,occupied,(x,z,radius)=>clearOfTrails(x,z,radius)&&
    (sector===null||Math.cos(Math.atan2(z,x)-sector)>.66)),specs=[],hulls=[],crowns=[],groves=[];
  const forms=Object.keys(woodForms).filter(f=>woodForms[f].kind==="tree"),families=Object.keys(woodFamilies);
  const ages=["adult","adolescent","adult","elder","young","sapling","adult","adolescent","young","elder",
    "adult","sapling","young","adolescent","elder","adult","adolescent","sapling","young","adult",
    "adolescent","elder","young","sapling","adolescent","adult","young","adolescent","sapling"];
  for(let i=0;i<ages.length;i++){
    const age=ages[i],growth=treeAges[age],small=age==="sapling"||age==="young";
    const form=small?["upright","leaning","spreading"][i%3]:forms[(i+seed%forms.length)%forms.length];
    const group=groves.at(-1),neighbor=i>=4&&i%4!==0?group:null;
    const family=neighbor?.family??families[Math.floor(random()*families.length)];
    const height=range(...growth.height)*(form==="upright"?1.06:form==="crooked"?.94:1);
    const diameter=height*range(...growth.width),spec={age,form,family,seed:Math.floor(random()*2**32),
      x:0,z:0,diameter,height,length:height,yaw:range(0,Math.PI*2),roll:0};
    const local=woodGeometry(spec),rootRadius=Math.max(...local.collisionPositions.map(p=>Math.hypot(p[0],p[2])));
    const radius=Math.max(small?.47:1.05,rootRadius*1.12+.20),min=i<14?4.9:10,max=i<7?9.6:i<14?13.2:21.3;
    // The first few landmarks spread around the clearing; later ones
    // gather into irregular groves instead of forming a uniform ring.
    sector=i<4?Math.PI*.25+i*Math.PI*.5:null;
    let spot=(neighbor?anchor(min,max,radius,neighbor):null)??anchor(min,max,radius);
    sector=null;
    spot??=anchor(min,max,radius)??anchor(6,13.2,radius)??anchor(7,21.3,radius);
    if(!spot)continue;
    [spec.x,spec.z]=spot;
    // Nearby stumps retain their own matching tree color, forming a coherent grove.
    const stump=wood.specs.filter(w=>woodForms[w.form].kind==="stump"&&Math.hypot(w.x-spec.x,w.z-spec.z)<4.8)
      .sort((a,b)=>Math.hypot(a.x-spec.x,a.z-spec.z)-Math.hypot(b.x-spec.x,b.z-spec.z))[0];
    if(stump)spec.family=stump.family;
    const geo=placedWood(spec,surfaceAt(spec.x,spec.z).y,spec.family===family?local:woodGeometry(spec));
    // Store the real central trunk mesh for visual ray/support queries,
    // while movement uses only its lower, body-height cross sections.
    const hull=solidHull(geo.collisionPoints,spec.x,spec.z,{id:"tree-"+specs.length,indices:[]});
    hull.surface={points:geo.points.slice(0,geo.trunkVertices),indices:geo.indices.slice(0,geo.trunkIndices)};
    hull.maxY=Math.max(...hull.surface.points.map(p=>p.y));hull.traversable=false;
    specs.push(spec);hulls.push(hull);
    if(!neighbor)groves.push({x:spec.x,z:spec.z,radius,family:spec.family});
    const hue=range(-.095,.095)+(age==="sapling"?.065:age==="elder"?-.065:0),tone=range(.91,1.06)*(age==="sapling"?1.08:age==="elder"?.94:1);
    for(const [j,c] of geo.crowns.entries()){
      const variation=range(.95,1.07);
      crowns.push({...c,seed:(spec.seed+j*1397)>>>0,color:[tone*variation*(1+hue),tone*variation,tone*variation*(1-hue)]});
    }
  }
  return {specs,hulls,crowns};
}

export function generateCampLayout(seed=defaultSeed){
  const rocks=generateBoulders(clearingSize/2,seed);
  const rockHulls=rockColliders(rocks);
  // Reserve matched deadwood groves before filling their gaps with bushes.
  const wood=generateDeadwood(rockHulls,seed);
  const trees=generateTrees(rockHulls,wood,seed);
  const bushes=generateBushes(clearingSize/2,[...rockHulls,...wood.hulls,...trees.hulls],seed);
  const anchors=ecologyAnchors(rocks,bushes,rockHulls,wood.hulls,trees.hulls);
  const placements=generateScatter(rocks,anchors,seed,wood.specs);
  const grass=generateGrass(anchors,placements,seed);
  const solidHulls=[...rockHulls,...wood.hulls,...trees.hulls];
  const items=Object.entries(placements).filter(([kind])=>profiles[kind].collectible!==false).flatMap(([kind,rows])=>rows.map((p,i)=>{
    const support=seededItemSurface(solidHulls,p);p.supportId=support.supportId;const {habitat,...row}=p;
    return {...row,...support,id:kind+"-"+i,kind};
  }));
  return {seed,version:layoutVersion,grass,placements,items,bushes,rockHulls,deadwood:wood.specs,woodHulls:wood.hulls,trees:trees.specs,treeHulls:trees.hulls,treeCrowns:trees.crowns,solidHulls};
}

export function generateLayout(seed=defaultSeed){
  const core=generateCampLayout(seed);
  return expandLandscape(seed,core,{generateScatter,generateGrass,profiles});
}
