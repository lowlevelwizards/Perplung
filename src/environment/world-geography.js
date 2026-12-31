// Version 44 and older deliberately share this authored geography. It is
// a reference recipe, not the default shape of future generated worlds.
// Keep locations here; the terrain compiler and placement passes interpret
// them. Never mutate a recipe or switch a module-global current world.
function immutable(value){
  if(value&&typeof value==="object"&&!Object.isFrozen(value)){
    for(const child of Object.values(value))immutable(child);
    Object.freeze(value);
  }
  return value;
}
const crossings={
  escarpment:Object.freeze({lower:Object.freeze([-19.65,20]),upper:Object.freeze([-23.6,20])}),
  gorge:Object.freeze({north:Object.freeze([-32.6,-11.15]),south:Object.freeze([-32.6,-1])})
};
export const referenceGeography=immutable({
  id:"woodland-reference",
  home:{x:0,z:0,spawn:{x:-1.55,z:-.2,yaw:0},pot:[-2.25,2.75],ropeCandidates:[[-2.1,.65],[-1.0,-2.2],[-2.8,.8]]},
  hills:{broadSeed:71319,detailSeed:81931},
  landforms:[
    {id:"west-ravine",kind:"ravine",x:-17,z:-9,yaw:.19,length:9.5,width:3.8,depth:2.55,floor:.95,bank:1.35},
    {id:"woodland-bluff",kind:"bluff",x:-17,z:10,yaw:-.16,length:9.5,width:9.0,height:2.9,top:1.65,west:6.5,east:1.25},
    {id:"north-berm",kind:"berm",x:-15,z:-25,yaw:1.04,length:6.8,width:4.0,height:.82,depth:.66},
    {id:"south-valley",kind:"valley",x:-20,z:35,yaw:.48,length:10.5,width:7.2,depth:1.8},
    {id:"east-cut",kind:"ravine",x:27,z:-17,yaw:-.42,length:6.8,width:3.8,depth:1.85,floor:.8,bank:1.55},
    {id:"western-highwoods",kind:"shelf",regional:true,x:-32,z:0,yaw:0,length:44,width:16,height:5.8,top:9.2,westTop:13.6,west:2.4,east:2.25},
    {id:"highwoods-gorge",kind:"ravine",regional:true,x:-30.6,z:-6.0,yaw:Math.PI/2,length:14.5,westLength:10.8,width:6.2,depth:5.1,floor:1.40,bank:2.0},
    {id:"southern-hollow",kind:"valley",regional:true,x:-8,z:29,yaw:-.16,length:15,width:12,depth:2.7}
  ],
  regionalGroups:[
    {base:"western-highwoods",cut:"highwoods-gorge",outlet:.40},
    {base:"southern-hollow"}
  ],
  crossings,
  routes:[
    [[0,-2],[.6,-4.6],[-1.9,-6.7],[-3.3,-9.3],[-2.7,-13],[-4.8,-17],[-7,-23]],
    [[2,1],[4.3,2.6],[6.6,1.8],[8.6,3.8],[10,6.3],[15,7.7],[23,10]],
    [[-2,1],[-4.2,2.7],[-6.2,4.7],[-7.6,8],[-6.5,12],[-10,18],[-12,23]],
    [[-3.3,-9.3],[.4,-10.4],[4.9,-8.0],[7.8,-3.6],[6.6,1.8]],
    // Continue the original routes into three connected outer woodland loops.
    // The western loop climbs at either end of the escarpment and crosses
    // the gorge at its far end. No trail is carved straight through a cliff.
    [[-7,-23],[-10,-31],[-17,-37],[-24,-41],[-32,-39],[-37,-32],[-40,-24],[-42,-15],[-43,-7],[-42,4],[-40,14],[-37,25],[-33,35],[-27,41],[-20,40],[-14,33],[-12,23]],
    [[23,10],[31,13],[37,22],[31,34],[19,39],[4,34],[-12,23]],
    [[-7,-23],[2,-28],[14,-35],[28,-31],[35,-18],[31,-4],[23,10]],
    // Two trailhead pairs approach future traversal routes without
    // falsely drawing walkable trails across their cliff faces.
    [[-10,18],[-13,19],[-16,20],crossings.escarpment.lower],
    [[-40,14],[-36.4,14.3],[-31.0,16.5],[-26.6,19.1],crossings.escarpment.upper],
    [[-42,-15],[-38.8,-13.2],[-35.9,-11.9],crossings.gorge.north],
    [[-42,4],[-38.5,3.4],[-35.2,.5],crossings.gorge.south],
    // A walkable gorge outlet prevents the floor becoming a trap.
    [[-3.3,-9.3],[-7.8,-7.4],[-12,-3.9],[-17,-3],[-20,-5.5],[-25,-6.1],[-30,-6.2],[-34,-6.4],[-38,-6.1]]
  ],
  watercourse:{
    bounds:{minX:3,maxX:23,minZ:-15,maxZ:46},
    reaches:[
      [11.0,-13.5,.32,0,.19],
      [12.2,-12,.29,1.05,.25],
      [14.4,-9,.17,1.25,.29],
      [16.3,-5,-.13,1.16,.32],
      [16.8,-1,-.49,1.38,.35],
      [14.7,3,-.54,1.24,.30],
      [12.1,6,-.58,1.14,.28],
      [9.8,9,-.65,1.65,.34],
      [8.8,12,-.68,2.75,.52],
      [9.8,15,-.70,1.62,.37],
      [11.9,18,-.76,1.13,.28],
      [13.3,22,-.81,1.20,.29],
      [12.1,26,-.86,1.38,.31],
      [10.1,30,-.94,1.32,.35],
      [8.7,34,-1.09,1.52,.35],
      [7.8,38,-1.28,2.32,.44],
      [6.9,41,-1.32,2.85,.50],
      [7.4,44,-1.32,0,.20]
    ],
    steppingZ:3,shoreStoneZ:[9.7,12.8,14.7],logBridgeZ:[-2,1,5,17,19]
  },
  ruins:{
    fieldstone:{hint:[-34,-23],radius:4.75,maxZ:-12,minY:4.3},
    hewn:{hint:[-34,27],radius:5.25,minZ:12,minY:4.3},
    megalithic:{hint:[28.7,27.3],radius:4.25,minX:23,minDistance:39.4}
  },
  dungeonSites:{
    cave:{minX:-24,maxX:-18,minZ:-24,maxZ:24,preferredZ:9},
    hollow:{treeMaxX:-24,treeMinZ:-30,treeMaxZ:34,
      lower:{minX:-21,maxX:-17,minZ:-31,maxZ:33}}
  }
});

// The version already travels in the room/checkpoint identity. W1 will
// introduce a new version here; earlier worlds retain the reference.
export function geographyForWorld(seed,version){
  if(version<=44)return referenceGeography;
  throw RangeError("No geography recipe for layout version "+version);
}
export const inRegion=(bounds,x,z)=>x>=bounds.minX&&x<=bounds.maxX&&z>=bounds.minZ&&z<=bounds.maxZ;
