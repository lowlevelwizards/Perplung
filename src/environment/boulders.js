import {generatedRGBA} from "./procedural-textures.js";
import { rockGeometry,rockDetailGeometry } from "./rock-geometry.js";
import { stonePalette } from "../game/catalog.js";
import { setGloss } from "../materials.js";
import { randomStream } from "./generation.js";
import { mineralPatches, mossPattern, rgb, surfaceHeightTint as rockTint, createStonePigment, stoneProjection } from "./surface-pigment.js";
import { clamp as bound } from "../math.js";
import { cells } from "../game/layout.js";


const clamp=n=>bound(n,0,1);
const minerals=Object.values(stonePalette),atlasW=1024,atlasH=1024,columns=6,tileW=170,tileH=256;
const side={x:4,y:4,w:162,h:92},cap={x:4,y:104,w:146,h:146};
function slot(color,bands,moss){
  const mineral=Math.max(0,minerals.indexOf(color)),style=(bands?1:0)+(moss?2:0);
  return mineral*4+style;
}
// Masonry can be much wider than it is deep. Keep circular moss spots
// circular in world space by preserving a shared cap texel scale.
function capCoordinate(rock,angle){
  if(rock.ruinId&&rock.pigment<1)angle=-angle;
  const longest=Math.max(rock.scale[0],rock.scale[2]),sx=rock.ruinId?rock.scale[0]/longest:1,sz=rock.ruinId?rock.scale[2]/longest:1;
  return [.5+.49*Math.cos(angle)*sx,.5+.49*Math.sin(angle)*sz];
}
function atlasUV(index,rect,u,v){
  return [((index%columns)*tileW+rect.x+.5+u*(rect.w-1))/atlasW,
    (Math.floor(index/columns)*tileH+rect.y+.5+v*(rect.h-1))/atlasH];
}
// A few intentional, graphic marks: broad round flecks and blunt scrapes.
// Keep their size independent of texture resolution; no fine-grain noise.
function surfaceMarks(seed,top){
  const random=randomStream(seed),aspect=top?1:2.7,marks=[];
  const count=top?7:14;
  for(let i=0;i<count;i++){
    const scrape=i>=(top?5:10),r=(top?.032:.040)+random()*.025;
    const angle=scrape?(random()-.5)*1.4:0,c=Math.cos(angle),s=Math.sin(angle);
    const a=(i+random()*.55)*Math.PI*2/count,d=.16+random()*.21;
    const x=top?.5+Math.cos(a)*d:(.08+random()*.84)*aspect;
    const y=top?.5+Math.sin(a)*d:.12+random()*.76;
    marks.push({x,y,r,stretch:scrape?4.4:1,c,s,
      shade:i%3===0?.86:1.17});
  }
  return (u,v)=>{
    for(const m of marks){
      const dx=u*aspect-m.x,dy=v-m.y;
      const a=(dx*m.c+dy*m.s)/m.stretch,b=-dx*m.s+dy*m.c;
      if(a*a+b*b<m.r*m.r*(m.stretch===1?1:.28))return m.shade;
    }
    return 1;
  };
}

const mossPatterns=new Map();
function mossAtFor(i){
  if(!mossPatterns.has(i))mossPatterns.set(i,mossPattern(i*31+15));
  return mossPatterns.get(i);
}

// One purposeful kinked fracture, projected over cap and side together.
// The fork stops naturally instead of turning into repeated random scratches.
function fracturePattern(seed){
  const random=randomStream(seed+237),a=random()*Math.PI*2,c=Math.cos(a),s=Math.sin(a);
  const rotate=([x,y])=>[.5+x*c-y*s,.5+x*s+y*c];
  const points=[[-.74,-.08],[-.43,-.035],[-.24,.065],[-.095,.045]].map(rotate);
  const fork=[points[2],rotate([-.10,.20]),rotate([-.04,.28])];
  const segments=[...points.slice(1).map((p,i)=>[points[i],p]),...fork.slice(1).map((p,i)=>[fork[i],p])];
  return (u,v)=>{
    for(let i=0;i<segments.length;i++){
      const [[x,y],[xx,yy]]=segments[i],dx=xx-x,dy=yy-y,t=clamp(((u-x)*dx+(v-y)*dy)/(dx*dx+dy*dy));
      const width=(i<3?.011:.006)*(1-.35*t);
      if((u-x-dx*t)**2+(v-y-dy*t)**2<width*width)return .75;
    }
    return 1;
  };
}
function mineralAtlas(scene,used){
  const data=new Uint8Array(atlasW*atlasH*4);
  for(const index of used){
    const mineral=rgb(minerals[Math.floor(index/4)]),bands=!!(index&1),moss=!!(index&2),seed=Math.floor(index/4)*31+15;
    const mossAt=moss?mossAtFor(Math.floor(index/4)):null,patchAt=mineralPatches(seed),veins=createStonePigment(seed,bands),base=[0,0,0],projected=[0,0,0];
    const crackAt=!bands&&Math.floor(index/4)%3===2?fracturePattern(seed):null;
    const fill=(rect,top)=>{
      const surfaceSeed=seed+(top?24:0);
      const markAt=surfaceMarks(surfaceSeed,top);
      // Pad the UV islands so texture filtering does not bleed between tiles.
      for(let y=-3;y<rect.h+3;y++)for(let x=-3;x<rect.w+3;x++){
        const u=clamp(x/(rect.w-1)),v=clamp(y/(rect.h-1));
        const [px,py,h]=stoneProjection(u,v,top,projected);
        const green=mossAt?.(px,py);
        const p=(((Math.floor(index/columns)*tileH+rect.y+y)*atlasW)+(index%columns)*tileW+rect.x+x)*4;
        if(green){
          for(let c=0;c<3;c++)data[p+c]=green[c];
        }else{
          const shade=markAt(u,v)*patchAt(px,py)*(crackAt?.(px,py)??1);
          // Restore the original mineral mottling, carved marks and
          // pigment. Replace only the former straight bands with gently
          // wrapped veins; no new wash, grain or height treatment.
          for(let c=0;c<3;c++)base[c]=Math.round(Math.min(255,mineral[c]*shade));
          veins(base,px,py,h,data,p);
        }
        data[p+3]=255;
      }
    };
    fill(side,false);fill(cap,true);
  }
  const texture=generatedRGBA(data,atlasW,atlasH,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE,true);
  texture.wrapU=texture.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return texture;
}

// The grass renderer already has a batched tuft atlas. Use exact cap
// triangle contacts so the tiny foliage never floats above the stone.
// A continuous gradient across the height of the architecture, with only
// a small local stone gradient. Avoid the repeated dark-to-light stripes
// that made each individual course look like a separate painted toy.
function stoneTint(rock,y,placement,visibleHeight){
  const h=clamp((y-placement.surface)/visibleHeight);
  if(!rock.ruinId)return rockTint(h);
  const siteHeight=.20+.72*clamp((y-rock.ruinBase)/3.0),local=rockTint(.20+.72*h);
  return rockTint(siteHeight).map((v,i)=>(.82*v+.18*local[i])*rock.pigment);
}
function plantMossTufts(rock,geo,world,normals,placement,visibleHeight,mossAt,tufts){
  const {sides,rings}=geo,top=(rings.length-1)*sides;
  const random=randomStream((Math.floor(rock.x*14731)^Math.floor(rock.z*9371))>>>0);
  const count=Math.max(rock.scale[0],rock.scale[2])>1.5?2:1,used=[];
  for(let attempt=0;attempt<18&&used.length<count;attempt++){
    const j=1+Math.floor(random()*(sides-2)),a=.20+random()*.50,b=(1-a)*(.20+random()*.60);
    const weights=[a,b,1-a-b],corners=[0,j,j+1];
    let x=0,y=0,z=0,u=.5,v=.5,nx=0,ny=0,nz=0;
    for(let k=0;k<3;k++){
      const n=corners[k],p=(top+n)*3,w=weights[k],angle=n/sides*Math.PI*2;
      x+=world[p]*w;y+=world[p+1]*w;z+=world[p+2]*w;
      nx+=normals[p]*w;ny+=normals[p+1]*w;nz+=normals[p+2]*w;
      const [cu,cv]=capCoordinate(rock,angle);u+=(cu-.5)*w;v+=(cv-.5)*w;
    }
    const paint=mossAt(u,v,false);
    if(!paint||paint[1]<155||used.some(p=>Math.hypot(p.x-x,p.z-z)<.28))continue;
    const pigment=paint.slice();
    // A shoot should grow out of the cushion itself, not an isolated
    // lime dash or at an abrupt border of two differently colored patches.
    const offsets=[[0,0],[.025,0],[-.025,0],[0,.025],[0,-.025]];
    if(offsets.some(([du,dv])=>{
      const c=mossAt(u+du,v+dv);
      return !c||c.some((value,i)=>Math.abs(value-pigment[i])>16);
    }))continue;
    const height=.12+random()*.10,cell=cells[Math.floor(random()*cells.length)];
    const tint=stoneTint(rock,y,placement,visibleHeight);
    const surfaceColor=pigment.map((c,i)=>c*tint[i]/255),length=Math.hypot(nx,ny,nz)||1;
    tufts.push({x,z,rootY:y-.024,height,width:height*(cell[2]-cell[0])/(cell[3]-cell[1]),bend:.015,lean:(random()-.5)*.04,cell,surfaceColor,surfaceNormal:[nx/length,ny/length,nz/length]});
    used.push({x,z});
  }
}


export function createRockMaterial(scene,rocks){
  const material=setGloss(new BABYLON.StandardMaterial("shared rock surfaces",scene));
  material.diffuseTexture=mineralAtlas(scene,new Set(rocks.map(r=>slot(r.color,r.bands,r.moss))));return material;
}
export function createBoulderBatch(scene,rocks,place,contacts,tufts,material,detail=0,decorate=true,collectOnly=false){
  if(!rocks.length)return null;
  const positions=[],normals=[],uvs=[],colors=[],indices=[],cutawayRanges=[],point=new BABYLON.Vector3();
  for(const rock of rocks){
    const first=indices.length;
    const full=rockGeometry[rock.shape]||rockGeometry.round,geo=rockDetailGeometry(full,detail),{sides,rings}=geo;
    const placement=place(rock,full.positions);
    if(!detail&&placement.contact[4]>0)contacts.push(placement.contact);
    if(collectOnly&&(!rock.moss||!decorate))continue;
    const world=[],smooth=[];
    for(let i=0;i<geo.positions.length;i+=3){
      BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(geo.positions[i],geo.positions[i+1],geo.positions[i+2],placement.matrix,point);
      world.push(point.x,point.y,point.z);
    }
    BABYLON.VertexData.ComputeNormals(world,geo.indices,smooth);
    let topY=-Infinity;
    for(let i=1;i<world.length;i+=3)topY=Math.max(topY,world[i]);
    const visibleHeight=Math.max(.01,topY-placement.surface),index=slot(rock.color,rock.bands,rock.moss);
    const sideCount=(rings.length-1)*sides*6,topStart=(rings.length-1)*sides;
    if(rock.moss&&rock.mossTufts!==false&&!detail&&decorate)plantMossTufts(rock,geo,world,smooth,placement,visibleHeight,mossAtFor(Math.floor(index/4)),tufts);
    if(collectOnly)continue;
    // Keep the authored index buffer; only duplicate the UV island
    // boundaries, not every triangle corner. Normal/color/UV interpolation
    // and the original triangle order stay unchanged.
    const vertices=new Map();
    for(let k=0;k<geo.indices.length;k++){
      const j=geo.indices[k],p=j*3,ring=Math.floor(j/sides),sector=j%sides;
      const seam=k<sideCount&&Math.floor(k/6)%sides===sides-1&&sector===0;
      const capVertex=k>=sideCount&&j>=topStart;
      const key=j*3+(capVertex?2:seam?1:0);
      let vertex=vertices.get(key);
      if(vertex===undefined){
        vertex=positions.length/3;vertices.set(key,vertex);
        positions.push(world[p],world[p+1],world[p+2]);normals.push(smooth[p],smooth[p+1],smooth[p+2]);
        colors.push(...stoneTint(rock,world[p+1],placement,visibleHeight),1);
        if(capVertex){
          const angle=(geo.sectors?.[sector]??sector)/(geo.sourceSides??sides)*Math.PI*2;
          uvs.push(...atlasUV(index,cap,...capCoordinate(rock,angle)));
        }else{
          const v=clamp((rings[ring][0]-rings[0][0])/(rings.at(-1)[0]-rings[0][0]));
          const u=seam?1:(geo.sectors?.[sector]??sector)/(geo.sourceSides??sides);
          uvs.push(...atlasUV(index,side,rock.ruinId&&rock.pigment<1?1-u:u,v));
        }
      }
      indices.push(vertex);
    }
    cutawayRanges.push([first,indices.length]);
  }
  if(collectOnly)return null;
  const mesh=new BABYLON.Mesh("scattered boulders",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,colors,indices});data.applyToMesh(mesh);
  mesh.material=material;
  mesh.metadata={staticEnvironment:true,solidOccluder:true,stoneSurface:true,cutawayRanges};mesh.isPickable=false;mesh.freezeWorldMatrix();
  return mesh;
}
