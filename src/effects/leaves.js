import { fireColor,createParticleQueue } from "./particles.js";
import { vegetationForLayout,bushContactAmount } from "../environment/vegetation-query.js";
import { foliageLayers,foliageSurface,berryFoliage } from "../environment/foliage-shape.js";
import { treeWindWeight } from "../environment/wind.js";
import { treeSpecies } from "../environment/wood-geometry.js";
import { terrainHeight,waterAt } from "../environment/terrain.js";
import { clamp,smooth } from "../math.js";
import { countBufferUpload } from "../performance-metrics.js";

// One small, lazy pool per leaf silhouette, shared by all bushes of that
// kind and all tree crowns. No emitter, timer or update per tree.
const settings={berry:{color:berryFoliage.leaf,life:[.85,1.6],gravity:-1.7},oak:{color:treeSpecies.oak.leaf,life:[4.4,7.4],gravity:-.23},hazel:{color:treeSpecies.hazel.leaf,life:[4.1,6.8],gravity:-.23},elder:{color:treeSpecies.elder.leaf,life:[4.4,7.0],gravity:-.23}};
const rand=(a,b)=>a+Math.random()*(b-a);
// Gusts share the world wind clock, never a second weather state.
export const leafShedRate=strength=>1+1.45*smooth(clamp((strength-.26)/.74,0,1));
export function driftSurfaceLeaf(p,dt,query=waterAt){
  const wet=query(p.x,p.z);if(!wet)return false;
  const speed=.12+.50*wet.speed,side=.025*Math.sin(p.phase+p.age*2);
  const x=p.x+(wet.dx*speed-wet.dz*side)*dt,z=p.z+(wet.dz*speed+wet.dx*side)*dt;
  const next=query(x,z);
  if(next){p.x=x;p.z=z;}else p.life=Math.min(p.life,p.age+.38);
  p.y=(next??wet).y+.016+.006*Math.sin(p.phase+p.age*3.6);
  p.angle+=dt*(.34+.11*Math.sin(p.phase));
  return true;
}
export function createLeafEffects(scene,factory,layout,wind,lighting=null){
  const B=BABYLON,vegetation=vegetationForLayout(layout),pools=new Map(),last=[],lastBurst=new WeakMap();
  let elapsed=0,contactTime=0,fallTime=rand(.35,.75),active=false,pollen=null,pollenTime=1.5,pollenActive=false;
  function texture(kind){
    const tex=new B.DynamicTexture("leaf particle "+kind,32,scene,false,B.Texture.BILINEAR_SAMPLINGMODE),ctx=tex.getContext();
    ctx.clearRect(0,0,32,32);ctx.fillStyle="#fff";
    function oval(x,y,rx,ry,angle){ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,Math.PI*2);ctx.fill();}
    if(kind==="oak"){
      oval(16,16,5,12,-.14);
      for(let j=0;j<3;j++){oval(11,9+j*6,5.7,3.8,.25);oval(21,9+j*6,5.7,3.8,-.25);}
    }else if(kind==="elder"){
      oval(16,9,4,7,0);
      for(let j=0;j<2;j++){oval(10,13+j*7,4,7,-.80);oval(22,13+j*7,4,7,.80);}
      ctx.fillRect(15,10,2,17);
    }else{
      ctx.beginPath();ctx.moveTo(16,2);
      ctx.bezierCurveTo(30,11,30,23,20,27);ctx.quadraticCurveTo(16,30,12,27);
      ctx.bezierCurveTo(2,23,2,11,16,2);ctx.fill();
    }
    tex.hasAlpha=true;tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;tex.update(false);return tex;
  }
  // A little set of flat, drifting leaves per species. All active leaves
  // share one mesh/texture; no extra emitter or allocation per tree.
  function floatingPool(kind,tex){
    const capacity=8,positions=new Float32Array(capacity*12),colors=new Float32Array(capacity*16),normals=[],uvs=[],indices=[];
    const leaves=Array.from({length:capacity},()=>({life:0}));
    const corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
    for(let i=0;i<capacity;i++){
      for(const [x,z] of corners){normals.push(0,1,0);uvs.push(x+.5,z+.5);}
      const v=i*4;indices.push(v,v+2,v+1,v,v+3,v+2);
    }
    const mesh=new B.Mesh("floating "+kind+" leaves",scene),data=new B.VertexData();
    Object.assign(data,{positions,normals,uvs,indices,colors});data.applyToMesh(mesh,true);
    const material=new B.StandardMaterial("waterborne "+kind+" leaves",scene),color=B.Color3.FromHexString(settings[kind].color);
    material.disableLighting=true;material.diffuseColor=B.Color3.Black();material.specularColor=B.Color3.Black();
    material.opacityTexture=tex;material.opacityTexture.getAlphaFromRGB=false;material.emissiveColor=color.clone();
    material.transparencyMode=B.Material.MATERIAL_ALPHABLEND;material.disableDepthWrite=true;material.backFaceCulling=false;
    mesh.material=material;mesh.isPickable=false;mesh.hasVertexAlpha=true;mesh.renderingGroupId=1;mesh.setEnabled(false);
    let visible=false,living=0;
    for(let i=0;i<capacity*4;i++)colors[i*4]=colors[i*4+1]=colors[i*4+2]=1;
    return {
      add(p,wet){
        const leaf=leaves.find(e=>e.life<=0);if(!leaf)return;living++;
        Object.assign(leaf,{life:rand(3,5.4),age:0,x:p.position.x,y:wet.y+.016,z:p.position.z,
          angle:p.angle,phase:rand(0,Math.PI*2),width:p.size*p.scale.x,depth:p.size*p.scale.y});
      },
      update(dt){
        if(!living)return;
        for(let slot=0;slot<capacity;slot++){
          const leaf=leaves[slot];if(leaf.life<=0)continue;
          leaf.age+=dt;
          if(leaf.age>=leaf.life||!driftSurfaceLeaf(leaf,dt)){
            leaf.life=0;living--;for(let j=0;j<4;j++)colors[(slot*4+j)*4+3]=0;continue;
          }
          const alpha=.96*smooth((leaf.life-leaf.age)/.65),c=Math.cos(leaf.angle),s=Math.sin(leaf.angle);
          for(let j=0;j<4;j++){
            const x=corners[j][0]*leaf.width,z=corners[j][1]*leaf.depth,k=slot*4+j;
            positions[k*3]=leaf.x+c*x-s*z;positions[k*3+1]=leaf.y+.004*Math.sin(leaf.phase+leaf.age*3)*corners[j][0];positions[k*3+2]=leaf.z+s*x+c*z;
            colors[k*4+3]=alpha;
          }
        }
        if(visible!==(living>0)){visible=living>0;mesh.setEnabled(visible);}
        if(!living)return;
        if(lighting){const c=lighting.effectTint;material.emissiveColor.set(color.r*c.r,color.g*c.g,color.b*c.b);}
        mesh.updateVerticesData(B.VertexBuffer.PositionKind,positions,true);countBufferUpload();
        mesh.updateVerticesData(B.VertexBuffer.ColorKind,colors);countBufferUpload();
      },
      clear(){
        for(const p of leaves)p.life=0;living=0;
        for(let i=0;i<capacity*4;i++)colors[i*4+3]=0;
        if(visible){visible=false;mesh.setEnabled(false);}
      },
      count(){return living;}
    };
  }
  function pool(kind){
    if(pools.has(kind))return pools.get(kind);
    const p=settings[kind],system=factory.fireParticles("loose "+kind+" leaves",24,0,0,0,p.life,[[0,0,0],[0,0,0]]);
    system.particleTexture=texture(kind);system.renderingGroupId=1;
    system.minSize=kind==="berry"?.12:.14;system.maxSize=kind==="berry"?.21:.29;system.minScaleX=.65;system.maxScaleX=1;
    system.minScaleY=.75;system.maxScaleY=1.2;system.minInitialRotation=-Math.PI;system.maxInitialRotation=Math.PI;
    system.minAngularSpeed=-1.7;system.maxAngularSpeed=1.7;system.gravity.set(0,p.gravity,0);
    system.minEmitPower=.90;system.maxEmitPower=1.08;
    system.addColorGradient(0,fireColor(p.color,.93));system.addColorGradient(.72,fireColor(p.color,.95));system.addColorGradient(1,fireColor(p.color,0));
    factory.registerAmbient?.(system);
    const entry={system,floating:null};
    const original=system.updateFunction;
    system.updateFunction=function(particles){
      original.call(system,particles);
      for(const p of particles){
        if(p.direction.y>=0||p.age>=p.lifeTime)continue;
        const wet=waterAt(p.position.x,p.position.z);
        if(!wet){if(p.position.y<=terrainHeight(p.position.x,p.position.z)+.015){p.age=p.lifeTime;p.color.a=0;}continue;}
        if(p.position.y>wet.y+.025)continue;
        entry.floating??=floatingPool(kind,system.particleTexture);
        entry.floating.add(p,wet);
        // Remove from the airborne pool on its next normal recycle; this
        // frame's sprite is already hidden, avoiding a duplicate silhouette.
        p.age=p.lifeTime;p.color.a=0;
      }
    };
    entry.queue=createParticleQueue(scene,system,
      (q,result)=>result.set(q.x+rand(-.09,.09),q.y+rand(-.035,.09),q.z+rand(-.09,.09)),
      (q,result)=>result.set(q.vx+rand(-.20,.20),q.vy+rand(-.10,.15),q.vz+rand(-.20,.20)));
    pools.set(kind,entry);return entry;
  }
  function emit(kind,point,v,count){
    pool(kind).queue.emit({x:point.x,y:point.y,z:point.z,vx:v.x,vy:v.y,vz:v.z},count);
  }
  // Sparse sunlit dust / pollen. One small pool, shared sprite/queue
  // and wind field, no per-tree emitters or nighttime glow.
  function updatePollen(dt,actor){
    const day=lighting?.frame.daylight??0,key=lighting?.frame.keyStrength??0;
    if(day<.8||key<.28){if(day<.20&&pollenActive){pollen?.clear();pollenActive=false;}pollenTime=1.5;return;}
    pollenTime-=dt;
    if(pollenTime>0)return;
    pollenTime=rand(.55,1.15);
    if(!pollen){
      const system=factory.fireParticles("sunlit pollen",12,0,0,0,[3.4,5.5],[[0,0,0],[0,0,0]]);
      system.renderingGroupId=1;system.minSize=.025;system.maxSize=.066;system.minEmitPower=.9;system.maxEmitPower=1.1;
      system.addColorGradient(0,fireColor("#FFF2BD",0));system.addColorGradient(.22,fireColor("#FFE9A9",.64));
      system.addColorGradient(.65,fireColor("#FFF5CA",.55));system.addColorGradient(1,fireColor("#FFE8A6",0));
      pollen=createParticleQueue(scene,system,(q,out)=>out.set(q.x,q.y,q.z),(q,out)=>out.set(q.vx,q.vy,q.vz));
    }
    const x=actor.x+rand(-4.4,4.4),z=actor.z+rand(-4.4,4.4),f=wind.sample(x,z);
    pollenActive=!!pollen.emit({x,y:terrainHeight(x,z)+rand(.6,2.8),z,vx:f.x*.34,vy:rand(.04,.13),vz:f.z*.34},1)||pollenActive;
  }
  function clear(){for(const e of pools.values()){e.queue.clear();e.floating?.clear();}pollen?.clear();pollenActive=false;last.length=0;active=false;}
  function update(dt,actors){
    if(!actors.length){if(active)clear();return;}active=true;elapsed+=dt;contactTime-=dt;fallTime-=dt*leafShedRate(wind.frame.strength);
    for(const e of pools.values())e.floating?.update(dt);
    updatePollen(dt,actors[0]);
    if(contactTime<=0){
      contactTime=.085;
      for(let i=0;i<actors.length;i++){
        const a=actors[i],before=last[i],dx=before?a.x-before.x:0,dz=before?a.z-before.z:0,move=Math.hypot(dx,dz);
        if(before){before.x=a.x;before.z=a.z;}else last[i]={x:a.x,z:a.z};
        if(move<.025||move>1.4)continue;
        for(const b of vegetation.nearbyBushes(a,.23)){
          if(bushContactAmount(b,a)<.12||elapsed-(lastBurst.get(b)??-100)<.30)continue;
          lastBurst.set(b,elapsed);
          const ex=a.x-b.x,ez=a.z-b.z,d=Math.hypot(ex,ez)||1,reach=Math.min(d,Math.min(b.width,b.depth)*.41);
          const f=wind.sample(b.x,b.z);
          emit("berry",{x:b.x+ex/d*reach,y:terrainHeight(b.x,b.z)+b.height*rand(.50,.78),z:b.z+ez/d*reach},
            {x:ex/d*.36+dx/move*.32+f.x*.12,y:.60,z:ez/d*.36+dz/move*.32+f.z*.12},3);
        }
      }
      last.length=actors.length;
    }
    if(fallTime<=0){
      fallTime=rand(.42,1.10);
      const nearby=vegetation.nearbyCrowns(actors[0],10).filter(c=>c.y>actors[0].y+.95&&Math.hypot(c.x-actors[0].x,c.z-actors[0].z)<10);
      if(nearby.length){
        const c=nearby[Math.floor(Math.random()*nearby.length)],kind=c.foliage;
        if(settings[kind]){
          const shapes=foliageLayers(c),a=rand(0,Math.PI*2),p=foliageSurface(shapes[0],.5+Math.cos(a)*.36,.5+Math.sin(a)*.36,2);
          const tree=c.windTree,f=wind.sample(tree?.x??c.x,tree?.z??c.z),amount=tree?treeWindWeight(tree,p.y):0;
          emit(kind,{x:p.x+f.x*amount,y:p.y-.05,z:p.z+f.z*amount},{x:f.x*.43,y:-.38,z:f.z*.43},1);
        }
      }
    }
  }
  return {update,clear,rummage(point,species,yaw,side){
    if(!active||!settings[species])return;
    // A single loose leaf shares the existing silhouette, pool and ground
    // retirement. This is presentation only, never a cache or item reward.
    const fx=-Math.sin(yaw),fz=-Math.cos(yaw),sx=Math.cos(yaw)*side,sz=-Math.sin(yaw)*side;
    emit(species,{x:point.x+fx*.18,y:point.y+.04,z:point.z+fz*.18},{x:sx*.33+fx*.07,y:.28,z:sz*.33+fz*.07},1);
  },metrics:()=>[...pools].map(([kind,e])=>({kind,active:e.system.getActiveCount(),floating:e.floating?.count()??0}))};
}
