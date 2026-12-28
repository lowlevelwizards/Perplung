import {generatedRGBA} from "./procedural-textures.js";
import { randomStream } from "./generation.js";

// Tiny, static, authored sky atlas. Red contains stars; green and blue
// contain rounded cloud silhouettes and their broad underside pigment.
// No particle systems, mesh updates or texture generation during play.
export const skyAtlasWidth=1024,skyAtlasHeight=512;
export function skyPixels(seed=0,width=skyAtlasWidth,height=skyAtlasHeight){
  const data=new Uint8Array(width*height*4),random=randomStream((seed^0x75bca4)>>>0);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  const wrap=x=>(x%width+width)%width;
  for(let i=0;i<185;i++){
    const cx=random()*width,cy=height*(.54+random()*.44),r=.68+random()*.65,value=.40+random()*.60;
    for(let y=Math.max(0,Math.floor(cy-r-1));y<=Math.min(height-1,Math.ceil(cy+r+1));y++)for(let x=Math.floor(cx-r-1);x<=Math.ceil(cx+r+1);x++){
      const cover=Math.max(0,Math.min(1,r-Math.hypot(x+.5-cx,y+.5-cy)+.5)),k=(y*width+wrap(x))*4;
      data[k]=Math.max(data[k],Math.round(cover*value*255));
    }
  }
  // Union overlapping low, rounded lobes into an intentionally broad
  // cloud silhouette. One gradient across the whole shape, never a seam
  // or separately shaded sphere where two lobes overlap.
  for(let i=0;i<12;i++){
    const cx=(i+random()*.58)*width/12,cy=height*(.55+random()*.17),r=28+random()*22,h=4.5+random()*4;
    const lobes=[[cx,cy,r,h*.68]];
    for(let j=0;j<4;j++)lobes.push([cx+(j-1.5)*r*.40,cy+h*(.26+random()*.36),r*(.32+random()*.12),h*(.71+random()*.32)]);
    for(let y=Math.max(0,Math.floor(cy-h-2));y<=Math.min(height-1,Math.ceil(cy+h*2+2));y++)for(let x=Math.floor(cx-r*1.2-2);x<=Math.ceil(cx+r*1.2+2);x++){
      let cover=0;
      for(const [lx,ly,rx,ry] of lobes){const d=Math.hypot((x+.5-lx)/rx,(y+.5-ly)/ry);cover=Math.max(cover,Math.max(0,Math.min(1,(1-d)*Math.min(rx,ry)+.5)));}
      cover=Math.min(cover,Math.max(0,Math.min(1,y+.5-(cy-h*.46))));
      const k=(y*width+wrap(x))*4;
      if(cover*255>data[k+1]){
        data[k+1]=Math.round(cover*255);
        data[k+2]=Math.round(255*cover*Math.max(.12,Math.min(1,(y-cy+h*.46)/(h*1.70))));
      }
    }
  }
  return data;
}

export function createSky(scene,seed){
  const B=BABYLON,mesh=B.MeshBuilder.CreateSphere("world sky",{diameter:440,segments:18},scene);
  mesh.infiniteDistance=true;mesh.alwaysSelectAsActiveMesh=true;mesh.isPickable=false;mesh.fogEnabled=false;
  const texture=generatedRGBA(skyPixels(seed),skyAtlasWidth,skyAtlasHeight,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);
  texture.name="shared sky motifs";texture.wrapU=B.Texture.WRAP_ADDRESSMODE;texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  const material=new B.ShaderMaterial("world sky pigment",scene,{vertexSource:`
    precision highp float;
    attribute vec3 position;uniform mat4 worldViewProjection;varying vec3 skyDirection;
    void main(){skyDirection=position;gl_Position=worldViewProjection*vec4(position,1.0);}
  `,fragmentSource:`
    precision highp float;
    varying vec3 skyDirection;
    uniform vec3 horizon,middle,zenith,sunDirection,moonDirection,cloudTop,cloudBottom,sunGlow;
    uniform float stars,sunOpacity,moonOpacity,twilight,cloudOffset;
    uniform sampler2D skyMotifs;
    void main(){
      vec3 d=normalize(skyDirection);
      float h=max(0.,d.y);
      // Broad pigment bands, continuously blended by the same color script.
      vec3 color=mix(mix(horizon,middle,smoothstep(0.,.26,h)),zenith,smoothstep(.26,1.,h));
      float sunDot=dot(d,sunDirection),moonDot=dot(d,moonDirection);
      // Broad, warm twilight only around the actual sunset/sunrise.
      float band=exp(-h*5.8)*pow(max(0.,sunDot),3.0)*twilight;
      color=mix(color,sunGlow,band*.50);
      vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
      float star=smoothstep(.14,.60,texture2D(skyMotifs,uv).r)*stars*smoothstep(.02,.17,d.y);
      color=mix(color,vec3(.88,.92,1.),star*.82);
      float sun=smoothstep(.99905,.99945,sunDot)*sunOpacity;
      float halo=smoothstep(.973,.9991,sunDot)*sunOpacity;
      color=mix(color,sunGlow,halo*.42);
      color=mix(color,mix(sunGlow,vec3(1.,.99,.90),.68),sun);
      float moon=smoothstep(.99928,.99965,moonDot)*moonOpacity;
      color=mix(color,vec3(.82,.89,1.),smoothstep(.987,.9995,moonDot)*moonOpacity*.13);
      color=mix(color,vec3(.92,.94,.88),moon);
      vec4 cloud=texture2D(skyMotifs,vec2(uv.x+cloudOffset,uv.y));
      vec3 pigment=mix(cloudBottom,cloudTop,clamp(cloud.b/max(.001,cloud.g),0.,1.));
      color=mix(color,pigment,smoothstep(.30,.70,cloud.g)*smoothstep(.025,.09,d.y)*.94);
      gl_FragColor=vec4(color,1.0);
    }
  `},{attributes:["position"],uniforms:["worldViewProjection","horizon","middle","zenith","sunDirection","moonDirection","cloudTop","cloudBottom","sunGlow","stars","sunOpacity","moonOpacity","twilight","cloudOffset"],samplers:["skyMotifs"]});
  material.backFaceCulling=false;material.disableDepthWrite=true;material.setTexture("skyMotifs",texture);mesh.material=material;mesh.setEnabled(false);
  const vectors=new Map();
  function vector(name,value){let v=vectors.get(name);if(!v){v=new B.Vector3();vectors.set(name,v);}v.set(...value);material.setVector3(name,v);}
  function drift(seconds){
    const sign=Math.cos(((seed^0x7f31b)>>>0)%360*Math.PI/180)>=0?1:-1;
    material.setFloat("cloudOffset",((seconds*.00075*sign)%1+1)%1);
  }
  return {mesh,setEnabled:on=>mesh.setEnabled(on),drift,update(frame,seconds){
    vector("horizon",frame.horizon);vector("middle",frame.middle);vector("zenith",frame.zenith);vector("sunGlow",frame.sunGlow);vector("sunDirection",frame.sun);vector("moonDirection",frame.moon);vector("cloudTop",frame.cloudTop);vector("cloudBottom",frame.cloudBottom);
    for(const key of ["stars","sunOpacity","moonOpacity","twilight"])material.setFloat(key,frame[key]);
    // Stable drift along the prevailing seeded breeze; no mutation of the sky geometry.
    drift(seconds);
  }};
}
