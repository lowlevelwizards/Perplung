import {definitionForLayout} from "../game/world-definition.js";
import { vegetationForLayout } from "./vegetation-query.js";

// One inexpensive illustrated surface shader. The real riverbed shows
// through the transparent jade shallows; no reflection RTT, depth prepass,
// water physics or per-vertex animation on the CPU.
const vertex=`
precision highp float;
attribute vec3 position;attribute vec2 uv;attribute vec4 color;
uniform mat4 worldViewProjection;
varying vec3 vWorld;varying vec2 vData;varying vec4 vColor;
void main(){vWorld=position;vData=uv;vColor=color;gl_Position=worldViewProjection*vec4(position,1.0);}
`;
const fragment=`
precision highp float;
varying vec3 vWorld;varying vec2 vData;varying vec4 vColor;
uniform float time;uniform vec3 eye;uniform vec3 daylight;uniform vec3 fog;
uniform vec2 fogRange;uniform vec3 sky;uniform vec4 wakes[4];uniform vec2 wakeDirections[4];uniform vec4 entries[3];
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
// A wake is a short-lived world-space wave, not a ring glued to an actor.
// Uneven arcs stretch down-current, spread, thin and lose pigment.
// Each contact makes one long crescent with narrow, disappearing tips,
// not a stack of short dashes. Its orientation is part of the event.
float wake(vec4 event,vec2 flow,vec2 direction){
  float age=time-event.z;
  if(event.w<=0.||age<0.||age>1.80)return 0.;
  vec2 delta=vWorld.xz-event.xy-flow*age*.035;
  if(dot(delta,delta)>1.9)return 0.;
  vec2 axis=vec2(dot(delta,direction),dot(delta,vec2(-direction.y,direction.x)));
  float r=length(axis*vec2(.91,1.07));
  float along=axis.x*.91/max(.035,r);
  float taper=smoothstep(-.36,.78,along);
  float warp=.012*sin(axis.y/max(.035,r)*4.+event.x*.91+event.y*.64);
  float radius=.09+.46*age;
  float width=mix(.028,.015,age/1.80)*taper;
  float ring=1.-smoothstep(width,width+.012,abs(r+warp-radius));
  return ring*taper*smoothstep(0.,.19,age)*(1.-smoothstep(.55,1.80,age))*event.w;
}
// Cascading circular crests diverge from a landing's fixed water contact,
 // separate from the tapered locomotion wakes.
float entryRipple(vec4 event,vec2 flow){
  float age=time-event.z;
  if(event.w==0.||age<0.||age>2.2)return 0.;
  // Physical aiming confirmation: one crisp short pulse, no splash particles.
  if(event.w<0.){
    float d=length(vWorld.xz-event.xy),rad=.11+age*1.55;
    return (1.-smoothstep(.028,.048,abs(d-rad)))*(1.-smoothstep(.25,.55,age))*smoothstep(0.,.025,age);
  }
  float r=length(vWorld.xz-event.xy-flow*age*.018);
  if(r>2.4)return 0.;
  float crest=0.;
  for(int j=0;j<3;j++){
    float t=age-float(j)*.20;
    if(t<0.)continue;
    float radius=.13+(.59+.16*event.w)*t;
    float width=mix(.035,.014,clamp(t/1.8,0.,1.));
    float ring=1.-smoothstep(width,width+.012,abs(r-radius));
    crest=max(crest,ring*smoothstep(0.,.10,t)*(1.-smoothstep(.65,1.75,t))*(1.-float(j)*.19));
  }
  return crest*event.w;
}
void main(){
  float depth=max(0.,vData.x),speed=vData.y;
  vec2 flow=normalize(vColor.rg*2.-1.+vec2(.0001,.0001));
  // Keep the texture domain global: rotating absolute world coordinates
  // by a changing local flow would stretch the graphic streaks at bends.
  vec2 p=vWorld.xz-vec2(.035*time,.24*time);
  float pigmentNoise=noise(p*vec2(.9,.62));
  float deep=smoothstep(.04,.51,depth),shade=vColor.a;
  // Transparent mint over gold sand, then saturated jade and cool blue.
  vec3 shallow=vec3(.20,.93,.67),mid=vec3(.035,.81,.70),pool=vec3(.04,.47,.65);
  vec3 tint=mix(mix(shallow,mid,smoothstep(.02,.24,depth)),pool,deep*.83);
  tint=mix(tint,tint*vec3(.58,.78,1.02),shade*.69);
  tint=mix(tint*vec3(.87,.96,1.02),tint*vec3(1.15,1.10,.97),smoothstep(.25,.80,pigmentNoise));
  // Long, broad dappled bands of light rather than a fine noisy normal map.
  float gleam=noise(p*vec2(2.05,.88)+vec2(.18*sin(time*.55),0.));
  float streak=smoothstep(.79,.88,gleam)*smoothstep(.18,.27,pigmentNoise);
  float fr=pow(1.-abs(normalize(eye-vWorld).y),3.);
  tint=mix(tint,sky,.045+.20*fr);
  float bank=(1.-smoothstep(.012,.046,abs(depth-.038)))*smoothstep(.23,.46,noise(p*vec2(2.2,3.)));
  // Thin graphic strokes with subtly curved ends, varied size, spacing
  // and opacity. In a quiet pool the bank waves take visual precedence.
  vec2 q=p*vec2(1.8,1.4),cell=floor(q),f=fract(q)-.5;
  float seed=hash(cell),shapeSeed=hash(cell+vec2(17.,43.));
  f-=vec2((shapeSeed-.5)*.29,(seed-.5)*.25);
  f.y+=f.x*f.x*(.55+shapeSeed*.8)+f.x*(shapeSeed-.5)*.60;
  float stroke=length(f*vec2(1.15+shapeSeed*1.05,6.5+shapeSeed*4.5));
  float foamMask=step(.83-.11*speed,seed)*smoothstep(.035,.12,depth);
  float foam=(1.-smoothstep(.27,.39,stroke))*foamMask;
  foam*=mix(.27,.73,smoothstep(.12,.63,speed))*(.65+.35*shapeSeed);
  // Keep the translucent wash, with a crisp, almost-white core on only
  // a subset of the strokes. Their natural colour still follows daylight.
  float foamCore=(1.-smoothstep(.18,.29,stroke))*foamMask*step(.51,shapeSeed);

  // Contours follow local depth rather than a tiled circle. Let wavelets
  // fan inward from the shoreline, breaking into softly tapered arcs.
  float shoreNoise=noise(vWorld.xz*vec2(1.4,1.5));
  float bankPhase=fract(depth*15.-time*.30+shoreNoise*.32);
  float fan=(1.-smoothstep(.045,.15,abs(bankPhase-.5)))*
    smoothstep(.015,.045,depth)*(1.-smoothstep(.10,.22,depth))*
    smoothstep(.34,.64,shoreNoise)*mix(.62,.19,smoothstep(.15,.65,speed));
  float ripple=0.;
  for(int i=0;i<4;i++)ripple=max(ripple,wake(wakes[i],flow,wakeDirections[i]));
  for(int i=0;i<3;i++)ripple=max(ripple,entryRipple(entries[i],flow));
  float white=max(max(streak*.29,foam),max(bank*.48,max(fan,ripple*.86)));
  float crest=(1.-smoothstep(.022,.070,abs(bankPhase-.5)))*
    smoothstep(.60,.81,shoreNoise)*smoothstep(.025,.05,depth)*(1.-smoothstep(.10,.18,depth));
  float bright=max(foamCore,max(crest,smoothstep(.48,.77,ripple)))*.94;
  if(vColor.b>.5){
    white=.52+.12*sin(time*1.8+vWorld.x*3.);
    bright=.87*smoothstep(-.23,.72,sin(time*.75+vWorld.x*2.1+vWorld.z*1.2));
  }
  float alpha=mix(.46,.87,smoothstep(0.,.55,depth))+.075*fr;
  vec3 lit=mix(mix(tint,vec3(.91,1.,.96),white),vec3(1.),bright)*daylight;
  float distanceFog=smoothstep(fogRange.x,fogRange.y,length(eye-vWorld));
  float softAlpha=vColor.b>.5?.76:clamp(alpha+white*.16,0.,.96);
  gl_FragColor=vec4(mix(lit,fog,distanceFog),mix(softAlpha,.99,bright));
}`;

export function createWaterRenderer(scene,lighting,layout){
  const {terrainTileDescriptors,waterTileData,waterAt}=definitionForLayout(layout).terrain;
  const B=BABYLON;
  const material=new B.ShaderMaterial("woodland water",scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:["position","uv","color"],uniforms:["worldViewProjection","time","eye","daylight","fog","fogRange","sky","wakes","wakeDirections","entries"],needAlphaBlending:true
  });
  material.backFaceCulling=false;material.alphaMode=B.Engine.ALPHA_COMBINE;material.disableDepthWrite=true;
  const vegetation=vegetationForLayout(layout),meshes=[],eye=B.Vector3.Zero(),tint=B.Vector3.One(),sky=B.Vector3.Zero(),fog=B.Vector3.Zero(),fogRange=new B.Vector2(30,94),wakeData=new Float32Array(16),wakeDirections=new Float32Array(8),entryData=new Float32Array(12);
  for(const tile of terrainTileDescriptors()){
    const data=waterTileData(tile);if(!data)continue;
    // An inexpensive baked canopy tint gives pools pockets of shade and
    // bright sunlit areas without introducing shadow-map rendering.
    for(let i=0;i<data.positions.length;i+=3){
      const x=data.positions[i],z=data.positions[i+2];
      let shadow=0;for(const c of vegetation.nearbyCrowns({x,z},1)){
        const dx=(x-c.x)/Math.max(.3,c.width*.49),dz=(z-c.z)/Math.max(.3,c.depth*.49);
        shadow=Math.max(shadow,Math.max(0,1-dx*dx-dz*dz));
      }
      data.colors[i/3*4+3]=shadow;
    }
    // Offset broken foam arcs at the true waterline around protruding rocks.
    // Same tile, same material, no extra emitter or draw call.
    const {minX,minZ,maxX,maxZ}=tile.bounds;
    for(const h of layout.rockHulls){
      if(h.x<minX||h.x>=maxX||h.z<minZ||h.z>=maxZ)continue;
      const w=waterAt(h.x,h.z);if(!w||h.maxY<w.y+.035)continue;
      for(let arc=0;arc<2;arc++){
        let previous=null;
        for(let j=0;j<=13;j++){
          const a=arc*Math.PI+j/13*Math.PI*.72+.23,dx=Math.cos(a),dz=Math.sin(a);
          let r=Infinity;for(const e of h.edges){const d=e.nx*dx+e.nz*dz;if(d>1e-6)r=Math.min(r,(e.offset-e.nx*h.x-e.nz*h.z)/d);}
          if(!Number.isFinite(r)){previous=null;continue;}
          const verts=[];
          for(const off of [.055,.10]){
            const x=h.x+dx*(r+off),z=h.z+dz*(r+off),wet=waterAt(x,z);
            if(!wet){verts.length=0;break;}
            verts.push([x,wet.y+.014,z,wet.depth,wet.speed,wet.dx,wet.dz]);
          }
          if(verts.length!==2){previous=null;continue;}
          const index=data.positions.length/3;
          for(const v of verts){data.positions.push(...v.slice(0,3));data.uvs.push(v[3],v[4]);data.colors.push(.5+.5*v[5],.5+.5*v[6],1,0);}
          if(previous!==null)data.indices.push(previous,previous+1,index+1,previous,index+1,index);
          previous=index;
        }
      }
    }
    const mesh=new B.Mesh("creek "+tile.key,scene),v=new B.VertexData();Object.assign(v,data);v.applyToMesh(mesh);
    mesh.material=material;mesh.isPickable=false;mesh.freezeWorldMatrix();mesh.setEnabled(false);meshes.push(mesh);
  }
  let elapsed=0,last=null,travel=0,nextWake=0,nextEntry=0,lastEmission=-10;
  function entry(x,z,strength,confirmation=false){const i=(nextEntry++%3)*4;entryData[i]=x;entryData[i+1]=z;entryData[i+2]=elapsed;entryData[i+3]=confirmation?-1:Math.min(1,.60+strength*.12);}
  function update(dt,actor,active){
    if(!active)return;
    elapsed+=dt;
    const frame=lighting.frame;
    eye.copyFrom(scene.activeCamera.globalPosition);
    const light=.22+.78*frame.effectBrightness;
    // Preserve the cheerful morning water while carrying more of the
    // actual purple/peach/blue ambient as the shared day palette changes.
    const r=228/255,g=240/255;
    tint.set(light*(.87+.13*r)*(.56+.44*frame.fill[0]/r),light*(.85+.15*g)*(.56+.44*frame.fill[1]/g),light*(.56+.44*frame.fill[2]));
    sky.set(...frame.horizon);fog.set(...frame.horizon);fogRange.set(frame.fogStart,frame.fogEnd);
    const w=actor&&waterAt(actor.x,actor.z),wet=!!(w&&actor.y<w.y+.045);
    if(wet&&last){
      const distance=Math.hypot(actor.x-last.x,actor.z-last.z);
      if(distance<1.2)travel+=distance;else travel=0;
      // Leave space between waves instead of regenerating a busy halo at
      // each little render step. The arcs expand behind the actual stroke.
      if(travel>.30&&elapsed-lastEmission>.45&&distance>.001){
        const slot=nextWake++%4,i=slot*4,side=nextWake%2?1:-1;
        const dx=(actor.x-last.x)/distance,dz=(actor.z-last.z)/distance;
        wakeData[i]=actor.x-dx*.06+dz*.055*side;
        wakeData[i+1]=actor.z-dz*.06-dx*.055*side;
        wakeData[i+2]=elapsed;wakeData[i+3]=Math.min(.86,.50+distance/Math.max(.01,dt)*.20);
        const angle=side*.24,c=Math.cos(angle),s=Math.sin(angle);
        wakeDirections[slot*2]=-dx*c+dz*s;wakeDirections[slot*2+1]=-dz*c-dx*s;
        lastEmission=elapsed;travel=0;
      }
    }else travel=0;
    if(actor){last??={x:0,z:0};last.x=actor.x;last.z=actor.z;}else last=null;
    material.setFloat("time",elapsed);material.setVector3("eye",eye);material.setVector3("daylight",tint);material.setVector3("sky",sky);material.setVector3("fog",fog);material.setVector2("fogRange",fogRange);material.setArray4("wakes",wakeData);material.setArray2("wakeDirections",wakeDirections);material.setArray4("entries",entryData);

  }
  return {meshes,entry,setEnabled(on){for(const m of meshes)m.setEnabled(on);},update};
}
