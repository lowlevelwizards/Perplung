import { activeTorches,fuelRemaining,torchFuelTicks,torchChar } from "../game/crafting.js";
import { tickRate } from "../game/day-clock.js";
import { visibleTorchModels } from "../character/held.js";
import { createLocalReceivers } from "../environment/local-light.js";
import { fireColor,createParticleQueue } from "./particles.js";

// A single nearby light (alongside the camp's light) and shared bounded
// flame/smoke emitters. Ground, equipped and in-flight torches all use the
// actual displayed mesh transform, not a second simulated position.
export function createTorchEffects(scene,viewport,particles,world,actor){
  const B=BABYLON,models=visibleTorchModels(scene),tip=new B.Vector3(.61,0,0),p=new B.Vector3(),towardCamera=new B.Vector3();
  const light=new B.PointLight("portable torch light",B.Vector3.Zero(),scene);
  light.diffuse=B.Color3.FromHexString("#FF742C");light.specular=light.diffuse.scale(.18);light.range=4.5;light.intensity=0;light.setEnabled(false);
  const receivers=createLocalReceivers(scene,light,null,[],()=>viewport.lighting.isOutdoor());
  function emitter(name,capacity,lifetime,smoke){
    const s=particles.fireParticles(name,capacity,0,0,0,lifetime,[[-.10,.58,-.1],[.10,.9,.10]]);
    s.particleTexture=smoke?particles.circle:particles.flameCircle;s.renderingGroupId=1;
    s.addSizeGradient(0,smoke?.06:.17,smoke?.09:.23);
    s.addSizeGradient(.20,smoke?.12:.28,smoke?.16:.35);
    s.addSizeGradient(1,smoke?.26:.04,smoke?.32:.065);
    for(const [at,hex,alpha] of smoke?[[0,"#453731",0],[.13,"#594B44",.40],[.60,"#B4A69B",.22],[1,"#C5BDB2",0]]:[[0,"#FFD27B",0],[.12,"#FFF2AF",.97],[.42,"#FFC05A",.94],[.72,"#F57A32",.70],[1,"#EC5725",0]])s.addColorGradient(at,fireColor(hex,alpha));
    const queue=createParticleQueue(scene,s,(row,result)=>result.set(row.x+(Math.random()-.5)*(smoke?.07:.17),row.y+(smoke?.10:-.015),row.z+(Math.random()-.5)*(smoke?.07:.17)),
      (row,result)=>result.set((Math.random()-.5)*.13,smoke?.34+Math.random()*.21:.52+Math.random()*.42,(Math.random()-.5)*.13));
    if(smoke)particles.registerAmbient(s);return queue;
  }
  let flame=null,smoke=null,core=null,elapsed=0,smokeTime=0,lastLight=null;
  function createCore(){
    const disc=(name,size,hex,alpha)=>{
      const mesh=B.MeshBuilder.CreatePlane(name,{size},scene),m=new B.StandardMaterial(name,scene);
      mesh.billboardMode=B.Mesh.BILLBOARDMODE_ALL;mesh.renderingGroupId=1;mesh.isPickable=false;
      m.disableLighting=true;m.emissiveColor=B.Color3.FromHexString(hex);m.diffuseColor=B.Color3.Black();
      m.opacityTexture=particles.flameCircle;m.alpha=alpha;m.disableDepthWrite=true;m.backFaceCulling=false;mesh.material=m;
      return mesh;
    };
    return [disc("torch orange core",.35,"#FFAA46",.93),disc("torch golden core",.26,"#FFF0AA",.96)];
  }
  function update(dt,visible){
    const w=world();
    // Finished cloth/shaft tint follows the confirmed fuel state, including
    // a torch which burns out while held. No new materials at state change.
    for(const [id,mesh] of models){
      const item=w.items[id];if(!item)continue;const tint=1-.78*Math.round(torchChar(item,w.tick)*40)/40;
      if(mesh.metadata.charTint!==tint){mesh.metadata.charTint=tint;mesh.material.diffuseColor.set(tint,tint,tint);}
    }
    const sources=activeTorches(w);if(!sources.length&&!light.isEnabled())return;const active=[];
    if(visible&&viewport.lighting.isOutdoor())for(const item of sources){
      if(item.burnUntil<=w.tick)continue;
      const held=models.get(item.id),record=viewport.getRecord(item.id);
      if(record?.active){const tint=1-.78*Math.round(torchChar(item,w.tick)*40)/40;if(record.charTint!==tint){record.charTint=tint;record.tint(new B.Color3(tint,tint,tint));viewport.flushItems();}}
      const matrix=held?.isEnabled()?held.computeWorldMatrix():item.location.type==="ground"&&record?.active&&record.pool?.mesh?.isEnabled()?(record.displayMatrix??record.matrix):null;
      if(!matrix)continue;
      B.Vector3.TransformCoordinatesToRef(tip,matrix,p);
      const d=B.Vector3.DistanceSquared(p,actor.root.position);if(d>22**2)continue;
      const left=fuelRemaining(item,w.tick),strength=Math.min(1,.52+.48*left/torchFuelTicks,Math.max(.05,left/(tickRate*5)));
      active.push({id:item.id,x:p.x,y:p.y+.005,z:p.z,d,strength});
    }
    active.sort((a,b)=>a.d-b.d);
    const nearest=active[0];
    if(nearest){
      light.position.set(nearest.x,nearest.y+.06,nearest.z);light.intensity=1.75*nearest.strength*(1+.045*Math.sin(w.tick*.123));light.range=4.5;
      if(!light.isEnabled())light.setEnabled(true);
      receivers.update(dt,true);lastLight=nearest.id;
      core??=createCore();
      towardCamera.set(viewport.camera.globalPosition.x-nearest.x,viewport.camera.globalPosition.y-nearest.y,viewport.camera.globalPosition.z-nearest.z).normalize().scaleInPlace(.13);
      for(let i=0;i<core.length;i++){const m=core[i];m.setEnabled(true);m.position.set(nearest.x+towardCamera.x,nearest.y+towardCamera.y+.008+i*.050,nearest.z+towardCamera.z);m.scaling.setAll(Math.sqrt(nearest.strength)*(1+.08*Math.sin(w.tick*.19+i)));}
    }else{if(light.isEnabled())light.setEnabled(false);for(const m of core??[])m.setEnabled(false);if(lastLight!==null)receivers.update(dt,false);lastLight=null;elapsed=smokeTime=0;return;}
    flame??=emitter("torch flame circles",64,[.54,.78],false);smoke??=emitter("torch wisps",18,[1.15,1.65],true);
    elapsed+=dt;smokeTime+=dt;
    if(elapsed>=.047){elapsed%=.047;for(const source of active.slice(0,3))flame.emit(source,Math.max(1,Math.round(source.strength*2)));}
    if(smokeTime>=.38){smokeTime%=.38;for(const source of active.slice(0,3))smoke.emit(source,1);}
  }
  return {update,light};
}
