import { fireColor } from "./particles.js";
import { vegetationForLayout,bushContactAmount } from "../environment/vegetation-query.js";
import { foliageLayers,foliageSurface,berryFoliage } from "../environment/foliage-shape.js";
import { treeWindWeight } from "../environment/wind.js";
import { treeSpecies } from "../environment/wood-geometry.js";
import { terrainHeight } from "../environment/terrain.js";

// One small, lazy pool per leaf silhouette, shared by all bushes of that
// kind and all tree crowns. No emitter, timer or update per tree.
const settings={berry:{color:berryFoliage.leaf,life:[.85,1.6],gravity:-1.7},oak:{color:treeSpecies.oak.leaf,life:[3.4,5.5],gravity:-.17},hazel:{color:treeSpecies.hazel.leaf,life:[3.1,5.1],gravity:-.18},elder:{color:treeSpecies.elder.leaf,life:[3.4,5.4],gravity:-.17}};
const rand=(a,b)=>a+Math.random()*(b-a);
export function createLeafEffects(scene,factory,layout,wind){
  const B=BABYLON,vegetation=vegetationForLayout(layout),pools=new Map(),last=[],lastBurst=new WeakMap();
  let elapsed=0,contactTime=0,fallTime=rand(.35,.75),active=false;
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
  function pool(kind){
    if(pools.has(kind))return pools.get(kind);
    const p=settings[kind],system=factory.fireParticles("loose "+kind+" leaves",24,0,0,0,p.life,[[0,0,0],[0,0,0]]);
    system.particleTexture=texture(kind);system.renderingGroupId=1;
    system.minSize=.10;system.maxSize=kind==="berry"?.19:.23;system.minScaleX=.65;system.maxScaleX=1;
    system.minScaleY=.75;system.maxScaleY=1.2;system.minInitialRotation=-Math.PI;system.maxInitialRotation=Math.PI;
    system.minAngularSpeed=-1.7;system.maxAngularSpeed=1.7;system.gravity.set(0,p.gravity,0);
    system.minEmitPower=.90;system.maxEmitPower=1.08;
    system.addColorGradient(0,fireColor(p.color,.93));system.addColorGradient(.72,fireColor(p.color,.95));system.addColorGradient(1,fireColor(p.color,0));
    factory.registerAmbient?.(system);
    const q=[],entry={system,q,started:false};let current=null;
    system.startPositionFunction=(_world,result)=>{current=q.shift();if(!current){result.setAll(0);return;}result.set(current.x,current.y,current.z);};
    system.startDirectionFunction=(_world,result)=>{if(!current){result.setAll(0);return;}result.set(current.vx,current.vy,current.vz);};
    scene.onAfterRenderObservable.add(()=>{if(system.manualEmitCount<=0)q.length=0;});
    pools.set(kind,entry);return entry;
  }
  function emit(kind,point,v,count){
    const e=pool(kind),s=e.system,n=Math.min(count,Math.max(0,s.getCapacity()-s.getActiveCount()-Math.max(0,s.manualEmitCount)));
    if(!n)return;
    for(let i=0;i<n;i++)e.q.push({x:point.x+rand(-.09,.09),y:point.y+rand(-.035,.09),z:point.z+rand(-.09,.09),
      vx:v.x+rand(-.20,.20),vy:v.y+rand(-.10,.15),vz:v.z+rand(-.20,.20)});
    if(!e.started){s.start();e.started=true;}s.manualEmitCount=Math.max(0,s.manualEmitCount)+n;
  }
  function clear(){for(const e of pools.values()){e.system.stop();e.system.reset();e.system.manualEmitCount=0;e.q.length=0;e.started=false;}last.length=0;active=false;}
  function update(dt,actors){
    if(!actors.length){if(active)clear();return;}active=true;elapsed+=dt;contactTime-=dt;fallTime-=dt;
    if(contactTime<=0){
      contactTime=.085;
      for(let i=0;i<actors.length;i++){
        const a=actors[i],before=last[i],dx=before?a.x-before.x:0,dz=before?a.z-before.z:0,move=Math.hypot(dx,dz);
        last[i]={x:a.x,z:a.z};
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
      fallTime=rand(.50,1.3);
      const nearby=vegetation.nearbyCrowns(actors[0],10).filter(c=>c.y>actors[0].y+.95&&Math.hypot(c.x-actors[0].x,c.z-actors[0].z)<10);
      if(nearby.length){
        const c=nearby[Math.floor(Math.random()*nearby.length)],kind=c.foliage;
        if(settings[kind]){
          const shapes=foliageLayers(c),a=rand(0,Math.PI*2),p=foliageSurface(shapes[0],.5+Math.cos(a)*.36,.5+Math.sin(a)*.36,2);
          const tree=c.windTree,f=wind.sample(tree?.x??c.x,tree?.z??c.z),amount=tree?treeWindWeight(tree,p.y):0;
          emit(kind,{x:p.x+f.x*amount,y:p.y-.05,z:p.z+f.z*amount},{x:f.x*.34,y:-.30,z:f.z*.34},1);
        }
      }
    }
  }
  return {update,clear,metrics:()=>[...pools].map(([kind,e])=>({kind,active:e.system.getActiveCount()}))};
}
