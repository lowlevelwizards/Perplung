import {quietMeadowCenters,bushRadius} from "../environment/ecology.js";
import {vegetationForLayout} from "../environment/vegetation-query.js";
import {around,someNearbyHull} from "../game/spatial.js";
import {hullContains} from "../game/collision.js";
import {randomStream} from "../environment/generation.js";
import {generatedRGBA} from "../environment/procedural-textures.js";
import {terrainHeight,waterAt,waterProfile,playableExtent,surfaceAt,dirtMaskForLayout,clearOfSteepTerrain} from "../environment/terrain.js";
import {spawn} from "../game/layout.js";
import {clamp,smooth} from "../math.js";
import {countBufferUpload} from "../performance-metrics.js";

// Purely atmospheric: seed-defined, loose pockets in damp grass and woods.
// No authoritative insect, path graph, pickup, save, or network identity.
export const fireflySettings=Object.freeze({groups:6,perGroup:3,capacity:12,range:16});
export const fireflyActivity=hour=>hour>=17.8?smooth((hour-17.8)/1.4):hour<=6.3?1-smooth((hour-4.8)/1.5):0;
export function fireflyPulse(seconds,phase=0){
  const period=2.25+phase*1.65,u=((seconds+phase*4.7)%period+period)%period/period;
  return .025+.975*smooth((u-.10)/.19)*(1-smooth((u-.40)/.29));
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function damp(p){
  const w=waterAt(p.x,p.z);if(w?.depth>.02)return false;
  return [[1.6,0],[-1.6,0],[0,1.6],[0,-1.6],[2.5,0],[-2.5,0],[0,2.5],[0,-2.5]].some(([x,z])=>waterAt(p.x+x,p.z+z)?.depth>.025);
}
function* fireflyPocketWork(layout){
  const random=randomStream((layout.seed^0x54413c0a)>>>0),pockets=[],candidates=[];
  // The light pockets need habitat facts, not the finished grass
  // instances. Sample the same seeded meadow centers, real shrub skirts
  // and damp stream banks, checked against terrain and the prop index.
  // A cold chunk is never built just to choose an atmospheric particle.
  const vegetation=vegetationForLayout(layout),mask=dirtMaskForLayout(layout),bounds=around(0,0,playableExtent-3);
  function* opportunities(){
    yield* quietMeadowCenters(bounds,layout.seed);
    for(const bush of layout.bushes??[]){
      const a=random()*Math.PI*2,r=bushRadius(bush)+.45;
      yield {x:bush.x+Math.cos(a)*r,z:bush.z+Math.sin(a)*r};
    }
    for(let z=-13;z<45;z+=2.4){
      const w=waterProfile(z);if(!w)continue;
      for(const side of [-1,1])yield {x:w.x+side*(w.width/w.side+.45+random()*.70),z:z+(random()-.5)*.8};
    }
    // One gentle encounter near the familiar clearing, as before.
    for(const r of [3,4.5,5.8])for(let i=0;i<12;i++){
      const a=i*Math.PI/6+random()*.12;
      yield {x:spawn.x+Math.cos(a)*r,z:spawn.z+Math.sin(a)*r};
    }
  }
  let checked=0;
  for(const p of opportunities()){
    if(++checked%32===0)yield;
    if(Math.max(Math.abs(p.x),Math.abs(p.z))>playableExtent-3||surfaceAt(p.x,p.z,mask).kind!=="grass"||
      waterAt(p.x,p.z)?.depth>.02||!clearOfSteepTerrain(p.x,p.z,.25)||
      someNearbyHull(layout.solidHulls,around(p.x,p.z,.25),h=>hullContains(h,p.x,p.z,.25))||
      vegetation.nearbyBushes(p).some(b=>distance(b,p)<bushRadius(b)*.82))continue;
    const cover=vegetation.nearbyCrowns(p,1.2).length>0||vegetation.nearbyBushes(p,2).length>0;
    candidates.push({x:p.x,z:p.z,wet:damp(p),rank:random(),cover});
  }
  for(let i=0;i<fireflySettings.groups;i++){
    let best=null,value=-Infinity;
    for(const p of candidates){
      const nearest=pockets.length?Math.min(...pockets.map(q=>distance(p,q))):0;
      if(pockets.length&&nearest<8)continue;
      const score=i===0?-distance(p,spawn)+p.rank*.4:Math.min(nearest,22)*.8+(p.wet&&i<5?10:0)+(p.cover?1.2:0)-distance(p,spawn)*.12+p.rank*2;
      if(score>value){best=p;value=score;}
    }
    if(!best)break;
    const motes=Array.from({length:fireflySettings.perGroup},()=>({phase:random(),angle:random()*Math.PI*2,radius:.65+random()*.80,height:.42+random()*.82,size:.19+random()*.07,pushX:0,pushZ:0}));
    const {cover,...point}=best;pockets.push({...point,motes});
  }
  return pockets;
}
export function fireflyPockets(layout){
  const work=fireflyPocketWork(layout);let step;
  do{step=work.next();}while(!step.done);
  return step.value;
}
export function fireflyDrift(pocket,mote,seconds,out={}){
  const a=mote.angle+seconds*(.25+mote.phase*.16),r=mote.radius*(.78+.22*Math.sin(seconds*.69+mote.angle));
  out.x=pocket.x+Math.cos(a)*r+.23*Math.sin(seconds*.53+mote.angle);
  out.z=pocket.z+Math.sin(a*.87+mote.angle*.13)*r+.20*Math.sin(seconds*.74+mote.angle);
  out.lift=mote.height+.17*Math.sin(seconds*1.2+mote.angle)+.09*Math.sin(seconds*.61+mote.angle*2);
  return out;
}
// A continuous radial response, faster and wider for running players.
// Targets are bounded offsets, so lights drift back rather than following
// the player or being pushed through the entire map.
export function reactFirefly(mote,base,actors,dt){
  let x=0,z=0,weight=0;
  for(const a of actors){
    const dx=base.x-a.x,dz=base.z-a.z,d=Math.hypot(dx,dz),speed=clamp(a.speed??0,0,4.5);
    const range=.52+speed*.62,w=smooth(1-d/range);
    if(w<=weight)continue;
    const angle=d>.001?Math.atan2(dz,dx):mote.angle,amount=w*(.3+speed*.38);
    x=Math.cos(angle)*amount;z=Math.sin(angle)*amount;weight=w;
  }
  const mix=1-Math.exp(-dt*(weight>0?8:1.7));
  mote.pushX+=(x-mote.pushX)*mix;mote.pushZ+=(z-mote.pushZ)*mix;
}
function createGlowBatch(scene){
  const B=BABYLON,n=64,pixels=new Uint8Array(n*n*4),capacity=fireflySettings.capacity;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const d=Math.hypot((x+.5-n/2)/(n/2),(y+.5-n/2)/(n/2)),core=1-smooth((d-.13)/.19),halo=(1-smooth((d-.08)/.90))**2,i=(y*n+x)*4;
    pixels[i]=Math.round(236+19*core);pixels[i+1]=Math.round(224+31*core);pixels[i+2]=Math.round(88+154*core);
    pixels[i+3]=Math.round(clamp(core*.86+halo*.32,0,1)*255);
  }
  const tex=generatedRGBA(pixels,n,n,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);tex.hasAlpha=true;tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  const material=new B.StandardMaterial("ambient firefly glow",scene);
  material.diffuseTexture=tex;material.useAlphaFromDiffuseTexture=true;material.disableLighting=true;material.diffuseColor=B.Color3.Black();material.emissiveColor=B.Color3.White();material.emissiveTexture=tex;
  material.specularColor=B.Color3.Black();material.backFaceCulling=false;material.disableDepthWrite=true;material.transparencyMode=B.Material.MATERIAL_ALPHABLEND;material.alphaMode=B.Engine.ALPHA_ADD;
  const positions=new Float32Array(capacity*12),colors=new Float32Array(capacity*16),uvs=[],normals=[],indices=[];
  for(let i=0;i<capacity;i++){
    const j=i*4;indices.push(j,j+1,j+2,j,j+2,j+3);
    uvs.push(0,0,0,1,1,1,1,0);
    for(let k=0;k<4;k++){normals.push(0,1,0);colors[(j+k)*4]=colors[(j+k)*4+1]=colors[(j+k)*4+2]=1;}
  }
  const mesh=new B.Mesh("ambient firefly motes",scene),data=new B.VertexData();Object.assign(data,{positions,colors,uvs,normals,indices});data.applyToMesh(mesh,true);
  mesh.material=material;mesh.hasVertexAlpha=true;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;mesh.setEnabled(false);
  return {mesh,positions,colors};
}

export function createFireflyEffects(scene,camera,layout,lighting){
  const B=BABYLON,base={},right=new B.Vector3(),up=new B.Vector3(),history=[],visitors=[];
  let batch=null,seconds=0,visible=0,pockets=null,work=null,prepareTime=0;
  const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
  function clear(){if(visible)batch?.mesh.setEnabled(false);visible=0;history.length=0;}
  function update(dt,actors,active){
    const hour=lighting.hour(),activity=active?fireflyActivity(hour):0;
    // Prepare small habitat-summary slices before dusk. No render grass
    // recipe or distant instance buffer is required.
    if(active&&!pockets&&(hour>=16.5||hour<6.3)){
      prepareTime+=dt;
      if(prepareTime>=.035){
        prepareTime=0;work??=fireflyPocketWork(layout);
        const step=work.next();if(step.done){pockets=step.value;work=null;}
      }
    }
    if(activity<.005||!actors.length||!pockets){clear();return;} // no daytime particles or per-frame simulation
    seconds+=dt;visitors.length=0;
    for(let i=0;i<actors.length;i++){
      const a=actors[i],p=history[i],speed=p&&dt>0?Math.min(4.5,distance(p,a)/dt):0;
      const v=p??{x:a.x,z:a.z,speed:0};v.speed+=(speed-v.speed)*(1-Math.exp(-dt*10));v.x=a.x;v.z=a.z;history[i]=v;visitors.push(v);
    }
    history.length=actors.length;
    // A stable map pocket never moves with the camera. Only visible pockets
    // update, and a single quad batch is uploaded once per animation frame.
    let n=0;const eye=camera.target;
    camera.getDirectionToRef(B.Axis.X,right);camera.getDirectionToRef(B.Axis.Y,up);
    for(const pocket of pockets){
      const d=distance(eye,pocket);
      if(d>fireflySettings.range+2)continue;
      const fade=smooth((fireflySettings.range+2-d)/3);
      for(const mote of pocket.motes){
        if(n>=fireflySettings.capacity)break;
        fireflyDrift(pocket,mote,seconds,base);reactFirefly(mote,base,visitors,dt);
        const x=base.x+mote.pushX,z=base.z+mote.pushZ,y=Math.max(terrainHeight(x,z),waterAt(x,z)?.y??-Infinity)+base.lift;
        const pulse=fireflyPulse(seconds,mote.phase),alpha=activity*fade*pulse;
        if(alpha<.006)continue;
        batch??=createGlowBatch(scene);
        const half=mote.size*(.76+.24*pulse)*.5;
        for(let k=0;k<4;k++){
          const i=n*4+k,a=corners[k][0]*half,b=corners[k][1]*half;
          batch.positions[i*3]=x+right.x*a+up.x*b;batch.positions[i*3+1]=y+right.y*a+up.y*b;batch.positions[i*3+2]=z+right.z*a+up.z*b;
          batch.colors[i*4+3]=alpha;
        }
        n++;
      }
    }
    if(!n){if(visible)batch?.mesh.setEnabled(false);visible=0;return;}
    for(let i=n*4;i<fireflySettings.capacity*4;i++)batch.colors[i*4+3]=0;
    batch.mesh.updateVerticesData(B.VertexBuffer.PositionKind,batch.positions);countBufferUpload();
    batch.mesh.updateVerticesData(B.VertexBuffer.ColorKind,batch.colors);countBufferUpload();
    if(!visible)batch.mesh.setEnabled(true);visible=n;
  }
  return {update,clear,metrics:()=>({pockets:pockets?.length??0,visible,meshes:batch?1:0})};
}
