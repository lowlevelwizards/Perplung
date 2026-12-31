import {addCaveDiscoveries,addHollowDiscoveries} from "./dungeon-layout.js";
import {addForkedSticks,addDiscoveries,addWoodlandLitter} from "./dowsing.js";
import { addCrossingAnchors } from "./rope.js";
import { addCampsites } from "../environment/campsites.js";
import { addBaskets } from "./crafting.js";
import { addForage } from "../environment/forage.js";
import { expandLandscape } from "../environment/landscape-ecology.js";
import { indexHulls } from "./spatial.js";
import { randomStream, sampleAnnulus, createAnchorSampler, footprintIndex } from "../environment/generation.js";
import { ecologyAnchors, habitatSampler, bushRadius, createCrownSampler, reachableCrown, habitatRules, anchorPoint, weightedHabitat, resourceAnchorId, meadowPatchCandidates, quietMeadowCenters } from "../environment/ecology.js";
import { rockWorldVertices, sampleRockTop } from "../environment/rock-geometry.js";
import { placedWoodFacts, woodPlacementGeometry, rememberTreeFacts, woodForms, treeDimensions,woodFamilies } from "../environment/wood-geometry.js";
import { seededItemSurface,resolveItemSurface,pickupReachable } from "./item-surfaces.js";
import { bodyRadius, rockColliders, solidHull } from "./collision.js";
import {featherKinds, stickSize, potSize, stonePalette, rockShapes, blackberryBushScale } from "./catalog.js";

import { groundY,clearingSize,clearingEdge,surfaceAt,campExtent,playableExtent,clearOfTrails,clearOfSteepTerrain,sampleTrail,sampleLocalTrail,trailsInBounds,waterAt,waterProfile,clearOfWater } from "../environment/terrain.js";
export { groundY,clearingSize,clearingLift,clearingCoverage,surfaceAt } from "../environment/terrain.js";
import {worldDefinition,layoutVersion,defaultSeed} from "./world-definition.js";
import {referenceGeography} from "../environment/world-geography.js";
export {layoutVersion,defaultSeed};
export const spawn=referenceGeography.home.spawn;
export const firepitId="campfire-0",firepitScale=.66,firepitRadius=1.15*firepitScale;
const terrain={kindAt:(x,z)=>surfaceAt(x,z).kind,edgeAt:a=>(clearingEdge(a)-.085)*clearingSize/2,edgeRadius:clearingSize/2,sampleTrail,sampleEdge:(r,max)=>sampleLocalTrail(r,trailsInBounds({minX:-max,maxX:max,minZ:-max,maxZ:max}),true)};
const potSpot=referenceGeography.home.pot;
const dryTrail=(x,z,r)=>clearOfTrails(x,z,r)&&clearOfWater(x,z,r)&&clearOfSteepTerrain(x,z,r);

// Atlas pixel bounds include a small transparent margin; the lower edge anchors each tuft.
export const cells = [
  [29, 41, 222, 222], [283, 35, 475, 222],
  [32, 286, 219, 476], [281, 305, 483, 476]
];


export function generateGrass(anchors,placements,seed=0,options=null){
  const tufts=[],contacts=[],tuftIndex=footprintIndex([]);
  const random=randomStream((1739^seed)>>>0),variety=randomStream((9137^seed)>>>0);
  const occupied=propFootprints(placements);
  const sampler=habitatSampler(random,anchors,options?{...terrain,domain:options.domain}:terrain,occupied);
  function tuft(x, z, height, cell,habitat,rootY=null,edgeAnchor=null,angle=0,shadow=true,gap=null) {
    const [left, top, right, bottom] = cell;
    // Independent width and height, both centered on the requested 18% increase.
    const width = height * (right - left) / (bottom - top) * (1.18 + (variety() - 0.5) * 0.24);
    height *= 1.18 + (variety() - 0.5) * 0.24;
    const bend = height * (variety() - 0.5) * 0.28;
    const lean = width * (variety() - 0.5) * 0.20;
    const clearance=width*.50+Math.abs(bend)+Math.abs(lean);
    if(edgeAnchor)[x,z]=anchorPoint(edgeAnchor,angle,clearance,gap??(.015+random()*.10));
    if(rootY==null&&(!options&&Math.max(Math.abs(x),Math.abs(z))>=campExtent||options&&!options.domain.contains(x,z,clearance)||surfaceAt(x,z).kind!=="grass"||!sampler.free(x,z,clearance)||
       tuftIndex.near(x,z,.18).some(([px,pz])=>(px-x)**2+(pz-z)**2<.18**2)))return false;

    const hue = variety() * 2 - 1;
    const brightness = 1 + (variety() - 0.5) * 0.14 + hue * 0.055;
    const color = [brightness * (1 + hue * 0.14), brightness, brightness * (1 - hue * 0.18), 1];
    tufts.push({x,z,width,height,bend,lean,cell,color,habitat,...(rootY==null?{}:{rootY})});
    if(rootY==null){tuftIndex.reserve([x,z,.07]);if(shadow)contacts.push([x,z,width*.77,width*.62,.32]);}return true;
  }
  const rules=habitatRules.grass,bounds=options?.domain.bounds??{minX:-campExtent,maxX:campExtent,minZ:-campExtent,maxZ:campExtent};
  const inBounds=(x,z)=>x>=bounds.minX&&x<bounds.maxX&&z>=bounds.minZ&&z<bounds.maxZ&&Math.max(Math.abs(x),Math.abs(z))<playableExtent;
  // Build irregular skirts around actual silhouettes. Each prop normally
  // receives one or two arcs, never a mechanically complete circular ring.
  for(const [kind,[chance,base,perMetre]] of Object.entries(rules.skirts))for(const a of anchors[kind]){
    if(options?.ownsAnchor&&!options.ownsAnchor.has(resourceAnchorId(a)))continue;
    if(random()>chance)continue;
    const count=Math.max(2,Math.round((base+a.radius*perMetre)*(.66+random()*.51)));
    const start=random()*Math.PI*2,span=1.9+random()*1.65,second=random()<.66,other=start+Math.PI+(random()-.5)*.8;
    let placed=0;
    for(let attempt=0;attempt<count*12&&placed<count;attempt++){
      const main=!second||random()<.65,angle=(main?start:other)+(random()-.5)*(main?span:1.25+random()*.65);
      // Vary distance within a shallow strip so roots remain visible and
      // the skirt is not a single outline of evenly spaced grass blades.
      const gap=.015+random()*(kind==="ruin"?.09:.20),height=.25+random()*.19+(1-gap/.24)*.045;
      if(tuft(a.x,a.z,height,cells[Math.floor(random()*cells.length)],kind,null,a,angle,random()<rules.skirtShadowChance,gap))placed++;
    }
  }
  // Short, intermittent trail-side colonies. Derive budget from the local
  // path length, including the painted clearing edge in the starting camp.
  const length=trailsInBounds(bounds).reduce((sum,s)=>sum+Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]),0);
  const edgeBudget=Math.round(length/rules.edgePatchSpacing)+(options?0:12);
  for(let patch=0;patch<edgeBudget;patch++){
    const center=sampler.sample([["edge",1]],.10,options?12:21.8,rules.gap,false);if(!center)continue;
    const count=2+Math.floor(random()*4);let placed=0;
    for(let attempt=0;attempt<count*6&&placed<count;attempt++){
      const [dx,dz]=sampleAnnulus(random,0,.36);
      if(!inBounds(center.x+dx,center.z+dz))continue;
      if(tuft(center.x+dx,center.z+dz,.15+random()*.13,cells[Math.floor(random()*cells.length)],"edge",null,null,0,random()<rules.edgeShadowChance))placed++;
    }
  }
  // Moist bank colonies frame the water rather than growing across it.
  for(let z=Math.ceil(bounds.minZ/2)*2;z<bounds.maxZ;z+=2){
    const p=waterProfile(z);if(!p||p.width<.5)continue;
    for(const side of [-1,1]){
      if(random()<.40)continue;
      for(let i=0;i<5;i++){
        const zz=z+(random()-.5)*1.1,q=waterProfile(zz);if(!q)continue;
        const x=q.x+side*(q.width/p.side+.70+random()*.65);
        if(inBounds(x,zz))tuft(x,zz,.25+random()*.15,cells[Math.floor(random()*cells.length)],"bank",null,null,0,random()<.30);
      }
    }
  }
  // World-seeded, lumpy meadow patches are reproduced on both sides of a
  // chunk border. The owner domain accepts each root at most once.
  const meadow=Array.from(meadowPatchCandidates(bounds,options?.worldSeed??seed)).filter(p=>inBounds(p.x,p.z));
  // Reallocate local patch budget to masonry skirts, not extra grass
  // across the whole map. Keep quiet open glades filled below.
  const ruinGrass=tufts.filter(t=>t.habitat==="ruin").length;
  const trim=Math.min(Math.floor(meadow.length*.55),Math.ceil(ruinGrass*1.35));
  for(let i=0;i<meadow.length;i++){
    const p=meadow[i];
    if(trim&&Math.floor((i+1)*trim/meadow.length)>Math.floor(i*trim/meadow.length))continue;
    tuft(p.x,p.z,p.height,cells[Math.floor(random()*cells.length)],"meadow",null,null,0,p.shadow);
  }
  const spacing=rules.quietSpacing;
  for(const p of quietMeadowCenters(bounds,options?.worldSeed??seed)){
    if(!inBounds(p.x,p.z)||tuftIndex.near(p.x,p.z,spacing).some(([x,z])=>(x-p.x)**2+(z-p.z)**2<spacing**2))continue;
    // In a very open stretch make a coherent medium colony, not isolated
    // specks. Smaller gaps only receive a few tufts.
    const open=!tuftIndex.near(p.x,p.z,3.5).some(([x,z])=>(x-p.x)**2+(z-p.z)**2<3.5**2);
    const count=p.count+(open?4+Math.floor(random()*3):0);
    for(let i=0;i<count;i++){
      const a=p.phase+i/count*Math.PI*2+(random()-.5)*.75,d=.13+random()*(open?.78:.38);
      const x=p.x+Math.cos(a)*d,z=p.z+Math.sin(a)*d;
      if(inBounds(x,z))tuft(x,z,.22+random()*.15,cells[Math.floor(random()*cells.length)],"meadow",null,null,0,random()<rules.meadowShadowChance);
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
  basket:{align:.35,shadow:[.85,.85,.37]},openBasket:{align:.35,shadow:[.85,.85,.37]},cloth:{align:1,shadow:[.63,.55,.22]},thread:{align:.78,shadow:[.56,.56,.30]},rope:{align:1,shadow:[1.03,.48,.32]},torch:{align:.9,shadow:[.85,.38,.32],colors:true},
  rod:{align:1,shadow:[1.12,.32,.34]},minnow:{align:1,shadow:[1.06,.51,.30]},perch:{align:1,shadow:[1.06,.65,.32]},trout:{align:1,shadow:[1.20,.57,.32]},carp:{align:1,shadow:[1.09,.75,.34]},
  berry:{align:.4,shadow:[.85,.8,.27],bury:[.04,.04]},
  unripeBerry:{align:0,collectible:false,shadow:[0,0,0],bury:[0,0]},
  brambles:{align:.16,collectible:false,shadow:[.72,.66,.30],bury:[.015,.015]},
  pebble:   { align:1, collectible: false, count: 18, habitats: habitatRules.pebble.weights, bury: [0,0],       shadow: [0.80,0.85,0.25], colors: true },
  ...Object.fromEntries(featherKinds.map(kind=>[kind,{align:1,surfaceClearance:.006,receiveShadows:true,shadow:[.63,.34,.18]}])),
  forkedStick:{align:1,shadow:[.94,.65,.34],colors:true},leafCache:{align:1,surfaceClearance:.012,receiveShadows:true,shadow:[0,0,0]},leafLitter:{align:1,surfaceClearance:.012,receiveShadows:true,collectible:false,shadow:[0,0,0]},relicCache:{align:1,shadow:[.74,.65,.24]},relic:{align:1,shadow:[.8,.65,.30]},
  branch:   { align:1, bury:[.08,.14],shadow:[1.05,.25,.34],colors:true },
  stick:    { align:1, count: 8, habitats: habitatRules.stick.weights, bury: [0.12,0.28], shadow: [1.02,0.58,0.34], colors:true },
  stone:    { align:.65, count: 7, habitats: habitatRules.stone.weights, bury: [0.23,0.43], shadow: [0.86,0.80,0.37], colors: true },
  mushroom: { align:.12, count: 6, habitats: habitatRules.mushroom.weights, bury: [0.05,0.15], shadow: [0.86,0.83,0.33] },
  pot: {align:.78,count:1,bury:[0,0],shadow:[.80,.65,.36]},
  boulder: {collectible:false,count:12,bury:[.12,.28],shadow:[.66,.62,.50],colors:true}
};

export function generateScatter(rocks,anchors,seed=0,wood=[],options=null,budget=null){
  let random,details;
  function family(salt){random=randomStream((6823^seed^salt)>>>0);details=randomStream((1597^seed^salt)>>>0);}
  const range = (min, max) => min + random() * (max - min);
  const vary = (min,max) => min + details() * (max-min);
  const turn = () => range(0, Math.PI * 2);
  const occupied=options?(options.occupied??[]):[[0,0,1.28],[spawn.x,spawn.z,.36],[...potSpot,.62]];
  const anchor=habitatSampler(()=>random(),anchors,options?{...terrain,domain:options.domain}:terrain,occupied);
  const count=kind=>options?.counts[kind]??budget?.[kind]??profiles[kind].count;
  const used=options?.claimed??{stick:new Set(),stone:new Set(),mushroom:new Set()};
  const allowed=(kind,a)=>!used[kind]?.has(resourceAnchorId(a))&&(!options?.ownsAnchor||options.ownsAnchor.has(resourceAnchorId(a)));
  const claim=(kind,a)=>{if(a)used[kind]?.add(resourceAnchorId(a));};
  const placements=Object.fromEntries(Object.keys(profiles).map(kind=>[kind,[]]));
  placements.boulder=rocks;
  const minerals = Object.values(stonePalette);
  const mineral = () => minerals[Math.floor(random() * minerals.length)];
  function place(kind, x, z, scale, rotation, color = null,habitat=null,surfaceY=null,source=null) {
    const profile = profiles[kind];
    const burial = vary(...profile.bury);
    const lean = kind === "mushroom" ? [vary(-0.16,0.16),vary(-0.16,0.16)] : null;
    placements[kind].push({x,z,scale,rotation,color,burial,lean,habitat,...(source?{anchorId:resourceAnchorId(source)}:{}),...(options?{id:options.id(kind,placements[kind].length)}:{}),...(surfaceY==null?{}:{surfaceY})});
  }
  const groundAnchor=(kind,index,radius,max=12)=>{
    const habitat=!options&&kind==="stick"&&index<2?[["dirt",100],["bush",0],["meadow",0]]:profiles[kind].habitats;
    return anchor.sample(habitat,radius,!options&&kind==="stick"&&index<2?clearingSize/2:max,habitatRules[kind].gap,true,null,a=>allowed(kind,a));
  };
  family(17);
  for (let i = 0; i < count("stick"); i++) {
    const length=range(stickSize.length-stickSize.variation,stickSize.length+stickSize.variation),yaw=turn();
    const p = groundAnchor("stick",i,length*0.9);
    if (!p) continue;claim("stick",p.anchor);
    place("stick", p.x,p.z, [length,range(stickSize.thickness-.04,stickSize.thickness+.04),range(stickSize.thickness-.04,stickSize.thickness+.04)],
      [Math.PI/2 + range(-0.16,0.16),yaw,range(-0.05,0.05)],null,p.habitat,null,p.anchor);
  }
  family(31);
  for (let i = 0; i < count("stone"); i++) {
    const size = range(0.26,0.53), width = size*range(0.8,1.25), depth = size*range(0.75,1.2);
    const p = groundAnchor("stone",i,size*0.75);
    if (!p) continue;claim("stone",p.anchor);
    place("stone", p.x,p.z, [width,size*range(0.55,1.25),depth],
      [range(-0.16,0.16),turn(),range(-0.16,0.16)], p.color&&random()<.82?p.color:mineral(),p.habitat,null,p.anchor);
  }
  family(53);
  for (let i=0;i<count("mushroom");i++){
    const center=anchor.sample(habitatRules.mushroom.weights,.23,i<7&&!options?8.5:12,habitatRules.mushroom.gap,false,null,a=>allowed("mushroom",a));
    if(!center)continue;
    const members=random()<.44?2:1,direction=turn();let placed=false;
    for(let member=0;member<members;member++){
      const size=member===0?range(.28,.43):range(.19,.31),radius=size*.53;
      for(let attempt=0;attempt<10;attempt++){
        const offset=member===0?0:.26+random()*.15,a=direction+member*2.1+attempt*.63;
        const [x,z]=center.anchor?anchorPoint(center.anchor,center.angle+(member===0?0:(member%2?1:-1)*(.28+attempt*.19)),radius,.02+random()*.10):
          [center.x+Math.cos(a)*offset,center.z+Math.sin(a)*offset];
        if((options&&!options.domain.contains(x,z,radius))||(!options&&Math.hypot(x,z)>12)||surfaceAt(x,z).kind!=="grass"||!anchor.free(x,z,radius))continue;
        anchor.reserve(x,z,radius);
        place("mushroom",x,z,[size,size*range(.87,1.15),size],[range(-.18,.18),turn(),range(-.18,.18)],null,center.habitat,null,center.anchor);placed=true;break;
      }
    }
    if(placed)claim("mushroom",center.anchor);
  }

  // Occasionally place one mushroom on a low, reachable crown. A
  // player must be able to stand outside the rock and reach it without climbing.
  family(61);
  for(let i=0,planted=0;i<rocks.length&&planted<2;i++){
    const rock=rocks[i],hull=anchors.rock[i],surface=surfaceAt(rock.x,rock.z).y;
    if(!allowed("mushroom",hull)||random()>.38)continue;
    const points=rockWorldVertices(rock,surface);
    for(let attempt=0;attempt<16;attempt++){
      const p=sampleRockTop(rock,surface,random,points);
      if(p.y<surface+.06||p.y>surface+.40||options?.claimed&&!options.domain.contains(p.x,p.z,.12))continue;
      if(!reachableCrown(p,hull,anchors,bodyRadius))continue;
      if(placements.mushroom.some(m=>Math.hypot(m.x-p.x,m.z-p.z)<.34)||options?.claimed&&occupied.some(([x,z,r])=>Math.hypot(x-p.x,z-p.z)<r+.14))continue;
      const size=range(.24,.32);
      place("mushroom",p.x,p.z,[size,size,size],[range(-.10,.10),turn(),range(-.10,.10)],null,"rockTop",p.y,hull);
      claim("mushroom",hull);planted++;break;
    }
  }

  // Grow fungi on actual exposed deadwood crowns. Favor low accessible
  // surfaces, keeping the ordinary collectible/stack/transfer rules.
  family(67);
  for(let i=0;i<wood.length;i++){
    const w=wood[i],hull=anchors.wood[i],surface=surfaceAt(w.x,w.z).y;
    if(!allowed("mushroom",hull)||random()>.36)continue;
    const crown=createCrownSampler(placedWoodFacts(w,surface));
    for(let attempt=0;attempt<64;attempt++){
      const x=range(hull.minX,hull.maxX),z=range(hull.minZ,hull.maxZ);
      const p=crown(x,z);
      if(!p||p.y<surface+.12||p.y>surface+.62||options?.claimed&&!options.domain.contains(x,z,.12)||!reachableCrown(p,hull,anchors,bodyRadius))continue;
      if(placements.mushroom.some(m=>Math.hypot(m.x-x,m.z-z)<.34)||options?.claimed&&occupied.some(([px,pz,r])=>Math.hypot(px-x,pz-z)<r+.14))continue;
      const size=range(.23,.32);
      place("mushroom",x,z,[size,size*range(.92,1.10),size],[range(-.10,.10),turn(),range(-.10,.10)],null,"woodTop",p.y,hull);
      claim("mushroom",hull);break;
    }
  }

  family(71);
  // Pebble colonies hug the very same perimeter arc; on dirt they retain
  // their small irregular patch. Reserve each member, not a distant disk.
  for(let patch=0;patch<count("pebble");patch++){
    const center=anchor.sample(habitatRules.pebble.weights,.12,12,habitatRules.pebble.gap,false);
    if(!center)continue;
    const {x,z,habitat}=center,n=3+Math.floor(random()*4),phase=turn();
    for(let i=0;i<n;i++){
      const width=range(.055,.145),depth=width*range(.60,1.05),clearance=Math.max(width,depth)*.55;
      for(let attempt=0;attempt<5;attempt++){
        const a=phase+i/n*Math.PI*2+range(-.20,.20),r=range(.065,.23);
        const point=center.anchor?anchorPoint(center.anchor,center.angle+(random()-.5)*.75,clearance,range(.015,.16)):[x+Math.cos(a)*r,z+Math.sin(a)*r];
        const [px,pz]=point;
        if((options&&!options.domain.contains(px,pz,clearance))||(!options&&Math.hypot(px,pz)>12)||!anchor.free(px,pz,clearance))continue;
        if(habitat==="dirt"?surfaceAt(px,pz).kind!=="dirt":surfaceAt(px,pz).kind!=="grass")continue;
        anchor.reserve(px,pz,clearance);
        place("pebble",px,pz,[width,range(.035,.085),depth],[range(-.13,.13),turn(),range(-.13,.13)],center.color&&random()<.84?center.color:mineral(),habitat);break;
      }
    }
  }

  // Tiny river gravel, including a few submerged patches. No collectible
  // resources spawn underwater; these use the same static pebble batch.
  family(79);
  const bankBounds=options?.domain.bounds??{minX:-campExtent,maxX:campExtent,minZ:-campExtent,maxZ:campExtent};
  for(let z=Math.ceil(bankBounds.minZ/3)*3;z<bankBounds.maxZ;z+=3){
    const q=waterProfile(z);if(!q||q.width<.5)continue;
    for(const side of [-1,1]){
      if(random()<.35)continue;
      const color=mineral(),center=q.x+side*(q.width/q.side+(random()-.5)*.36);
      for(let j=0;j<5;j++){
        const x=center+range(-.27,.27),zz=z+range(-.46,.46),width=range(.07,.15);
        if(x<bankBounds.minX||x>=bankBounds.maxX||zz<bankBounds.minZ||zz>=bankBounds.maxZ||!anchor.free(x,zz,width*.55))continue;
        anchor.reserve(x,zz,width*.55);
        place("pebble",x,zz,[width,range(.045,.095),width*range(.65,1.05)],[0,turn(),0],color,"bank");
      }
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
export function generateBushes(clearingRadius,rockHulls,seed=0,trees=[],rocks=[],version=40){
  const random=randomStream((52741^seed)>>>0);
  const occupied=[...rockHulls.map(r=>[r.x,r.z,r.radius]),[...potSpot,.62]];
  const anchor=createAnchorSampler(random,occupied,dryTrail), bushes=[];
  for(let i=0;i<23;i++){
    const size=(.68+random()*.50)*1.4*blackberryBushScale, depth=size*(.78+random()*.28);
    const radius=bushRadius({width:size,depth});
    const habitat=weightedHabitat(random,habitatRules.bush.weights),near=habitat==="tree"?trees:habitat==="rock"?rocks:[];
    const middle=version>=41&&i>=12, min=middle?12.7:clearingRadius+.20+radius,max=middle?23.2:12.4;
    const candidates=near.filter(h=>version<41?Math.hypot(h.x,h.z)<12.6:Math.hypot(h.x,h.z)<max+1&&Math.hypot(h.x,h.z)>min-3);
    let spot=null;
    for(let attempt=0;attempt<5&&!spot&&candidates.length;attempt++){
      const parent=candidates[Math.floor(random()*candidates.length)];
      spot=anchor(min,max,radius,parent,habitatRules.bush.gap);
    }
    spot??=anchor(min,middle?max:i<10?7.4:11.8,radius)??anchor(min,max,radius);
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
export function generateBoulders(clearingRadius,seed=0,geography=referenceGeography){
  const random=randomStream((96319^seed)>>>0),range=(a,b)=>a+(b-a)*random();
  const occupied=[[...potSpot,.62]];
  const rocks=[],shoreRocks=[],rockAnchors=[];
  const minerals=Object.values(stonePalette),profile=profiles.boulder;
  const appearance=randomStream((94303^seed)>>>0);
  // A quiet ford with offset stepping stones and mossy shoreline rocks.
  // Place them before ordinary woodland props so their physical footprint
  // is reserved, and don't obstruct the existing trail center.
  const bankRandom=randomStream(0x9634^seed);
  const shoreStone=(x,z,stepping)=>{
    const wide=stepping?.86+bankRandom()*.025:1.1+bankRandom()*.65;
    const w=waterAt(x,z);
    const rock={x,z,scale:[wide,stepping?.50:wide*1.20,wide*(stepping?.94:.78)],
      rotation:[0,bankRandom()*Math.PI*2,0],color:minerals[(seed+2)%minerals.length],
      burial:.10,shape:stepping?"stepping":"irregular",bands:false,moss:!stepping};
    // Size the real loft to a low crown just above the surface, rather than
    // perching tall round rocks on the underwater bed.
    if(stepping&&w){
      for(let i=0;i<3;i++){
        const top=Math.max(...rockWorldVertices(rock,surfaceAt(x,z).y).map(p=>p.y));
        rock.scale[1]=Math.max(.20,rock.scale[1]+(w.y+.13-top)/.396);
      }
    }
    const radius=Math.max(...rockWorldVertices(rock,surfaceAt(x,z).y).map(p=>Math.hypot(p.x-x,p.z-z)))+.06;
    if(!clearOfTrails(x,z,radius+.12)||occupied.some(([a,b,r])=>Math.hypot(x-a,z-b)<r+radius+(stepping?.025:.18)))return;
    occupied.push([x,z,radius]);shoreRocks.push(rock);
  };
  // A short staggered crossing, wide enough for both feet; leave a small
  // visible gap between adjacent tops instead of isolated uprights.
  const steppingZ=geography.watercourse.steppingZ,crossing=waterProfile(steppingZ);
  for(const [offset,dz] of [[-1.04,-.12],[0,.18],[1.04,-.10]]){
    if(crossing)shoreStone(crossing.x+offset,steppingZ+dz,true);
  }
  for(const z of geography.watercourse.shoreStoneZ){
    const q=waterProfile(z);if(!q)continue;
    for(const side of [-1,1])shoreStone(q.x+side*(q.width/q.side+.12),z+side*.20,false);
  }
  const anchor=createAnchorSampler(random,occupied,dryTrail,habitatRules.rock.separation);
  for(let i=0;i<profile.count;i++){
    const large=i<5,size=large?range(1.65,2.65):range(.75,1.40);
    const width=size*range(.83,1.14),depth=size*range(.76,1.22);
    const rock={x:0,z:0,scale:[width,size*range(.70,1.75),depth],
      rotation:[range(-.24,.24),range(0,Math.PI*2),range(-.24,.24)],
      color:minerals[Math.floor(random()*minerals.length)],burial:range(...profile.bury),lean:null,
      shape:rockShapes[(i+seed%rockShapes.length)%rockShapes.length],
      bands:appearance()<.40,moss:appearance()<.43};
    const radius=Math.max(...rockWorldVertices(rock).map(p=>Math.hypot(p.x,p.z)))+.06;
    const parent=rocks.length&&i>=4&&random()<.83?rockAnchors[Math.floor(random()*Math.min(5,rockAnchors.length))]:null;
    let spot=parent?anchor(clearingRadius+radius+.20,13,radius,parent,habitatRules.rock.gap):null;
    if(spot&&random()<.86)rock.color=parent.color;
    spot??=anchor(clearingRadius+radius+.20,i<7?8.5:13,radius)??anchor(clearingRadius+radius+.20,13,radius);
    if(spot){[rock.x,rock.z]=spot;rockAnchors.push({...rock,radius});rocks.push(rock);}
  }
  return [...rocks,...shoreRocks];
}

// Deadwood has its own seeded stream, authored forms and species palette.
// Place the large landmarks first; smaller plants use their actual hulls.
function generateDeadwood(rocks,seed,geography){
  const random=randomStream((83261^seed)>>>0),range=(a,b)=>a+random()*(b-a);
  const occupied=[...rocks.map(r=>[r.x,r.z,r.radius]),[...potSpot,.62]];
  const specs=[],hulls=[],families=["oak","hazel","elder"];
  // A naturally fallen trunk across a narrow reach. Its ends are seated
  // on the actual dry banks; it uses the same hull and balancing motor.
  for(const z of geography.watercourse.logBridgeZ){
    const p=waterProfile(z);if(!p)continue;
    const length=2*p.width+.95,yaw=Math.atan2(p.dz,-p.dx);
    const x=p.x,dx=Math.sin(yaw)*length*.49,dz=Math.cos(yaw)*length*.49;
    if(waterAt(x+dx,z+dz)||waterAt(x-dx,z-dz))continue;
    const diameter=.64,spec={bridge:true,form:"fallen",family:families[seed%3],seed:(0x3719^seed)>>>0,x,z,diameter,height:diameter,length,yaw,roll:0};
    const geo=placedWoodFacts(spec,surfaceAt(x,z).y),h=solidHull(geo.points,x,z,{id:"wood-0",indices:geo.indices});
    if(!clearOfTrails(x,z,h.radius+.08)||occupied.some(([a,b,r])=>Math.hypot(x-a,z-b)<h.radius+r+.12))continue;
    h.kind="log";h.yaw=yaw;specs.push(spec);hulls.push(h);occupied.push([x,z,h.radius]);break;
  }
  const anchor=createAnchorSampler(random,occupied,dryTrail);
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
    const local=placedWoodFacts(spec).points,radius=Math.max(...local.map(p=>Math.hypot(p.x,p.z)))+.17;
    const min=clearingSize/2+radius*.4;
    let spot=null;
    if(parent){
      // Try the matching tree first, then the other nearby tree families
      // before falling back to isolated deadwood.
      for(const tree of [parent,...stumps.filter(t=>t!==parent)]){
        spot=anchor(min,13,radius,tree.hull,habitatRules.log.gap);
        if(spot){spec.family=tree.spec.family;spec.yaw=Math.atan2(spot[0]-tree.spec.x,spot[1]-tree.spec.z)+range(-.24,.24);break;}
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
    const geo=placedWoodFacts(spec,surfaceAt(spec.x,spec.z).y),indices=geo.indices.filter((_,i)=>{
      const a=i-i%3;
      return !geo.indices.slice(a,a+3).some(j=>geo.surfaces[j]==="inner");
    });
    const hull=solidHull(geo.points,spec.x,spec.z,{id:"wood-"+hulls.length,indices});hull.kind=woodForms[spec.form].kind;hull.yaw=spec.yaw;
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
  const anchor=createAnchorSampler(random,occupied,(x,z,radius)=>Math.max(Math.abs(x),Math.abs(z))+radius<campExtent-.20&&Math.hypot(x,z)>radius+3.55&&dryTrail(x,z,radius)&&
    (sector===null||Math.cos(Math.atan2(z,x)-sector)>.66)),specs=[],hulls=[],crowns=[],groves=[];
  const forms=Object.keys(woodForms).filter(f=>woodForms[f].kind==="tree");
  // Mature perimeter oaks knit a canopy above the open camp. Younger
  // understory and mixed-age groves fill the gaps instead of a sparse ring.
  const ageMix=["adult","adolescent","elder","adult","young","adult","sapling","adolescent","adult","elder","young","adolescent"];
  const ages=Array.from({length:72},(_,i)=>i<8?["adult","elder","adult","adult"][i%4]:ageMix[(i-8)%ageMix.length]);
  for(let i=0;i<ages.length;i++){
    const needNear=i===8&&!specs.some(t=>Math.hypot(t.x,t.z)<10);
    const initialAge=needNear?"young":ages[i],understory=i>=66||i>=8&&(initialAge==="sapling"||initialAge==="young");
    const species=understory?(i%3===0||i===14?"elder":"hazel"):"oak";
    const age=species==="elder"&&!needNear?(i===12?"adult":["adult","young","adolescent","sapling","elder"][i%5]):initialAge,small=age==="sapling"||age==="young";
    const form=species==="elder"?["crooked","forked","leaning","spreading","upright"][(i+seed%5)%5]:small?["upright","leaning","spreading"][i%3]:forms[(i+seed%forms.length)%forms.length];
    const group=groves.at(-1),neighbor=!needNear&&i>=4&&i%4!==0?group:null;
    const family=species;
    const {height,diameter}=treeDimensions(species,age,form,random),spec={species,age,form,family,seed:Math.floor(random()*2**32),
      x:0,z:0,diameter,height,length:height,yaw:range(0,Math.PI*2),roll:0};
    const local=woodPlacementGeometry(spec),rootRadius=Math.max(...local.collisionPositions.map(p=>Math.hypot(p[0],p[2])));
    const radius=Math.max(small?.37:species!=="oak"?.55:1.05,rootRadius*1.12+.20),min=needNear?5.1:i<18?5.1:i<42?8.5:12,max=needNear?9.85:i<8?10.6:i<18?14.8:i<42?20.5:28.5;
    // The first few landmarks spread around the clearing; later ones
    // gather into irregular groves instead of forming a uniform ring.
    sector=i<4?Math.PI*.25+i*Math.PI*.5:null;
    let spot=(neighbor?anchor(min,max,radius,neighbor):null)??anchor(min,max,radius);
    sector=null;
    spot??=anchor(min,max,radius)??anchor(6,16,radius)??anchor(8,28.5,radius);
    if(!spot)continue;
    [spec.x,spec.z]=spot;
    const geo=placedWoodFacts(spec,surfaceAt(spec.x,spec.z).y,local);rememberTreeFacts(spec,geo);
    // Store the real central trunk mesh for visual ray/support queries,
    // while movement uses only its lower, body-height cross sections.
    const hull=solidHull(geo.collisionPoints,spec.x,spec.z,{id:"tree-"+specs.length,indices:[]});
    hull.surface={points:geo.points.slice(0,geo.trunkVertices),indices:geo.indices.slice(0,geo.trunkIndices)};
    hull.maxY=Math.max(...hull.surface.points.map(p=>p.y));hull.traversable=false;
    specs.push(spec);hulls.push(hull);
    if(!neighbor)groves.push({x:spec.x,z:spec.z,radius,family:spec.family});
    const hue=range(-.035,.035)+(age==="sapling"?.025:age==="elder"?-.025:0),tone=range(.94,1.055)*(age==="sapling"?1.04:age==="elder"?.95:1);
    for(const [j,c] of geo.crowns.entries()){
      const variation=range(.95,1.07);
      crowns.push({...c,seed:(spec.seed+j*1397)>>>0,color:[tone*variation*(1+hue),tone*variation,tone*variation*(1-hue)]});
    }
  }
  return {specs,hulls,crowns};
}

// Pigment inheritance is a post-generation pass: not a new draw
// from the placement random stream, and never rerolled when dropped.
export function inheritLooseColors(layout){
  const rocks=layout.placements.boulder,wood=[...layout.deadwood,...layout.trees],byAnchor=new Map([
    ...layout.woodHulls.map((h,i)=>[h.id,layout.deadwood[i]]),
    ...layout.treeHulls.map((h,i)=>[h.id,layout.trees[i]])
  ]),byId=new Map(layout.items.map(i=>[i.id,i]));
  function nearest(rows,p){
    let best=null,d=Infinity;
    for(const r of rows){const ds=(r.x-p.x)**2+(r.z-p.z)**2;if(ds<d){d=ds;best=r;}}
    return best;
  }
  for(const kind of ["stone","stick"])for(const [i,p] of layout.placements[kind].entries()){
    const source=kind==="stone"?nearest(rocks,p):byAnchor.get(p.anchorId)??nearest(wood,p);
    if(!source)continue;
    const color=kind==="stone"?source.color:woodFamilies[source.family]?.bark;
    if(!color)continue;
    p.color=color;const item=byId.get(p.id??kind+"-"+i);if(item)item.color=color;
  }
  return layout;
}

export function generateCampLayout(seed=defaultSeed,version=layoutVersion){
  const {geography}=worldDefinition(seed,version);
  const rocks=generateBoulders(clearingSize/2,seed,geography);
  const rockHulls=rockColliders(rocks);
  // Reserve matched deadwood groves before filling their gaps with bushes.
  const wood=generateDeadwood(rockHulls,seed,geography);
  const trees=generateTrees(rockHulls,wood,seed);
  const bushes=generateBushes(clearingSize/2,[...rockHulls,...wood.hulls,...trees.hulls],seed,trees.hulls,rockHulls,version);
  const anchors=ecologyAnchors(rocks,bushes,rockHulls,wood.hulls,trees.hulls);
  const placements=generateScatter(rocks,anchors,seed,wood.specs,null,version>=41?{stick:5,stone:4,mushroom:3,pebble:5}:null);
  const grass=generateGrass(anchors,placements,seed);
  const solidHulls=indexHulls([...rockHulls,...wood.hulls,...trees.hulls]);
  const items=Object.entries(placements).filter(([kind])=>profiles[kind].collectible!==false).flatMap(([kind,rows])=>rows.map((p,i)=>{
    const support=seededItemSurface(solidHulls,p);p.supportId=support.supportId;const {habitat,anchorId,...row}=p;
    return {...row,...support,id:kind+"-"+i,kind};
  }));
  return inheritLooseColors({seed,version,grass,placements,items,bushes,rockHulls,deadwood:wood.specs,woodHulls:wood.hulls,trees:trees.specs,treeHulls:trees.hulls,treeCrowns:trees.crowns,solidHulls});
}

// Upgrade only an existing stick allocation at a mature living tree.
// This pass does not consume any other habitat's random stream or change
// the resource budget. Full-length support is checked before replacement.
export function replaceMatureTreeSticks(layout){
  const trees=new Map(layout.treeHulls.map((h,i)=>[h.id,{h,spec:layout.trees[i]}])),
    byId=new Map(layout.items.map(i=>[i.id,i])),rng=randomStream((layout.seed^0x248dd3)>>>0),
    anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls),
    branches=[],retained=[],used=new Set();
  for(const [i,p] of layout.placements.stick.entries()){
    const id=p.id??"stick-"+i,item=byId.get(id),tree=trees.get(p.anchorId),roll=rng();
    p.id=id;
    if(!item||!tree||!["adult","elder"].includes(tree.spec.age)||used.has(p.anchorId)||roll>.62){retained.push(p);continue;}
    const scale=.90+rng()*.11,dx=p.x-tree.spec.x,dz=p.z-tree.spec.z,d=Math.hypot(dx,dz)||1,
      nx=dx/d,nz=dz/d,base=Math.atan2(-nx,-nz),color=woodFamilies[tree.spec.family]?.bark;
    let placement=null;
    // Lay the branch tangent to the base, tucked alongside the tree
    // without penetrating the trunk, bush, rock or an existing item.
    for(const outward of [0,.12,.25,.37])for(const turn of [0,.18,-.18,.35,-.35,Math.PI]){
      if(placement)break;
      const x=p.x+nx*outward,z=p.z+nz*outward,yaw=base+turn,c=Math.cos(yaw),s=Math.sin(yaw),
        support=resolveItemSurface(layout.solidHulls,{x,z,supportId:"ground"},"branch");
      if(!support||support.supportId!=="ground")continue;
      const valid=[-.84,-.56,-.28,0,.29,.58,.88].every(t=>{
        const xx=x+c*t*scale,zz=z-s*t*scale,r=t>.5?.20:.11;
        if(!anchors.clear(xx,zz,r)||!clearOfSteepTerrain(xx,zz,r)||!clearOfWater(xx,zz,r)||Math.abs(surfaceAt(xx,zz).y-support.surfaceY)>.32)return false;
        if(layout.campsites?.some(c=>Math.hypot(c.x-xx,c.z-zz)<firepitRadius+.25))return false;
        return !layout.items.some(other=>other.id!==id&&Math.hypot(other.x-xx,other.z-zz)<r+.20);
      });
      if(!valid||![.40,.58].some(r=>[0,1,2,3,4,5,6,7].some(k=>{
        const a=k*Math.PI/4,xx=x+Math.cos(a)*r,zz=z+Math.sin(a)*r;
        return anchors.clear(xx,zz,bodyRadius)&&pickupReachable({x:xx,z:zz,y:surfaceAt(xx,zz).y},{x,z,...support,kind:"branch"},layout.solidHulls);
      })))continue;
      placement={...p,...support,id:id.replace(/^stick/,"branch"),x,z,scale:[scale,scale,scale],
        rotation:[Math.PI/2,yaw,0],burial:.09,color};
    }
    if(!placement){retained.push(p);continue;}
    used.add(p.anchorId);branches.push(placement);
    const {habitat,anchorId,...data}=placement;
    Object.assign(item,data,{kind:"branch"});
  }
  layout.placements.stick=retained;layout.placements.branch=branches;return layout;
}

// Ordered generation passes. Each owns its existing independent random
// streams and consumes the resolved output of the previous pass. The
// reference ordering is a compatibility contract for old checkpoints.
export function generateLayout(seed=defaultSeed,version=layoutVersion){
  const core=generateCampLayout(seed,version);
  addCrossingAnchors(core);
  const layout=expandLandscape(seed,core,{generateScatter,generateGrass,profiles});
  inheritLooseColors(layout);
  addForage(layout);
  addBaskets(layout);
  addCampsites(layout);
  replaceMatureTreeSticks(layout);
  layout.version=version;
  if(version>=40){addForkedSticks(layout);addDiscoveries(layout);}
  addWoodlandLitter(layout);
  if(version>=43)addCaveDiscoveries(layout);
  if(version>=44)addHollowDiscoveries(layout);
  return layout;
}
