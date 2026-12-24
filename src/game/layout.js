import { randomStream, sampleAnnulus, createAnchorSampler } from "../environment/generation.js";
import { stickSize, potSize, stonePalette, rockShapes } from "./catalog.js";

export const layoutVersion=1,defaultSeed=0,groundY=-.225,clearingLift=.007,clearingSize=4.4*Math.sqrt(3);
export const spawn={x:-1.55,z:-.2,yaw:0};
export const firepitId="campfire-0",firepitScale=.66,firepitRadius=1.15*firepitScale;
export function clearingCoverage(nx,ny){
  const angle=Math.atan2(ny,nx),edge=.84+.045*Math.sin(angle*3+.7)+.025*Math.cos(angle*7);
  const t=Math.max(0,Math.min(1,(edge-Math.hypot(nx,ny))/.17));
  return t*t*(3-2*t);
}
export function surfaceAt(x,z){
  const bare=clearingCoverage(x/(clearingSize/2),z/(clearingSize/2))>=.5;
  return {kind:bare?"dirt":"grass",y:groundY+(bare?clearingLift:0)};
}

// Atlas pixel bounds include a small transparent margin; the lower edge anchors each tuft.
export const cells = [
  [29, 41, 222, 222], [283, 35, 475, 222],
  [32, 286, 219, 476], [281, 305, 483, 476]
];


export function generateGrass(clearingRadius,seed=0){
  const tufts=[],contacts=[];
  const random=randomStream((1739^seed)>>>0),variety=randomStream((9137^seed)>>>0);
  function tuft(x, z, height, cell) {
    const [left, top, right, bottom] = cell;
    // Independent width and height, both centered on the requested 18% increase.
    const width = height * (right - left) / (bottom - top) * (1.18 + (variety() - 0.5) * 0.24);
    height *= 1.18 + (variety() - 0.5) * 0.24;
    const bend = height * (variety() - 0.5) * 0.28;
    const lean = width * (variety() - 0.5) * 0.20;
    if (Math.hypot(x,z) < clearingRadius + width / 2 + Math.abs(bend) + Math.abs(lean)) return;

    const hue = variety() * 2 - 1;
    const brightness = 1 + (variety() - 0.5) * 0.14 + hue * 0.055;
    const color = [brightness * (1 + hue * 0.14), brightness, brightness * (1 - hue * 0.18), 1];
    tufts.push({x,z,width,height,bend,lean,cell,color});
    contacts.push([x,z,width*.77,width*.62,.32]);
  }
  // Sparse, repeatable clusters around the study; keep the existing distribution.
  for (let ring = 0; ring < 3; ring++) {
    const patches = 6 + ring * 2;
    for (let p = 0; p < patches; p++) {
      const angle = (p + random() * 0.75) / patches * Math.PI * 2;
      const radius = clearingRadius + 0.7 + ring * 2.4 + random() * 0.85;
      const cx = Math.cos(angle) * radius, cz = Math.sin(angle) * radius;
      const count = 3 + Math.floor(random() * 3);
      for (let i = 0; i < count; i++) {
        const [dx,dz] = sampleAnnulus(random,0,0.65);
        const x = cx + dx, z = cz + dz;
        const height = 0.30 + random() * 0.20;
        if (Math.hypot(x,z) < clearingRadius + height * 0.6) continue;
        random(); // Preserve the seeded layout after removing crossed-plane rotation.
        tuft(x, z, height, cells[Math.floor(random() * cells.length)]);
      }
    }
  }

  return {tufts,contacts};
}
// Per-family authored settings. Depth is a fraction of actual rotated height.
// Zone: inner minimum, inner edge margin, outer edge margin, outer maximum.
const looseZone = [1.8,0.45,0.2,12];
export const profiles = {
  pebble:   { collectible: false, count: 18, inside: 7, zone: [1.75,0.65,0.15,11.5], bury: [0,0],       shadow: [0.80,0.85,0.25], colors: true },
  stick:    { count: 17, inside: 3, zone: looseZone, bury: [0.12,0.28], shadow: [1.02,0.58,0.34] },
  stone:    { count: 17, inside: 3, zone: looseZone, bury: [0.23,0.43], shadow: [0.86,0.80,0.37], colors: true },
  mushroom: { count: 13, bury: [0.05,0.15], shadow: [0.86,0.83,0.33] },
  pot: {count:1,bury:[0,0],shadow:[.80,.65,.36]},
  boulder: {collectible:false,count:12,bury:[.12,.28],shadow:[.66,.62,.50],colors:true}
};

export function generateScatter(clearingRadius,grassContacts,seed=0){
  const random = randomStream((6823^seed)>>>0), details = randomStream((1597^seed)>>>0);
  const range = (min, max) => min + random() * (max - min);
  const vary = (min,max) => min + details() * (max-min);
  const turn = () => range(0, Math.PI * 2);
  const occupied = grassContacts.map(([x,z,rx,rz]) => [x,z,Math.max(rx,rz) * 0.7]);
  occupied.push([0,0,1.55]); // Keep the firepit itself free.
  const anchor = createAnchorSampler(random, occupied);

  const placements = Object.fromEntries(Object.keys(profiles).map(kind => [kind, []]));
  const minerals = Object.values(stonePalette);
  const mineral = () => minerals[Math.floor(random() * minerals.length)];
  function place(kind, x, z, scale, rotation, color = null) {
    const profile = profiles[kind];
    const burial = vary(...profile.bury);
    const lean = kind === "mushroom" ? [vary(-0.16,0.16),vary(-0.16,0.16)] : null;
    placements[kind].push({x,z,scale,rotation,color,burial,lean});
  }
  const groundAnchor = (kind, index, radius) => {
    const {inside: innerCount, zone} = profiles[kind];
    const [insideMin, insideMargin, outsideMargin, max] = zone;
    const inside = index < innerCount;
    return anchor(inside ? insideMin : clearingRadius + outsideMargin,
      inside ? clearingRadius - insideMargin : max, radius);
  };

  // Sparse groups of tiny, slightly raised stones on both bare dirt and grass.
  for (let patch = 0; patch < profiles.pebble.count; patch++) {
    const center = groundAnchor("pebble",patch,0.32);
    if (!center) continue;
    const [x,z] = center, count = 3 + Math.floor(random()*4), phase = turn();
    for (let i = 0; i < count; i++) {
      const angle = phase + i/count*Math.PI*2 + range(-0.20,0.20);
      const radius = range(0.07,0.24);
      const width = range(0.055,0.145), depth = width*range(0.60,1.05);
      place("pebble", x+Math.cos(angle)*radius, z+Math.sin(angle)*radius,
        [width,range(0.035,0.085),depth], [range(-0.13,0.13),turn(),range(-0.13,0.13)],
        mineral());
    }
  }
  for (let i = 0; i < profiles.stick.count; i++) {
    const length=range(stickSize.length-stickSize.variation,stickSize.length+stickSize.variation),yaw=turn();
    const p = groundAnchor("stick",i,length*0.9);
    if (!p) continue;
    place("stick", ...p, [length,range(stickSize.thickness-.04,stickSize.thickness+.04),range(stickSize.thickness-.04,stickSize.thickness+.04)],
      [Math.PI/2 + range(-0.16,0.16),yaw,range(-0.05,0.05)]);
  }
  for (let i = 0; i < profiles.stone.count; i++) {
    const size = range(0.26,0.53), width = size*range(0.8,1.25), depth = size*range(0.75,1.2);
    const p = groundAnchor("stone",i,size*0.75);
    if (!p) continue;
    place("stone", ...p, [width,size*range(0.55,1.25),depth],
      [range(-0.16,0.16),turn(),range(-0.16,0.16)], mineral());
  }
  for (let i = 0; i < profiles.mushroom.count; i++) {
    const center = anchor(clearingRadius+0.55, i<7 ? 7.5 : 12, 0.40);
    if (!center) continue;
    const count = random()<0.54 ? 2 : 1, direction = turn();
    const [x,z] = center;
    for (let member=0; member<count; member++) {
      const offset = count===1 ? 0 : (member-0.5)*0.36;
      const size = member===0 ? range(0.28,0.43) : range(0.19,0.31);
      // Yaw remains random; tilt sets the cap plane while lean varies the stem separately.
      place("mushroom", x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,
        [size,size*range(0.87,1.15),size], [range(-0.18,0.18),turn(),range(-0.18,0.18)]);
    }
  }

  const potSpot=[[-2.25,2.75],[-.2,2.15],[.6,2.2]].find(([x,z])=>occupied.every(([px,pz,r])=>(x-px)**2+(z-pz)**2>(r+.62)**2))||anchor(1.8,clearingRadius-.5,.62)||[-2.4,.6];
  place("pot",...potSpot,[potSize,potSize,potSize],[0,0,0]);

  return placements;
}
// Approximate ground footprints for later decorative placement, independent of item generation.
function propFootprints(placements){
  return Object.entries(placements).flatMap(([kind,rows])=>rows.map(({x,z,scale})=>
    [x,z,kind==="pot"?.62:kind==="stick"?scale[0]*.60:Math.max(scale[0],scale[2])*.55]));
}
// Cosmetic, independently seeded foliage. Preserve every existing collectible placement.
export function generateBushes(clearingRadius,placements,seed=0){
  const random=randomStream((52741^seed)>>>0);
  const occupied=propFootprints(placements);
  const anchor=createAnchorSampler(random,occupied), bushes=[];
  for(let i=0;i<23;i++){
    const size=(.68+random()*.50)*1.4, depth=size*(.78+random()*.28);
    const spot=anchor(clearingRadius+.24+size*.5,i<10?6.5:11.8,size*.62);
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
export function generateBoulders(clearingRadius,placements,bushes,seed=0){
  const random=randomStream((96319^seed)>>>0),range=(a,b)=>a+(b-a)*random();
  const occupied=propFootprints(placements);
  occupied.push(...bushes.map(b=>[b.x,b.z,Math.max(b.width,b.depth)*.52]));
  const anchor=createAnchorSampler(random,occupied),rocks=[];
  const minerals=Object.values(stonePalette),profile=profiles.boulder;
  const appearance=randomStream((94303^seed)>>>0);
  for(let i=0;i<profile.count;i++){
    const large=i<5,size=large?range(1.65,2.65):range(.75,1.40);
    const width=size*range(.83,1.14),depth=size*range(.76,1.22);
    const radius=Math.max(width,depth)*.58;
    const spot=anchor(clearingRadius+radius+.20,i<7?8.5:13,radius);
    if(!spot)continue;
    const [x,z]=spot;
    rocks.push({x,z,scale:[width,size*range(.70,1.75),depth],
      rotation:[range(-.24,.24),range(0,Math.PI*2),range(-.24,.24)],
      color:minerals[Math.floor(random()*minerals.length)],burial:range(...profile.bury),lean:null,
      shape:rockShapes[(i+seed%rockShapes.length)%rockShapes.length],
      bands:appearance()<.40,moss:appearance()<.43});
  }
  return rocks;
}

export function generateLayout(seed=defaultSeed){
  const grass=generateGrass(clearingSize/2+.2,seed);
  const placements=generateScatter(clearingSize/2,grass.contacts,seed);
  const bushes=generateBushes(clearingSize/2,placements,seed);
  placements.boulder=generateBoulders(clearingSize/2,placements,bushes,seed);
  const items=Object.entries(placements).filter(([kind])=>profiles[kind].collectible!==false).flatMap(([kind,rows])=>rows.map((row,i)=>({...row,id:kind+"-"+i,kind})));
  return {seed,version:layoutVersion,grass,placements,items,bushes};
}
