import {generatedRGBA} from "./procedural-textures.js";
import { randomStream } from "./generation.js";
import { smooth } from "../math.js";
import { ambientWindDefinitions,ambientWindPosition } from "./wind.js";

// One tiny seamless transmission tile, projected in light space. The
// same opening passes through every overlapping leaf tier, unlike UV
// holes on individual cards that would be blocked by the next leaf.
export const dappleTileSize=4.8;
export function dapplePixels(seed,size=128){
  const rnd=randomStream((seed^0x5ab73f)>>>0),holes=[];
  for(let i=0;i<32;i++){
    const r=.035+rnd()*.032,a=rnd()*Math.PI*2;
    holes.push([rnd(),rnd(),r,r*(.62+rnd()*.48),Math.cos(a),Math.sin(a),rnd()*6.28]);
  }
  const pixels=new Uint8Array(size*size*4);
  for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
  // Paint only the pixels inside each bounded opening; wrap across the
  // edges rather than doing a full noise search per texel.
  for(const [cx,cy,rx,ry,c,s,phase] of holes){
    const range=rx*1.36;
    for(let y=Math.floor((cy-range)*size);y<=Math.ceil((cy+range)*size);y++)
      for(let x=Math.floor((cx-range)*size);x<=Math.ceil((cx+range)*size);x++){
        const dx=(x+.5)/size-cx,dz=(y+.5)/size-cy;
        const u=(dx*c+dz*s)/rx,v=(-dx*s+dz*c)/ry,r=Math.hypot(u,v);
        if(r>1.23)continue;
        const angle=Math.atan2(v,u),edge=1+.15*Math.sin(angle*3+phase)+.08*Math.cos(angle*5-phase);
        const i=(((y+size)%size)*size+(x+size)%size)*4;
        const value=Math.round(smooth((edge-r)/.27)*255);
        if(value>pixels[i])pixels[i]=pixels[i+1]=pixels[i+2]=value;
      }
  }
  return pixels;
}

// Extend Babylon's existing depth shader instead of introducing a second
// shadow map or cutout meshes. The regular visible material is unchanged.
export function createWoodlandShadow(mapSize,key,scene,seed,frame,wind){
  const B=BABYLON,shaders=B.Effect.ShadersStore,name="woodlandShadowMap";
  shaders[name+"VertexShader"]=shaders.shadowMapVertexShader
    .replace("#define CUSTOM_VERTEX_DEFINITIONS",`#ifdef WOODLAND_WIND
      ${ambientWindDefinitions}
      #endif
      #ifdef WOODLAND_DAPPLE
      uniform vec3 dappleRight;
      uniform vec3 dappleUp;
      varying vec2 vDapple;
      #endif`)
    .replace("#include<instancesVertex>",`#ifdef WOODLAND_WIND
      ${ambientWindPosition}
      #endif
      #include<instancesVertex>`)
    .replace("gl_Position=viewProjection*worldPos;",`#ifdef WOODLAND_DAPPLE
      vDapple=vec2(dot(worldPos.xyz,dappleRight),dot(worldPos.xyz,dappleUp));
      #endif
      gl_Position=viewProjection*worldPos;`);
  shaders[name+"PixelShader"]=shaders.shadowMapPixelShader
    .replace("#define CUSTOM_FRAGMENT_DEFINITIONS",`#ifdef WOODLAND_DAPPLE
      uniform sampler2D woodlandDappleSampler;
      uniform float woodlandDapple;
      uniform vec2 woodlandDrift;
      varying vec2 vDapple;
      #endif`)
    .replace("#include<shadowMapFragment>",`#ifdef WOODLAND_DAPPLE
      if(woodlandDapple>0.0 && texture2D(woodlandDappleSampler,vDapple+woodlandDrift).r>1.0-woodlandDapple) discard;
      #endif
      #include<shadowMapFragment>`);
  const foliage=m=>m?.material?.name==="leaf cards",moving=m=>!!wind&&m?.isVerticesDataPresent("ambientWindData");
  const variants=Array.from({length:4},(_,i)=>i?{
    shaderName:name,defines:[...(i&1?["#define WOODLAND_WIND"]:[]),...(i&2?["#define WOODLAND_DAPPLE"]:[])],
    attributes:i&1?["ambientWindData"]:[],uniforms:[...(i&1?["ambientWindFrame"]:[]),...(i&2?["dappleRight","dappleUp","woodlandDapple","woodlandDrift"]:[])],
    samplers:i&2?["woodlandDappleSampler"]:[]
  }:null);
  // Use the built-in depth shader unchanged for all non-vegetation
  // casters; trunk variants only need the matching wind displacement.
  class WoodlandShadow extends B.ShadowGenerator{
    isReady(subMesh,instances,transparent){
      const m=subMesh.getRenderingMesh();
      this.customShaderOptions=variants[(moving(m)?1:0)|(foliage(m)?2:0)];
      return super.isReady(subMesh,instances,transparent);
    }
  }
  const shadow=new WoodlandShadow(mapSize,key);
  const texture=generatedRGBA(dapplePixels(seed),128,128,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);
  texture.name="canopy light openings";texture.wrapU=texture.wrapV=B.Texture.WRAP_ADDRESSMODE;
  let mesh,hour=-1,time=-1,driftX=0,driftY=0;
  const right=new B.Vector3(),up=new B.Vector3(),sun=new B.Vector3();
  shadow.onBeforeShadowMapRenderMeshObservable.add(m=>{mesh=m;});
  shadow.onBeforeShadowMapRenderObservable.add(effect=>{
    if(moving(mesh)){const f=wind.frame;effect.setFloat4("ambientWindFrame",f.x,f.z,f.time,f.strength);}
    const d=frame.daylight;
    // Broad slanted rock faces use smoothed normals for shading. The
    // low-resolution PCF atlas can otherwise compare those faces with
    // their own texels, leaving repeating triangles across the stone.
    // Offset only these casters, preserving their received canopy shadows.
    if(mesh?.metadata?.stoneSurface)effect.setFloat3("biasAndScaleSM",mapSize<=512?.0048:.0035,.065,shadow.depthScale);
    if(foliage(mesh)){
      effect.setFloat("woodlandDapple",d>.01?d*.72:0);
      // Per-foliage bias accommodates the curved shading normals, with
      // no change to the contact shadows on trunks and solid props.
      effect.setFloat3("biasAndScaleSM",.0052,.026,shadow.depthScale);
      // Bind the complete shader interface even at night. An inactive
      // branch does not make its sampler optional in WebGL; relying on
      // a previous draw's texture unit can leave an incomplete binding.
      if(hour!==frame.hour){
        hour=frame.hour;sun.set(...frame.direction);
        right.set(sun.z,0,-sun.x).normalize();
        B.Vector3.CrossToRef(sun,right,up);
        right.scaleInPlace(1/dappleTileSize);up.scaleInPlace(1/dappleTileSize);
      }
      effect.setVector3("dappleRight",right);effect.setVector3("dappleUp",up);
      const f=wind?.frame;
      if(f&&time!==f.time){time=f.time;driftX=Math.sin(time*.42)*f.x*.021;driftY=Math.sin(time*.37+.6)*f.z*.021;}
      effect.setFloat2("woodlandDrift",driftX,driftY);
      effect.setTexture("woodlandDappleSampler",texture);
    }
  });
  return {shadow,dispose:()=>texture.dispose()};
}
