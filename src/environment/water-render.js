import { terrainTileDescriptors,waterTileData,waterAt } from "./terrain.js";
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
uniform vec2 fogRange;uniform vec3 sky;uniform vec4 swimmer;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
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
  // Rounded foamy clusters advect with the current, with a little more
  // activity where the stream actually descends quickly.
  vec2 q=p*vec2(2.35,1.65);vec2 cell=floor(q),f=fract(q)-.5;
  float seed=hash(cell),lobes=min(length(f*vec2(1.5,1.0)),length((f-vec2(.15,.18))*vec2(1.25,1.5)));
  float foam=(1.-smoothstep(.19,.24,lobes))*step(.85-.12*speed,seed)*smoothstep(.03,.08,depth);
  float ripple=0.;
  if(swimmer.w>0.){
    float r=length(vWorld.xz-swimmer.xy),phase=fract(r*3.-time*1.8);
    ripple=(1.-smoothstep(.035,.085,abs(phase-.48)))*smoothstep(.07,.20,r)*(1.-smoothstep(.36,1.25,r))*swimmer.w;
  }
  float white=max(max(streak*.38,foam*.83),max(bank*.75,ripple*.80));
  if(vColor.b>.5)white=.86;
  float alpha=mix(.46,.87,smoothstep(0.,.55,depth))+.075*fr;
  vec3 lit=mix(tint,vec3(.91,1.,.96),white)*daylight;
  float distanceFog=smoothstep(fogRange.x,fogRange.y,length(eye-vWorld));
  gl_FragColor=vec4(mix(lit,fog,distanceFog),vColor.b>.5?.76:clamp(alpha+white*.16,0.,.96));
}`;

export function createWaterRenderer(scene,lighting,layout){
  const B=BABYLON;
  const material=new B.ShaderMaterial("woodland water",scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:["position","uv","color"],uniforms:["worldViewProjection","time","eye","daylight","fog","fogRange","sky","swimmer"],needAlphaBlending:true
  });
  material.backFaceCulling=false;material.alphaMode=B.Engine.ALPHA_COMBINE;material.disableDepthWrite=true;
  const vegetation=vegetationForLayout(layout),meshes=[],eye=B.Vector3.Zero(),tint=B.Vector3.One(),sky=B.Vector3.Zero(),fog=B.Vector3.Zero(),fogRange=new B.Vector2(30,94),swimmer=new B.Vector4(0,0,0,0);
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
  let elapsed=0,last=null,moving=0;
  function update(dt,actor,active){
    if(!active)return;
    elapsed+=dt;
    const frame=lighting.frame;
    eye.copyFrom(scene.activeCamera.globalPosition);
    const light=.22+.78*frame.effectBrightness;
    tint.set(light*(.87+.13*frame.fill[0]),light*(.85+.15*frame.fill[1]),light*(.88+.12*frame.fill[2]));
    sky.set(...frame.horizon);fog.set(...frame.horizon);fogRange.set(frame.fogStart,frame.fogEnd);
    const w=actor&&waterAt(actor.x,actor.z),walk=w&&actor.y<w.y+.1&&last?Math.hypot(actor.x-last.x,actor.z-last.z)>.004:false;
    moving+=(+(!!walk)-moving)*Math.min(1,dt*9);
    if(actor){swimmer.set(actor.x,actor.z,0,w?moving:0);last??={x:0,z:0};last.x=actor.x;last.z=actor.z;}else swimmer.w=0;
    material.setFloat("time",elapsed);material.setVector3("eye",eye);material.setVector3("daylight",tint);material.setVector3("sky",sky);material.setVector3("fog",fog);material.setVector2("fogRange",fogRange);material.setVector4("swimmer",swimmer);
  }
  return {meshes,setEnabled(on){for(const m of meshes)m.setEnabled(on);},update};
}
