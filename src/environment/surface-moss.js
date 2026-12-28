import {generatedRGBA} from "./procedural-textures.js";
import { mossPattern, surfaceHeightTint, surfaceTintStops } from "./surface-pigment.js";
import { randomStream } from "./generation.js";
import { createCrownSampler } from "./ecology.js";
import { woodForms } from "./wood-geometry.js";
import { terrainNormal } from "./terrain.js";
import { clamp, lerp, smooth } from "../math.js";

// Shared projected pigment: four repeatable swatches, independent of bark
// UVs and material. A future brush can supply its own field in this space.
const tile=128,gutter=2,swatches=4;
const patterns=Array.from({length:swatches},(_,i)=>{
  const field=mossPattern(312+47*i),angle=i*2.4+.7;
  // Off-center cushions preserve some exposed bark and readable growth
  // rings rather than painting an entire flat stump cap solid green.
  const cushion=(u,v,flecks)=>field(.5+(u-.5)/.78+.20*Math.cos(angle),
    .5+(v-.5)/.78+.20*Math.sin(angle),flecks);
  // Small satellite growths just outside the large connected cushions.
  // Baked once into the same atlas, not additional decals or geometry.
  const random=randomStream(1957+i*211),spots=[];
  for(let attempt=0;attempt<300&&spots.length<19;attempt++){
    const u=.06+random()*.88,v=.06+random()*.88;
    if(cushion(u,v,false)||spots.some(p=>Math.hypot(u-p.u,v-p.v)<.035))continue;
    const a=random()*Math.PI*2,d=.024+random()*.036;
    const neighbor=cushion(u+Math.cos(a)*d,v+Math.sin(a)*d,false);
    if(neighbor)spots.push({u,v,r:.008+random()*.012,color:neighbor.slice()});
  }
  return (u,v,flecks)=>cushion(u,v,flecks)??spots.find(p=>Math.hypot(u-p.u,v-p.v)<p.r)?.color??null;
});
const unit=n=>clamp(n,0,1);

export function mossProjection(spec,geo,surface,verticalScale){
  const random=randomStream(spec.seed^0xc5710b),enabled=random()<.65,index=Math.floor(random()*swatches);
  const c=Math.cos(spec.yaw),s=Math.sin(spec.yaw);
  const local=p=>[(p.x-spec.x)*c-(p.z-spec.z)*s,(p.x-spec.x)*s+(p.z-spec.z)*c];
  const points=geo.points.map(local),xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
  const stump=woodForms[spec.form]?.kind==="stump",crownY=geo.groundLift+spec.height;
  const normal=stump?null:terrainNormal(spec.x,spec.z),diameter=Math.max(.01,spec.diameter);
  const groundLift=geo.groundLift,halfLength=Math.max(.01,(maxZ-minZ)*.5),midZ=(minZ+maxZ)*.5;
  function project(p,inside=false){
    const [x,z]=local(p);
    let u=.05+.90*(x-minX)/Math.max(.01,maxX-minX),v=.05+.90*(z-minZ)/Math.max(.01,maxZ-minZ);
    if(stump){
      // A top-down UV alone repeats the same texel down a vertical wall.
      // Unfold the side outward from the cut rim by physical descent,
      // so the SAME rounded cushion pattern wraps down the bark rather
      // than stretching into long rectangular bands. Continuous at the
      // rim, and independent of the bark UVs, roots, and LOD tessellation.
      const radial=Math.hypot(x,z),drop=Math.max(0,crownY-p.y)/Math.max(.01,spec.diameter);
      const spread=.72*Math.min(.8,drop);
      if(radial>.001){u+=spread*x/radial;v+=spread*z/radial;}
    }else{
      // A fallen trunk has two near-vertical end-grain faces as well
      // as a rounded barrel. Develop the side field laterally and turn
      // it along the length at either end, using the terrain-aligned
      // vertical axis so hills don't distort the pigment.
      const y=(p.x-spec.x)*normal[0]+(p.y-groundLift)*normal[1]+(p.z-spec.z)*normal[2];
      const spread=.72*unit(.46-y/diameter);
      const axial=(z-midZ)/halfLength,end=smooth((Math.abs(axial)-.56)/.44);
      u+=spread*clamp(x/(diameter*.45),-1,1)*(1-end);
      v+=spread*Math.sign(axial)*end;
    }
    const h=unit((p.y-surface)/verticalScale),mask=enabled&&!inside?smooth((h-.36)/.26):0;
    return {u,v,h,mask};
  }
  function sample(p,flecks=true){
    const {u,v,h,mask}=project(p);
    const color=mask>.98&&u>0&&u<1&&v>0&&v<1?patterns[index](u,v,flecks):null;
    if(!color)return null;
    const tint=surfaceHeightTint(h);
    return color.map((c,i)=>Math.min(255,c*tint[i]));
  }
  return {enabled,project,sample,attribute(p,inside){
    const {u,v}=project(p,inside);
    // Keep the unfolded coordinates unbounded through interpolation.
    // Clamping at vertices would stretch the final row of texels over
    // large triangles; select the atlas tile and clip only per fragment.
    return [u,v,(p.y-surface)/verticalScale,enabled&&!inside?index+1:0];
  }};
}

// Root on the actual exposed triangle. Use the same pigment as the
// sampled crown, not a new plant material; bare wood can grow grass too.
export function plantSurfaceTufts(spec,geo,projection,mushrooms,cells,tufts,surface){
  const random=randomStream(spec.seed^0x372fc4e),points=geo.points,crown=createCrownSampler(geo);
  const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),
    minZ=Math.min(...points.map(p=>p.z)),maxZ=Math.max(...points.map(p=>p.z));
  const count=projection.enabled?(spec.length>1.6?3:2):random()<.66?1:0,placed=[];
  for(let attempt=0;attempt<90&&placed.length<count;attempt++){
    const x=lerp(minX,maxX,random()),z=lerp(minZ,maxZ,random()),p=crown(x,z);
    if(!p||p.y<surface+.14||p.slope<.79||placed.some(q=>Math.hypot(x-q.x,z-q.z)<.22)||
      mushrooms.some(q=>Math.hypot(x-q.x,z-q.z)<.19))continue;
    const paint=projection.sample(p,false);
    if(projection.enabled){
      if(!paint||paint[1]<125)continue;
      // Root inside a cushion, not in an isolated fleck or on a bare edge.
      if([[.035,0],[-.035,0],[0,.035],[0,-.035]].some(([dx,dz])=>{
        const neighbor=crown(x+dx,z+dz),color=neighbor&&projection.sample(neighbor,false);
        return !color||color.some((c,i)=>Math.abs(c-paint[i])>22);
      }))continue;
    }
    const height=projection.enabled?.12+random()*.10:.14+random()*.12,cell=cells[Math.floor(random()*cells.length)];
    tufts.push({x,z,rootY:p.y-.024,height,width:height*(cell[2]-cell[0])/(cell[3]-cell[1]),
      bend:.014,lean:(random()-.5)*.04,cell,habitat:"woodTop",color:[1,1,1,1],
      ...(paint?{surfaceColor:paint.map(c=>c/255),surfaceNormal:p.normal}:{})});
    placed.push(p);
  }
  return placed;
}

function pigmentAtlas(scene){
  const B=BABYLON,width=tile*swatches,data=new Uint8Array(width*tile*4);
  for(let i=0;i<swatches;i++)for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
    const u=unit((x-gutter)/(tile-2*gutter-1)),v=unit((y-gutter)/(tile-2*gutter-1));
    const pigment=patterns[i](u,v),offset=(y*width+i*tile+x)*4;
    data[offset]=pigment?.[0]??120;data[offset+1]=pigment?.[1]??176;
    data[offset+2]=pigment?.[2]??83;data[offset+3]=pigment?255:0;
  }
  const texture=generatedRGBA(data,width,tile,scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);
  texture.wrapU=texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;return texture;
}

// One static atlas and vertex attribute for the whole deadwood batch.
// StandardMaterial still owns all lighting and depth; this changes only
// the diffuse pigment, without an overlay mesh or a second draw.
const mossMaterials=new WeakSet();
export function applySurfaceMoss(mesh,material,attributes){
  const B=BABYLON;
  mesh.setVerticesData("surfaceMoss",new Float32Array(attributes),false,4);
  if(mossMaterials.has(material))return;mossMaterials.add(material);
  const texture=pigmentAtlas(mesh.getScene());
  class SurfaceMoss extends B.MaterialPluginBase{
    constructor(){super(material,"surface moss pigment",210,{},true,true);}
    getClassName(){return "SurfaceMoss";}
    getAttributes(names){names.push("surfaceMoss");}
    getSamplers(names){names.push("surfaceMossSampler");}
    getActiveTextures(textures){textures.push(texture);}
    hasTexture(t){return t===texture;}
    isReadyForSubMesh(){return texture.isReady();}
    bindForSubMesh(ubo){ubo.setTexture("surfaceMossSampler",texture);}
    getCustomCode(stage){
      if(stage==="vertex")return {
        CUSTOM_VERTEX_DEFINITIONS:"attribute vec4 surfaceMoss; varying vec4 vSurfaceMoss;",
        CUSTOM_VERTEX_MAIN_END:"vSurfaceMoss = surfaceMoss;"
      };
      if(stage==="fragment")return {
        CUSTOM_FRAGMENT_DEFINITIONS:"varying vec4 vSurfaceMoss; uniform sampler2D surfaceMossSampler;",
        CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`
          if(vSurfaceMoss.w>=.5){
          vec2 mossUV=vSurfaceMoss.xy;
          vec2 mossAtlasUV=(vec2((${tile}.0*max(0.,vSurfaceMoss.w-1.)),0.)+vec2(${gutter+.5})+
            clamp(mossUV,0.,1.)*${tile-2*gutter-1}.0)/vec2(${tile*swatches}.0,${tile}.0);
          vec4 mossPigment=texture2D(surfaceMossSampler,mossAtlasUV);
          float edge=min(min(mossUV.x,mossUV.y),min(1.-mossUV.x,1.-mossUV.y));
          float mossHeight=clamp(vSurfaceMoss.z,0.0,1.0);
          vec3 mossTint=mix(vec3(${surfaceTintStops[0].join(",")}),vec3(${surfaceTintStops[1].join(",")}),mossHeight);
          float mossMask=smoothstep(.36,.62,mossHeight)*step(.5,vSurfaceMoss.w)*smoothstep(0.,.018,edge);
          baseColor.rgb=mix(baseColor.rgb,min(vec3(1.),mossPigment.rgb*mossTint),mossPigment.a*mossMask);
          }
        `
      };
      return null;
    }
    dispose(forceDisposeTextures){if(forceDisposeTextures)texture.dispose();}
  }
  new SurfaceMoss();
}
