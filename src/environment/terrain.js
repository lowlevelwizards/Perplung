import {chartAt,chartSection,forestExtent} from "../game/spaces.js";
import { createWatershed } from "./watershed.js";
import {compileRelief} from "./terrain-relief.js";
import {referenceGeography,inRegion} from "./world-geography.js";
import { outerHill } from "./landscape.js";
import { chunkBounds,chunkKey,chunkSize,createSpatialIndex,around,groundProfilesFor } from "../game/spatial.js";
import { clamp,smooth,lerp } from "../math.js";

// One renderer-independent height field. Keep the current camp level and
// the distant backdrop flat; future chunks can use the same samples.
export const groundY=-.225,clearingLift=.007,clearingSize=4.4*Math.sqrt(3);
export const campExtent=24,terrainExtent=forestExtent,terrainStep=.75,terrainCells=terrainExtent*2/terrainStep;
export const playableExtent=terrainExtent-.25;
export const dirtMaskSize=terrainExtent/campExtent*512;
export const terrainTileCells=chunkSize/terrainStep;
// Build once from immutable world geography; no camera or frame state.
export function createTerrainField(geography){
  const {localRelief,regionalRelief}=compileRelief(geography),waterBounds=geography.watercourse.bounds,home=geography.home;
  const stride=terrainCells+1,heights=new Float64Array(stride*stride),reliefSamples=new Float32Array(stride*stride);
  function hill(x,z){
    const r=Math.hypot(x-home.x,z-home.z),fade=smooth((r-4.35)/3.75)*(1-smooth((r-18)/5));
    return groundY+.85*fade*(.22+.58*Math.sin(.29*x+.17*z)+.40*Math.cos(.34*z-.12*x)+.20*Math.sin(.47*z-.12*x))+outerHill(x,z,terrainExtent,geography.hills);
  }
  const watershed=createWatershed(hill,geography.watercourse);
  const waterLevels=new Float64Array(heights.length),waterDepths=new Float64Array(heights.length),waterFlow=new Float32Array(heights.length*3);
  const waterProfile=watershed.profile,clearOfWater=watershed.clear;

  // Exact triangle interpolation matches the rendered mesh, including
  // positions between its vertices. The smooth slope is used for alignment.
  function latticeSample(x,z,field){
    if(Math.abs(x)>=terrainExtent||Math.abs(z)>=terrainExtent)return 0;
    const gx=(x+terrainExtent)/terrainStep,gz=(z+terrainExtent)/terrainStep;
    const i=Math.floor(gx),j=Math.floor(gz),u=gx-i,v=gz-j,k=j*stride+i;
    const a=field[k],b=field[k+1],c=field[k+stride],d=field[k+stride+1];
    return u>=v?a+(b-a)*u+(d-b)*v:a+(d-c)*u+(c-a)*v;
  }
  function terrainHeight(x,z){
    const chart=chartAt(x,z);if(chart)return chartSection(chart,x).y;
    if(Math.abs(x)>=terrainExtent||Math.abs(z)>=terrainExtent)return groundY;
    return latticeSample(x,z,heights);
  }
  function waterAt(x,z){
    // Most queries occur on dry ground; avoid interpolation out of the reach.
    if(!inRegion(waterBounds,x,z))return null;
    const depth=latticeSample(x,z,waterDepths);
    if(depth<=.006)return null;
    const p=waterProfile(z);
    return {depth,y:latticeSample(x,z,waterLevels),dx:p?.dx??0,dz:p?.dz??1,speed:p?.speed??0};
  }
  const reliefAt=(x,z)=>latticeSample(x,z,reliefSamples);
  function terrainSlope(x,z){
    const step=.22;
    return [(terrainHeight(x+step,z)-terrainHeight(x-step,z))/(2*step),
      (terrainHeight(x,z+step)-terrainHeight(x,z-step))/(2*step)];
  }
  function terrainNormal(x,z,amount=1){
    const [sx,sz]=terrainSlope(x,z),nx=-sx*amount,nz=-sz*amount,l=Math.hypot(nx,1,nz);
    return [nx/l,1/l,nz/l];
  }

  // Only the new landforms impose steep-face limits. Ordinary paths, existing
  // water and gentle hills retain their original movement behavior.
  function steepTerrain(x,z){
    return Math.abs(reliefAt(x,z))>.045&&Math.hypot(...terrainSlope(x,z))>.83;
  }
  function clearOfSteepTerrain(x,z,radius=0){
    // Test the footprint rather than just the prop's center. Avoid rooting
    // large trees/loot in the face of a cliff or hanging above a ditch.
    if(steepTerrain(x,z))return false;
    const r=Math.min(radius,.95);
    return !r||[[r,0],[-r,0],[0,r],[0,-r]].every(([dx,dz])=>!steepTerrain(x+dx,z+dz));
  }
  function limitTerrainWalk(start,end){
    const dx=end.x-start.x,dz=end.z-start.z,d=Math.hypot(dx,dz);
    if(d<1e-7)return end;
    // Most movement never enters relief; use the baked lattice, not a new
    // per-frame procedural hill or collision mesh.
    if(Math.abs(reliefAt(start.x,start.z))<.045&&Math.abs(reliefAt(end.x,end.z))<.045)return end;
    const n=Math.max(1,Math.ceil(d/.085)),startedSteep=steepTerrain(start.x,start.z),base=terrainHeight(start.x,start.z);
    let safe=0;
    for(let i=1;i<=n;i++){
      const t=i/n,x=start.x+dx*t,z=start.z+dz*t;
      if(steepTerrain(x,z)&&!(startedSteep&&terrainHeight(x,z)<=base+.005))break;
      safe=t;
    }
    return safe===1?end:{...end,x:start.x+dx*safe,z:start.z+dz*safe};
  }
  // The camera uses the same height samples. Raise only the limiting
  // orbit angle when a ridge would occlude the player or bury the eye.
  function terrainOrbitLimit(target,alpha,radius,focus=null,hulls=null){
    const base=Math.PI/2-.025,c=Math.cos(alpha),s=Math.sin(alpha);
    let beta=base;
    for(let d=.30;d<radius;d+=.30){
      const height=groundHeight(hulls,target.x+c*d,target.z+s*d);
      // Aim clearance below the center, so the bank does not hide the
      // character’s legs while leaving only its head visible.
      const rise=height-target.y+.52+.10*d/radius;
      if(rise<=0)continue;
      // If the camera is closer in horizontal projection than this
      // sample, it cannot intersect it. Otherwise its sightline must rise.
      beta=Math.min(beta,Math.max(Math.asin(Math.max(0,d-.15)/radius),Math.atan2(d,rise)));
    }
    // The camera target eases behind the actor during a fast descent.
    // In a steep ravine, test the ray from the actual lower body to the
    // candidate eye as well; a clear target alone can hide most of the rig.
    if(focus){
      const fromY=focus.y+.15;
      const clear=angle=>{
        const reach=radius*Math.sin(angle),ex=target.x+c*reach,ez=target.z+s*reach,ey=target.y+radius*Math.cos(angle),
          dx=ex-focus.x,dz=ez-focus.z,dist=Math.hypot(dx,dz),n=Math.max(1,Math.ceil(dist/.16));
        for(let i=1;i<=n;i++){
          const t=i/n;
          if(lerp(fromY,ey,t)<groundHeight(hulls,focus.x+dx*t,focus.z+dz*t)+.07+.06*t)return false;
        }
        return true;
      };
      if(!clear(beta)){
        let lo=.045,hi=beta;
        if(!clear(lo))return lo;
        for(let i=0;i<8;i++){const middle=(lo+hi)*.5;if(clear(middle))lo=middle;else hi=middle;}
        beta=lo;
      }
    }
    return beta;
  }
  function limitTerrainAir(start,end){
    // An airborne actor may fall into a valley or cross a ledge only once
    // its soles actually clear the rising bank. Don't snap onto its crown.
    if(!steepTerrain(end.x,end.z))return end;
    const ground=terrainHeight(end.x,end.z);
    return ground>Math.max(start.y,end.y)+.025&&ground>terrainHeight(start.x,start.z)+.015?
      {...end,x:start.x,z:start.z}:end;
  }

  // Rotate a vector from world up to the surface normal without changing yaw
  // or scale. Used by shared placement geometry and presentation matrices.
  function tiltVector(x,y,z,[nx,ny,nz]){
    const ax=nz,az=-nx,px=-az*y,py=az*x-ax*z,pz=ax*y,k=1/(1+ny);
    return [x+px-az*py*k,y+py+(az*px-ax*pz)*k,z+pz+ax*py*k];
  }

  const clearingEdge=angle=>.84+.045*Math.sin(angle*3+.7)+.025*Math.cos(angle*7);
  function clearingCoverage(nx,ny){
    return smooth((clearingEdge(Math.atan2(ny,nx))-Math.hypot(nx,ny))/.17);
  }

  // A small network of curving, connected footpaths with variable widths,
  // not a grid of straight road strips. Sample the authored spline once.
  const routes=geography.routes;
  const trailSegments=[];
  function curve(a,b,c,d,t){
    return b.map((v,k)=>.5*((2*v)+(-a[k]+c[k])*t+(2*a[k]-5*v+4*c[k]-d[k])*t*t+(-a[k]+3*v-3*c[k]+d[k])*t*t*t));
  }
  routes.forEach((route,index)=>{
    let previous=route[0],distance=0;
    for(let i=0;i<route.length-1;i++)for(let j=1;j<=8;j++){
      const next=curve(route[Math.max(0,i-1)],route[i],route[i+1],route[Math.min(route.length-1,i+2)],j/8);
      distance+=Math.hypot(next[0]-previous[0],next[1]-previous[1]);
      const width=(index===3||index>=7?.40:.58)+.085*Math.sin(distance*.74+index)+.048*Math.cos(distance*1.61-index);
      trailSegments.push({a:previous,b:next,width});previous=next;
    }
  });
  function segmentDistance(x,z,{a,b}){
    const dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1),0,1);
    return Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t);
  }
  function sampleTrail(random,max){
    const candidates=trailSegments.filter(s=>Math.hypot(...s.a)<max-.3);
    if(!candidates.length)return null;
    const s=candidates[Math.floor(random()*candidates.length)],t=random(),d=(random()-.5)*s.width;
    const dx=s.b[0]-s.a[0],dz=s.b[1]-s.a[1],length=Math.hypot(dx,dz)||1;
    return [lerp(s.a[0],s.b[0],t)+dz/length*d,lerp(s.a[1],s.b[1],t)-dx/length*d];
  }
  const trailIndex=createSpatialIndex(6);
  for(const s of trailSegments){
    const r=s.width+.12;
    trailIndex.set(s,s,{minX:Math.min(s.a[0],s.b[0])-r,maxX:Math.max(s.a[0],s.b[0])+r,minZ:Math.min(s.a[1],s.b[1])-r,maxZ:Math.max(s.a[1],s.b[1])+r});
  }
  function clearOfTrails(x,z,radius=0){
    return trailIndex.query(around(x,z,radius)).every(s=>segmentDistance(x,z,s)>s.width+radius+.12);
  }
  function trailsInBounds(bounds){return trailIndex.query(bounds);}
  function sampleLocalTrail(random,segments,edge=false){
    if(!segments.length)return null;
    const s=segments[Math.floor(random()*segments.length)],t=random(),dx=s.b[0]-s.a[0],dz=s.b[1]-s.a[1],length=Math.hypot(dx,dz)||1;
    const d=edge?(s.width+.04+random()*.34)*(random()<.5?-1:1):(random()-.5)*s.width;
    return [lerp(s.a[0],s.b[0],t)+dz/length*d,lerp(s.a[1],s.b[1],t)-dx/length*d];
  }
  const maskStep=terrainExtent*2/dirtMaskSize;
  // Rasterize just each segment's bounding rectangle. This is a startup-only
  // CPU mask that both the material and ecology/surface queries consume.
  const dirtMask=new Uint8Array(dirtMaskSize*dirtMaskSize);
  const rockMask=new Uint8Array(dirtMask.length);
  function paint(minX,maxX,minZ,maxZ,coverage,mask=dirtMask){
    const from=(x)=>Math.max(0,Math.floor((x+terrainExtent)/maskStep)),to=(x)=>Math.min(dirtMaskSize-1,Math.ceil((x+terrainExtent)/maskStep));
    for(let j=from(minZ);j<=to(maxZ);j++)for(let i=from(minX);i<=to(maxX);i++){
      const x=(i+.5)*maskStep-terrainExtent,z=(j+.5)*maskStep-terrainExtent,k=j*dirtMaskSize+i;
      mask[k]=Math.max(mask[k],Math.round(255*coverage(x,z)));
    }
  }
  const clearingRadius=clearingSize/2;
  paint(home.x-clearingRadius,home.x+clearingRadius,home.z-clearingRadius,home.z+clearingRadius,(x,z)=>clearingCoverage((x-home.x)/clearingRadius,(z-home.z)/clearingRadius));
  // Sculpt water against the original hills first and use the identical
  // triangle interpolation for the visible bank, authoritative floor and depth.
  for(let j=0;j<stride;j++)for(let i=0;i<stride;i++){
    const x=i*terrainStep-terrainExtent,z=j*terrainStep-terrainExtent,k=j*stride+i;
    const regional=regionalRelief(x,z);
    let delta=localRelief(x,z);
    if(delta!==0){
      // Main paths remain real walkaround routes, not narrow cuts through
      // the cliff. Leave the original creek corridor and camp untouched.
      let gap=Infinity;for(const s of trailIndex.query(around(x,z,4)))gap=Math.min(gap,segmentDistance(x,z,s)-s.width);
      delta*=smooth((gap-.75)/2.8)*smooth((Math.hypot(x-home.x,z-home.z)-7)/4)*smooth((terrainExtent-Math.max(Math.abs(x),Math.abs(z)))/3);
    }
    delta+=regional*smooth((Math.hypot(x-home.x,z-home.z)-7)/4)*smooth((terrainExtent-Math.max(Math.abs(x),Math.abs(z)))/3);
    if(inRegion(waterBounds,x,z))delta=0;
    reliefSamples[k]=delta;
    const p=watershed.form(x,z,hill(x,z)+delta,inRegion(waterBounds,x,z)?pathCoverage(x,z):0);
    heights[k]=p.height;waterLevels[k]=p.level;waterDepths[k]=p.level-p.height;
    waterFlow.set([p.dx,p.dz,p.speed],k*3);
  }
  // A narrow irregular exposed sand ribbon, extending below the water.
  // The ordinary terrain texture and ground decoration rules share it.
  paint(waterBounds.minX,waterBounds.maxX,waterBounds.minZ,waterBounds.maxZ,(x,z)=>{
    const base=hill(x,z),p=watershed.form(x,z,base,0),d=p.bank;
    return d*(.84+.12*Math.sin(x*1.7+z*.91));
  });
  for(const s of trailSegments){
    const r=s.width+.25;
    paint(Math.min(s.a[0],s.b[0])-r,Math.max(s.a[0],s.b[0])+r,Math.min(s.a[1],s.b[1])-r,Math.max(s.a[1],s.b[1])+r,
      (x,z)=>smooth((s.width+.14-segmentDistance(x,z,s))/.29));
  }
  // Keep the non-relief paint separate for the renderer so it can restore
  // turf on genuine crests without erasing authored trails, shores or camps.
  const baseDirtMask=dirtMask.slice();
  // Bare earth and exposed stone follow the actual sculpted slopes. The
  // old dirt coverage still owns ecology/footsteps; stone is a pigment
  // channel in the same terrain material, not extra rock-wall meshes.
  for(let j=0;j<dirtMaskSize;j++)for(let i=0;i<dirtMaskSize;i++){
    const x=(i+.5)*maskStep-terrainExtent,z=(j+.5)*maskStep-terrainExtent,k=j*dirtMaskSize+i;
    const influence=smooth((Math.abs(reliefAt(x,z))-.09)/.27);
    if(influence<=0)continue;
    const [sx,sz]=terrainSlope(x,z),grade=Math.hypot(sx,sz);
    const irregular=.055*Math.sin(x*2.45+z*.75)+.045*Math.sin(z*3.45-x*1.8);
    const dirt=influence*smooth((grade-.28+irregular)/.32);
    const patches=.74+.26*smooth(.48+.32*Math.sin(x*.95+z*1.65)+.26*Math.cos(x*1.85-z*.87));
    const stone=influence*smooth((grade-.62+irregular)/.38)*patches;
    dirtMask[k]=Math.max(dirtMask[k],Math.round(Math.max(dirt,stone)*255));
    rockMask[k]=Math.max(rockMask[k],Math.round(stone*255));
  }
  // A route is the compacted winding trail, not the entire campsite
  // clearing. The same indexed segments paint the terrain mask.
  function pathCoverage(x,z){
    let cover=0;
    for(const s of trailIndex.query(around(x,z,.14)))cover=Math.max(cover,smooth((s.width+.14-segmentDistance(x,z,s))/.29));
    return cover*(1-clearingCoverage((x-home.x)/clearingRadius,(z-home.z)/clearingRadius));
  }
  // Same authored irregular clearing edge, expressed as a rotated ellipse.
  // Generated paint changes the material only, not the shared height field.
  function siteClearingCoverage(x,z,site){
    const {rx,rz,yaw}=site.clearing,c=Math.cos(yaw),s=Math.sin(yaw),dx=x-site.x,dz=z-site.z;
    return clearingCoverage((dx*c-dz*s)/rx,(dx*s+dz*c)/rz);
  }
  function accessCoverage(x,z,site){
    let coverage=0;const access=site.access;
    if(access)for(let i=1;i<access.points.length;i++){
      const a=access.points[i-1],b=access.points[i],dx=b.x-a.x,dz=b.z-a.z,t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);
      coverage=Math.max(coverage,smooth((access.width+.13-Math.hypot(x-a.x-dx*t,z-a.z-dz*t))/.27));
    }
    return coverage;
  }
  const campsiteCoverage=(x,z,site)=>Math.max(siteClearingCoverage(x,z,site),accessCoverage(x,z,site));
  const campsitePathCoverage=(x,z,site)=>accessCoverage(x,z,site)*(1-siteClearingCoverage(x,z,site));
  const layoutMasks=new WeakMap(),baseLayoutMasks=new WeakMap();
  function dirtMaskForLayout(layout,includeRelief=true){
    const source=includeRelief?dirtMask:baseDirtMask,cache=includeRelief?layoutMasks:baseLayoutMasks;
    if(!layout.campsites?.length)return source;
    let mask=cache.get(layout);
    if(mask)return mask;
    mask=source.slice();
    for(const site of layout.campsites){
      const r=Math.max(site.clearing.rx,site.clearing.rz);
      const pts=site.access?.points??[],w=(site.access?.width??0)+.2;
      paint(Math.min(site.x-r,...pts.map(p=>p.x-w)),Math.max(site.x+r,...pts.map(p=>p.x+w)),
        Math.min(site.z-r,...pts.map(p=>p.z-w)),Math.max(site.z+r,...pts.map(p=>p.z+w)),(x,z)=>campsiteCoverage(x,z,site),mask);
    }
    cache.set(layout,mask);return mask;
  }
  function dirtCoverage(x,z,mask=dirtMask){
    if(Math.abs(x)>=terrainExtent||Math.abs(z)>=terrainExtent)return 0;
    const gx=(x+terrainExtent)/maskStep-.5,gz=(z+terrainExtent)/maskStep-.5;
    const i=clamp(Math.floor(gx),0,dirtMaskSize-1),j=clamp(Math.floor(gz),0,dirtMaskSize-1),
      ii=Math.min(i+1,dirtMaskSize-1),jj=Math.min(j+1,dirtMaskSize-1),
      u=clamp(gx-i,0,1),v=clamp(gz-j,0,1);
    return lerp(lerp(mask[j*dirtMaskSize+i],mask[j*dirtMaskSize+ii],u),lerp(mask[jj*dirtMaskSize+i],mask[jj*dirtMaskSize+ii],u),v)/255;
  }
  function surfaceAt(x,z,mask=dirtMask){
    const chart=chartAt(x,z);if(chart)return {kind:"dirt",y:chartSection(chart,x).y};
    const originalDirt=dirtCoverage(x,z)>=.5,dirt=mask===dirtMask?originalDirt:dirtCoverage(x,z,mask)>=.5;
    const water=waterAt(x,z);
    return water?{kind:"water",y:terrainHeight(x,z),waterY:water.y,depth:water.depth,flow:[water.dx,water.dz]}:
      {kind:dirt?"dirt":"grass",y:terrainHeight(x,z)+(originalDirt?clearingLift:0)};
  }

  // The ordinary terrain remains immutable. A dungeon approach owns only
  // its local sampled surface, scoped to the collision array of this world.
  function localGroundProfile(hulls,x,z,margin=0){
    const profiles=groundProfilesFor(hulls);if(!profiles)return null;
    for(const p of profiles){const b=p.bounds;if(x>=b.minX-margin&&x<=b.maxX+margin&&z>=b.minZ-margin&&z<=b.maxZ+margin)return p;}
    return null;
  }
  function groundHeight(hulls,x,z){return localGroundProfile(hulls,x,z)?.ground(x,z)??terrainHeight(x,z);}
  function groundSurface(hulls,x,z,mask=dirtMask){
    const base=surfaceAt(x,z,mask),p=localGroundProfile(hulls,x,z);
    if(!p)return base;
    const delta=p.ground(x,z)-terrainHeight(x,z);
    return Math.abs(delta)<1e-8?base:{...base,y:base.y+delta,kind:"dirt"};
  }
  function groundNormal(hulls,x,z){
    if(!localGroundProfile(hulls,x,z))return terrainNormal(x,z);
    const step=.22,nx=-(groundHeight(hulls,x+step,z)-groundHeight(hulls,x-step,z))/(2*step),nz=-(groundHeight(hulls,x,z+step)-groundHeight(hulls,x,z-step))/(2*step),l=Math.hypot(nx,1,nz);
    return [nx/l,1/l,nz/l];
  }

  // Seat rigid geometry against the ground at its actual vertex locations,
  // including slope/curvature. 'surface' can be an alternate vertical datum
  // for local geometry queries; elevated collectibles use their crown instead.
  function seatTerrain(points,x,z,surface,burial,height=terrainHeight){
    const center=height(x,z);let lift=-Infinity,min=Infinity,max=-Infinity;
    for(const p of points){
      lift=Math.max(lift,surface+height(p.x,p.z)-center-p.y);
      min=Math.min(min,p.y);max=Math.max(max,p.y);
    }
    return {lift:lift-burial,min,max,height:max-min};
  }


  // Geometric samples are shared globally. Every detailed tile uses the
  // original lattice and diagonal; a coarser render tile keeps full-resolution
  // perimeter vertices so its neighbors never need duplicated skirts.
  function terrainTileDescriptors(){
    const first=-terrainExtent/chunkSize,last=terrainExtent/chunkSize,tiles=[];
    for(let z=first;z<last;z++)for(let x=first;x<last;x++){
      const bounds=chunkBounds(x,z),n=terrainTileCells,base=latticeIndex(bounds.minX,bounds.minZ);
      let minY=Infinity,maxY=-Infinity;
      for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
        const height=heights[base+j*stride+i];minY=Math.min(minY,height);maxY=Math.max(maxY,height);
      }
      tiles.push({key:chunkKey(x,z),x,z,bounds,minY,maxY});
    }
    return tiles;
  }
  function meshBuilder(){
    const positions=[],normals=[],uvs=[],indices=[],vertices=new Map();
    function vertex(x,z){
      const key=`${x}:${z}`;if(vertices.has(key))return vertices.get(key);
      const id=positions.length/3;vertices.set(key,id);
      positions.push(x,terrainHeight(x,z)-groundY,z);normals.push(...terrainNormal(x,z));
      // Original grass tile UV scale and phase, independent of region.
      uvs.push((x+100)/200,(z+100)/200);return id;
    }
    function quad(x0,z0,x1,z1){
      const a=vertex(x0,z0),b=vertex(x1,z0),c=vertex(x0,z1),d=vertex(x1,z1);
      indices.push(a,b,d,a,d,c);
    }
    return {vertex,quad,indices,finish:()=>({positions,normals,uvs,indices})};
  }
  function terrainTileData(tile,lod=1,cutouts=[]){
    if(![1,2,4,8].includes(lod))throw RangeError("Terrain LOD must divide the shared lattice");
    const {minX,minZ}=tile.bounds,mesh=meshBuilder(),n=terrainTileCells;
    const at=(i,j)=>mesh.vertex(minX+i*terrainStep,minZ+j*terrainStep);
    for(let j=0;j<n;j+=lod)for(let i=0;i<n;i+=lod){
      const x=i+lod,z=j+lod;
      // Entrance replacement meshes share the original lattice boundary.
      const cx=minX+(i+lod/2)*terrainStep,cz=minZ+(j+lod/2)*terrainStep;
      if(cutouts.length&&cutouts.some(b=>cx>b.minX&&cx<b.maxX&&cz>b.minZ&&cz<b.maxZ))continue;
      // Edge cells of coarse tiles share every detailed boundary point.
      const border=lod>1&&(i===0||j===0||x===n||z===n);
      if(!border){const a=at(i,j),b=at(x,j),c=at(i,z),d=at(x,z);mesh.indices.push(a,b,d,a,d,c);continue;}
      const ring=[];
      for(let k=i;k<x;k+=j===0?1:lod)ring.push(at(k,j));
      for(let k=j;k<z;k+=x===n?1:lod)ring.push(at(x,k));
      for(let k=x;k>i;k-=z===n?1:lod)ring.push(at(k,z));
      for(let k=z;k>j;k-=i===0?1:lod)ring.push(at(i,k));
      const center=at(i+lod/2,j+lod/2);
      for(let k=0;k<ring.length;k++)mesh.indices.push(center,ring[k],ring[(k+1)%ring.length]);
    }
    return mesh.finish();
  }

  // Flat horizon uses just four strips. Their inside edges share the exact
  // detailed tile boundary vertices and their corners share coordinates.
  function terrainBackdropData(){
    const mesh=meshBuilder(),e=terrainExtent,outer=Math.max(100,e+24);
    const axis=Array.from({length:terrainCells+1},(_,i)=>i*terrainStep-e);
    for(let i=0;i<axis.length-1;i++){
      mesh.quad(axis[i],-outer,axis[i+1],-e);
      mesh.quad(axis[i],e,axis[i+1],outer);
    }
    const longAxis=[-outer,...axis,outer];
    for(let i=0;i<longAxis.length-1;i++){
      mesh.quad(-outer,longAxis[i],-e,longAxis[i+1]);
      mesh.quad(e,longAxis[i],outer,longAxis[i+1]);
    }
    return mesh.finish();
  }


  // The water mesh is clipped on the same diagonal as the terrain. Shore
  // intersections are calculated once, not via a screen-space depth pass.
  const waterTileCandidate=({bounds:b})=>!(b.maxX<waterBounds.minX||b.minX>waterBounds.maxX||b.maxZ<waterBounds.minZ||b.minZ>waterBounds.maxZ);
  const latticeIndex=(x,z)=>Math.round((z+terrainExtent)/terrainStep)*stride+Math.round((x+terrainExtent)/terrainStep);
  // Terrain streaming only needs to know whether its detailed shore is
  // required. Do not allocate and clip a second full water mesh for that test.
  function terrainTileHasRelief(tile){
    const {minX,minZ}=tile.bounds,n=terrainTileCells,base=latticeIndex(minX,minZ);
    // Sharp ridges must not turn into flat planes in coarse terrain tiles.
    for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
      const k=base+j*stride+i;
      // High flat ground is still cheap at distance. Only terrain whose
      // actual local slope demands full geometry keeps the exact tile.
      if(i<n&&Math.max(Math.abs(reliefSamples[k]),Math.abs(reliefSamples[k+1]))>.045&&Math.abs(heights[k+1]-heights[k])>.40||
         j<n&&Math.max(Math.abs(reliefSamples[k]),Math.abs(reliefSamples[k+stride]))>.045&&Math.abs(heights[k+stride]-heights[k])>.40)return true;
    }
    return false;
  }
  function waterTileHasWater(tile){
    if(!waterTileCandidate(tile))return false;
    const {minX,minZ}=tile.bounds,n=terrainTileCells,base=latticeIndex(minX,minZ);
    for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)if(waterDepths[base+j*stride+i]>.006)return true;
    return false;
  }
  function waterTileData(tile){
    if(!waterTileHasWater(tile))return null;
    const positions=[],uvs=[],colors=[],indices=[];
    const {minX,minZ}=tile.bounds,n=terrainTileCells,base=latticeIndex(minX,minZ),samples=[];
    // Each lattice vertex is immutable, shared by its adjacent triangles.
    for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
      const x=minX+i*terrainStep,z=minZ+j*terrainStep,k=base+j*stride+i;
      samples.push([x,waterLevels[k],z,waterDepths[k],waterFlow[k*3],waterFlow[k*3+1],waterFlow[k*3+2]]);
    }
    const at=(i,j)=>samples[j*(n+1)+i];
    function tri(a,b,c){
      if(a[3]<=.006&&b[3]<=.006&&c[3]<=.006)return;
      const polygon=[],v=[a,b,c];
      for(let i=0;i<3;i++){
        const p=v[i],q=v[(i+1)%3],inside=p[3]>.006,next=q[3]>.006;
        if(inside)polygon.push(p);
        if(inside!==next){const t=(.006-p[3])/(q[3]-p[3]);polygon.push(p.map((v,k)=>lerp(v,q[k],t)));}
      }
      const first=positions.length/3;
      for(const p of polygon){positions.push(p[0],p[1]+.003,p[2]);uvs.push(p[3],p[6]);colors.push(.5+.5*p[4],.5+.5*p[5],0,1);}
      for(let i=1;i<polygon.length-1;i++)indices.push(first,first+i,first+i+1);
    }
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=at(i,j),b=at(i+1,j),c=at(i,j+1),d=at(i+1,j+1);tri(a,b,d);tri(a,d,c);}
    return indices.length?{positions,uvs,colors,indices}:null;
  }
  return Object.freeze({
    geography,waterProfile,clearOfWater,terrainHeight,waterAt,
    reliefAt,terrainSlope,terrainNormal,steepTerrain,clearOfSteepTerrain,
    limitTerrainWalk,terrainOrbitLimit,limitTerrainAir,tiltVector,clearingEdge,
    clearingCoverage,trailSegments,sampleTrail,clearOfTrails,trailsInBounds,
    sampleLocalTrail,dirtMask,rockMask,pathCoverage,campsiteCoverage,
    campsitePathCoverage,dirtMaskForLayout,dirtCoverage,surfaceAt,localGroundProfile,
    groundHeight,groundSurface,groundNormal,seatTerrain,terrainTileDescriptors,
    terrainTileData,terrainBackdropData,terrainTileHasRelief,waterTileHasWater,waterTileData
  });
}

// Cache by the immutable geometry recipe, not by global "current seed".
// This compatibility facade is the only field used by versions 39–44.
// New geographic versions must thread their own field through callers
// before enabling them for simulation; never switch this shared facade.
const fields=new WeakMap();
export function terrainForGeography(geography){
  let field=fields.get(geography);
  if(!field){field=createTerrainField(geography);fields.set(geography,field);}
  return field;
}
export const referenceTerrain=terrainForGeography(referenceGeography);
export const {
  waterProfile,clearOfWater,terrainHeight,waterAt,reliefAt,
  terrainSlope,terrainNormal,steepTerrain,clearOfSteepTerrain,limitTerrainWalk,
  terrainOrbitLimit,limitTerrainAir,tiltVector,clearingEdge,clearingCoverage,
  trailSegments,sampleTrail,clearOfTrails,trailsInBounds,sampleLocalTrail,
  dirtMask,rockMask,pathCoverage,campsiteCoverage,campsitePathCoverage,
  dirtMaskForLayout,dirtCoverage,surfaceAt,localGroundProfile,groundHeight,
  groundSurface,groundNormal,seatTerrain,terrainTileDescriptors,terrainTileData,
  terrainBackdropData,terrainTileHasRelief,waterTileHasWater,waterTileData
}=referenceTerrain;
