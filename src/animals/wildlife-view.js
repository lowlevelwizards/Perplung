import {sampleWildlife} from "../game/wildlife/index.js";
import {frogVariants} from "../game/wildlife/frog.js";
import {rabbitVariants} from "../game/wildlife/rabbit.js";
import {createRabbit} from "./rabbit.js";
import {distance} from "../game/wildlife/common.js";
import {createFrog} from "./frog.js";
import {createWildlifeAudio} from "./audio.js";
import {createContactShadows,createContactMaterial} from "../environment/contact-shadows.js";
import {terrainHeight} from "../environment/terrain.js";
import {clamp} from "../math.js";

const speciesView={
  frog:{create:createFrog,variants:frogVariants,shadow:[.30,.35,.62],studyScale:1.15*.70,scale:.70},
  rabbit:{create:createRabbit,variants:rabbitVariants,shadow:[.27,.48,.58],studyScale:.92*.82,scale:.82}
};
export function createWildlifeView(viewport,surfaceEffects){
  const B=BABYLON,{scene,lighting,camera}=viewport;
  const models=new Map(),contacts=[],audio=createWildlifeAudio(),sample={},shadowMaterial=createContactMaterial(scene);
  lighting.registerContact(shadowMaterial);
  let lastTick=0,clock=null;
  function spawn(f){
    const spec=speciesView[f.species],model=spec.create(scene,f.variant,f.id);
    const scale=f.size*(spec.scale??1);model.mesh.scaling.setAll(scale);lighting.registerShadowMesh(model.mesh,true);
    const shadow=createContactShadows(scene,0,[[0,0,...spec.shadow]],shadowMaterial);
    shadow.unfreezeWorldMatrix();shadow.name=f.id+" contact";shadow.scaling.setAll(scale*1.38);
    const r={...model,shadow,serial:-1,t:0,wet:false,lastPose:-Infinity,hiddenTime:0,contact:{x:0,y:0,z:0,strength:.29,radiusScale:.46}};
    models.set(f.id,r);return r;
  }
  function hide(r){
    r.mesh.setEnabled(false);r.shadow.setEnabled(false);r.serial=-1;
  }
  function effect(kind,p,listener,f){
    if(!listener)return;
    const d=distance(p,listener),dx=p.x-listener.x,dz=p.z-listener.z;
    const pan=(dx*Math.sin(camera.alpha)-dz*Math.cos(camera.alpha))/6;
    audio.play(kind,d,pan,speciesView[f.species].variants.indexOf(f.variant));
  }
  function update(dt,world,actors,visible,online=false,subTick=0){
    // Room changes transmit only decisions. Derive smooth positions from
    // the authoritative action clock rather than accepting pose uploads.
    if(clock===null||world.tick<lastTick||Math.abs(world.tick-clock)>18)clock=world.tick;
    else if(online)clock=clamp(clock+dt*60,world.tick-4,world.tick+1);
    else clock=world.tick+subTick;
    lastTick=world.tick;contacts.length=0;
    if(!visible){for(const r of models.values())hide(r);return;}
    const listener=actors[0],target=camera.target;
    for(const f of Object.values(world.wildlife??{})){
      if(!speciesView[f.species])continue;
      // Home territories are tiny; a distant animal needs no mesh or
      // animated skeleton, even if its authoritative record exists.
      let r=models.get(f.id),p=f.nodes[f.action.to];
      const d=Math.min(distance(p,target),listener?distance(p,listener):Infinity);
      const range=r?.mesh.isEnabled()?15:13;
      if(d>range){
        if(r){hide(r);r.hiddenTime+=dt;if(r.hiddenTime>8){r.dispose();r.shadow.dispose();models.delete(f.id);}}
        continue;
      }
      if(!sampleWildlife(f,clock,sample))continue;
      const visibleAnimal=(sample.opacity??1)>.005;
      if(!r&&!visibleAnimal)continue;
      if(!r)r=spawn(f);r.hiddenTime=0;
      if(r.mesh.isEnabled()!==visibleAnimal)r.mesh.setEnabled(visibleAnimal);
      r.mesh.visibility=sample.opacity??1;
      const newAction=r.serial!==f.serial,from=f.nodes[f.action.from],to=f.nodes[f.action.to];
      const rabbit=f.species==="rabbit",travelling=["hop","bound","return"].includes(sample.kind);
      if(rabbit){
        if(!newAction&&travelling&&r.motion<1&&sample.motion>=1&&d<9){
          effect("rabbitLand",to,listener,f);
          if(sample.kind==="bound")surfaceEffects.wildlifeLanding(to,{x:Math.sin(sample.yaw),z:Math.cos(sample.yaw)});
          if(to.refuge||to.covered&&!from.covered)effect("rustle",to,listener,f);
        }
        if(visibleAnimal&&travelling&&d<8){
          Object.assign(r.contact,{x:sample.x,y:sample.y,z:sample.z});contacts.push(r.contact);
        }
      }else if(!newAction&&r.kind==="hop"&&r.t<.82&&sample.t>=.82){
        if(to.wet){
          surfaceEffects.waterImpact(to.x,to.z,.23);
          viewport.waterEntryRipple(to.x,to.z,.18);
          effect("splash",to,listener,f);
        }else effect("land",to,listener,f);
      }else if(!newAction&&sample.kind==="croak"&&[.12,.60].some(phase=>r.t<phase&&sample.t>=phase))effect("croak",sample,listener,f);
      if(newAction&&r.serial>=0&&(sample.kind==="dive"||sample.kind==="surface")&&sample.t<.5){
        // Splash on the water itself, with a small concentric ring as
        // the tiny body slips under it. No player-sized plume.
        viewport.waterEntryRipple(sample.x,sample.z,.20);
        if(sample.kind==="dive"){surfaceEffects.waterImpact(sample.x,sample.z,.17);effect("splash",sample,listener,f);}
      }
      // Swim creates intermittent small rings rather than a player-sized
      // wake or a never-ending particle stream.
      if(sample.kind==="swim"&&!newAction&&Math.floor(sample.motion+.55)>Math.floor((r.motion??0)+.55)&&d<8)viewport.waterEntryRipple(sample.x,sample.z,.12);
      r.serial=f.serial;r.kind=sample.kind;r.t=sample.t;r.motion=sample.motion;
      if(!visibleAnimal){r.shadow.setEnabled(false);continue;}
      r.mesh.position.set(sample.x,sample.y,sample.z);
      r.mesh.rotation.y=sample.yaw;r.mesh.rotation.x=sample.pitch??0;r.mesh.rotation.z=rabbit?(sample.roll??0):0;
      // At distance the frog is only a handful of pixels: keep a cheap
      // animated silhouette and update the rig at a reduced frequency.
      const interval=d<7?0:d<11?4:8;
      if(newAction||clock-r.lastPose>=interval){
        r.pose(sample.kind,sample.t,sample.motion,clock/60,f.size*15);r.lastPose=clock;
      }
      const airborne=travelling&&sample.motion>0&&sample.motion<1;
      const onWater=sample.wet||(airborne&&from.wet&&to.wet);
      r.shadow.setEnabled(!onWater&&d<10);
      if(r.shadow.isEnabled()){
        const support=airborne?terrainHeight(sample.x,sample.z):sample.y;
        r.shadow.position.set(sample.x,support+.018,sample.z);r.shadow.rotation.y=sample.yaw;
        r.shadow.visibility=(airborne?Math.max(.20,1-sample.arc*2.2):1)*(sample.opacity??1);
      }
    }
  }
  // Species previews are created only when selected in the workbench.
  const previews=new Map();
  function study(enabled,variant="green",kind="rest",dt=0,species="frog"){
    for(const [key,p] of previews)if(!enabled||key!==species)p.mesh.setEnabled(false);
    if(!enabled)return;
    const spec=speciesView[species];let preview=previews.get(species);
    if(!preview){preview=spec.create(scene,variant,species+" workbench");preview.mesh.setEnabled(false);preview.variant=variant;previews.set(species,preview);}
    const changed=!preview.mesh.isEnabled();preview.mesh.setEnabled(true);
    if(changed){preview.mesh.position.set(0,-.32,0);preview.mesh.scaling.setAll(spec.studyScale);preview.elapsed=0;}
    if(preview.variant!==variant){preview.variant=variant;preview.palette(variant);}
    if(preview.kind!==kind){preview.kind=kind;preview.elapsed=0;}
    preview.elapsed=(preview.elapsed??0)+dt;
    const period=kind==="hop"?1.3:kind==="swim"?1.0:kind==="croak"?2.3:kind==="escape"?.92:kind==="bound"?.48:3;
    const cycle=(preview.elapsed%period)/period,pose=kind==="escape"?"hop":kind;
    const moving=["hop","bound"].includes(pose),motion=kind==="swim"?cycle*2:clamp((cycle-(pose==="bound"?.09:.16))/(pose==="bound"?.81:.66),0,1);
    preview.pose(pose,cycle,motion,preview.elapsed);
    preview.mesh.position.y=-.32+(moving?4*motion*(1-motion)*(species==="rabbit"?.22:.45):0);
  }
  return {update,study,contacts,metrics:()=>({resident:models.size,visible:[...models.values()].filter(r=>r.mesh.isEnabled()).length})};
}
