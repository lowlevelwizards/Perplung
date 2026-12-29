import {sampleWildlife} from "../game/wildlife/index.js";
import {frogVariants} from "../game/wildlife/frog.js";
import {rabbitVariants} from "../game/wildlife/rabbit.js";
import {birdVariants,birdSizes,birdTravel,hangPhase} from "../game/wildlife/bird.js";
import {createNestView} from "./nests.js";
import {createDragonfly} from "./dragonfly.js";
import {createFirefly} from "./firefly.js";
import {fireflyVariants} from "../game/wildlife/firefly.js";
import {worldHour} from "../game/day-clock.js";
import {createButterfly} from "./butterfly.js";
import {butterflyVariants} from "../game/wildlife/butterfly.js";
import {isFlyingInsect,insectTravel,fireflyActivity} from "../game/wildlife/insect-flight.js";
import {dragonflyVariants} from "../game/wildlife/dragonfly.js";
import {createBird} from "./bird.js";
import {treeWindWeight} from "../environment/wind.js";
import {createRabbit} from "./rabbit.js";
import {distance} from "../game/wildlife/common.js";
import {createFrog} from "./frog.js";
import {createWildlifeAudio} from "./audio.js";
import {createContactShadows,createContactMaterial} from "../environment/contact-shadows.js";
import {terrainHeight} from "../environment/terrain.js";
import {clamp,smooth} from "../math.js";

const speciesView={
  frog:{create:createFrog,variants:frogVariants,shadow:[.30,.35,.62],studyScale:1.15*.70,scale:.70},
  rabbit:{create:createRabbit,variants:rabbitVariants,shadow:[.27,.48,.58],studyScale:.92*.82,scale:.82},
  dragonfly:{create:createDragonfly,variants:dragonflyVariants,shadow:[.18,.21,.22],studyScale:.78},
  firefly:{create:createFirefly,variants:fireflyVariants,studyScale:1.0},
  butterfly:{create:createButterfly,variants:butterflyVariants,shadow:[.13,.16,.20],studyScale:1.0},
  bird:{create:createBird,variants:birdVariants,shadow:[.25,.32,.47],studyScale:v=>.90*(birdSizes[v]??birdSizes.robin)/birdSizes.robin}
};
export function createWildlifeView(viewport,surfaceEffects,leafEffects=null){
  const B=BABYLON,{scene,lighting,camera}=viewport;
  const nests=createNestView(viewport),models=new Map(),contacts=[],windFlow={},audio=createWildlifeAudio(),sample={},shadowMaterial=createContactMaterial(scene);
  lighting.registerContact(shadowMaterial);
  let lastTick=0,clock=null;
  function spawn(f){
    const spec=speciesView[f.species],model=spec.create(scene,f.variant,f.id);
    const scale=f.size*(spec.scale??1);model.mesh.scaling.setAll(scale);
    let shadow=null;
    if(spec.shadow){
      lighting.registerShadowMesh(model.mesh,true);
      shadow=createContactShadows(scene,0,[[0,0,...spec.shadow]],shadowMaterial);
      shadow.unfreezeWorldMatrix();shadow.name=f.id+" contact";shadow.scaling.setAll(scale*1.38);
    }
    const r={...model,shadow,serial:-1,t:0,wet:false,lastPose:-Infinity,hiddenTime:0,contact:{x:0,y:0,z:0,strength:.29,radiusScale:.46}};
    models.set(f.id,r);return r;
  }
  function hide(r){
    r.mesh.setEnabled(false);r.shadow?.setEnabled(false);r.serial=-1;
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
    lastTick=world.tick;contacts.length=0;nests.update(world,actors,visible);
    if(!visible){for(const r of models.values())hide(r);return;}
    const listener=actors[0],target=camera.target,nightGlow=fireflyActivity(lighting.previewing()?lighting.hour():worldHour(clock));
    for(const f of Object.values(world.wildlife??{})){
      if(!speciesView[f.species])continue;
      // Home territories are tiny; a distant animal needs no mesh or
      // animated skeleton, even if its authoritative record exists.
      let r=models.get(f.id),p=f.nodes[f.action.to],bird=f.species==="bird",insect=isFlyingInsect(f),firefly=f.species==="firefly";
      const origin=f.nodes[f.action.from],d=Math.min(distance(p,target),listener?distance(p,listener):Infinity,(bird||insect)?distance(origin,target):Infinity,(bird||insect)&&listener?distance(origin,listener):Infinity);
      const range=firefly?(nightGlow>.01?(r?.mesh.isEnabled()?19:17):2.3):bird?(r?.mesh.isEnabled()?20:18):(r?.mesh.isEnabled()?15:13);
      if(d>range){
        if(r){hide(r);r.hiddenTime+=dt;if(r.hiddenTime>8){r.dispose();r.shadow?.dispose();models.delete(f.id);}}
        continue;
      }
      if(!sampleWildlife(f,clock,sample))continue;
      const visibleAnimal=(sample.opacity??1)>.005;
      if(!r&&!visibleAnimal)continue;
      if(!r)r=spawn(f);r.hiddenTime=0;
      if(r.mesh.isEnabled()!==visibleAnimal)r.mesh.setEnabled(visibleAnimal);
      r.mesh.visibility=sample.opacity??1;
      const newAction=r.serial!==f.serial,from=f.nodes[f.action.from],to=f.nodes[f.action.to];
      const rabbit=f.species==="rabbit",travelling=insect?insectTravel(sample.kind):bird?birdTravel(sample.kind):["hop","bound","return"].includes(sample.kind);
      if(bird){
        if(newAction&&r.serial>=0&&travelling&&sample.kind!=="hop"&&sample.t<.30){
          effect("wingFlutter",sample,listener,f);
          if(sample.kind==="flee")effect("birdAlarm",sample,listener,f);
        }
        if((sample.kind==="call"||sample.kind==="reply"||sample.kind==="foodSatisfied")&&sample.t>=.12&&((newAction&&sample.t<.45)||(!newAction&&r.t<.12)))effect("birdCall",sample,listener,f);
        if(!newAction&&sample.kind==="rummage"&&from.litter&&d<9){
          for(const phase of [.28,.78])if(r.t<phase&&sample.t>=phase){
            leafEffects?.rummage(sample,from.litter.species,sample.yaw,phase<.5?-1:1);effect("rustle",sample,listener,f);
          }
        }
        if(!newAction&&travelling&&r.motion<1&&sample.motion>=1){
          if(sample.kind!=="hop")effect("wingFlutter",to,listener,f);
          if(to.supportId==="ground"){effect("rabbitLand",to,listener,f);if(sample.kind==="flee")surfaceEffects.wildlifeLanding(to,{x:Math.sin(sample.yaw),z:Math.cos(sample.yaw)});}
        }
        if(visibleAnimal&&sample.kind==="hop"&&d<7){
          Object.assign(r.contact,{x:sample.x,y:sample.y,z:sample.z,strength:.15,radiusScale:.28});contacts.push(r.contact);
        }
      }else if(insect){
        // Flight is silent and does not kick up ground or water effects.
      }else if(rabbit){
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
      if(!visibleAnimal){r.shadow?.setEnabled(false);continue;}
      let x=sample.x,y=sample.y,z=sample.z;
      // Match shader-displaced branch contacts at takeoff and touchdown.
      if(bird||insect)for(const [node,weight] of [[from,bird?sample.windFrom:sample.airborne?1-smooth((sample.t)/.23):1],[to,bird?sample.windTo:sample.airborne?smooth((sample.t-.77)/.23):0]]){
        if(!node.windTree||!(weight>0))continue;
        const tree=node.windTree,flow=viewport.wind.sample(tree.x,tree.z,windFlow),bend=treeWindWeight(tree,node.y)*weight;
        x+=flow.x*bend;z+=flow.z*bend;y-=(flow.x*flow.x+flow.z*flow.z)*bend*.16;
      }
      r.mesh.position.set(x,y,z);
      r.mesh.rotation.y=sample.yaw;r.mesh.rotation.x=sample.pitch??0;r.mesh.rotation.z=rabbit||bird||insect?(sample.roll??0):0;
      // At distance the frog is only a handful of pixels: keep a cheap
      // animated silhouette and update the rig at a reduced frequency.
      if(firefly){const eye=camera.position;r.render(clock/60,nightGlow,sample.opacity??1,Math.hypot(eye.x-x,eye.y-y,eye.z-z));continue;}
      const interval=d<7?0:d<11?4:8;
      if(newAction||clock-r.lastPose>=interval){
        r.pose(sample.kind,sample.t,sample.motion,clock/60,f.size*15,sample.tongueTarget);r.lastPose=clock;
      }
      const airborne=travelling&&sample.motion>0&&sample.motion<1;
      const onWater=sample.wet||(airborne&&from.wet&&to.wet);
      r.shadow.setEnabled(!onWater&&d<10&&(!bird||!sample.perched)&&(!insect||sample.perched));
      if(r.shadow.isEnabled()){
        const support=airborne?terrainHeight(sample.x,sample.z):sample.y;
        r.shadow.position.set(sample.x,support+.018,sample.z);r.shadow.rotation.y=sample.yaw;
        r.shadow.visibility=(bird?Math.max(.05,1-(sample.y-support)*.65):airborne?Math.max(.20,1-sample.arc*2.2):1)*(sample.opacity??1);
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
    if(changed){preview.mesh.position.set(0,-.32,0);preview.mesh.scaling.setAll(typeof spec.studyScale==="function"?spec.studyScale(variant):spec.studyScale);preview.elapsed=0;}
    if(preview.variant!==variant){preview.variant=variant;preview.palette(variant);if(typeof spec.studyScale==="function")preview.mesh.scaling.setAll(spec.studyScale(variant));}
    if(preview.kind!==kind){preview.kind=kind;preview.elapsed=0;}
    preview.elapsed=(preview.elapsed??0)+dt;
    if(species==="dragonfly"||species==="butterfly"||species==="firefly"){const t=(preview.elapsed%2.4)/2.4;preview.pose(kind,t,t,preview.elapsed);preview.mesh.position.y=-.18+(kind==="perch"||kind==="day"?0:.26+.08*Math.sin(t*Math.PI*2));return;}
    if(species==="bird"){
      const period=kind==="hop"?.72:kind==="call"||kind==="reply"?1.10:kind==="flight"||kind==="takeoff"||kind==="land"?1.65:kind==="hang"?1.85:kind==="stretch"?2.45:kind==="rummage"?3.7:kind==="foodEat"?1.15:kind==="foodInspect"?1.2:kind==="foodSatisfied"?1.6:kind==="wake"?2.1:2.6,cycle=(preview.elapsed%period)/period;
      const m=clamp((cycle-.10)/.80,0,1);preview.pose(kind,cycle,m,preview.elapsed);
      preview.mesh.rotation.x=kind==="hang"?hangPhase(cycle):0;
      preview.mesh.position.y=-.32+(kind==="hang"?.22*Math.sin(hangPhase(cycle)/2):kind==="hop"?.18*Math.sin(m*Math.PI):kind==="flight"?.52*Math.sin(m*Math.PI):kind==="takeoff"?.53*smooth(m):kind==="land"?.53*(1-smooth(m)):0);
      return;
    }
    const period=kind==="snap"?.86:kind==="hop"?1.3:kind==="swim"?1.0:kind==="croak"?2.3:kind==="escape"?.92:kind==="bound"?.48:3;
    const cycle=(preview.elapsed%period)/period,pose=kind==="escape"?"hop":kind;
    const moving=["hop","bound"].includes(pose),motion=kind==="swim"?cycle*2:clamp((cycle-(pose==="bound"?.09:.16))/(pose==="bound"?.81:.66),0,1);
    preview.pose(pose,cycle,motion,preview.elapsed);
    preview.mesh.position.y=-.32+(moving?4*motion*(1-motion)*(species==="rabbit"?.22:.45):0);
  }
  return {update,study,contacts,metrics:()=>({nests:nests.metrics(),resident:models.size,visible:[...models.values()].filter(r=>r.mesh.isEnabled()).length})};
}
