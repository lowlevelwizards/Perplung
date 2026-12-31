import {caveOrigin,caveFloor,hollowOrigin,hollowLength,hollowSection,hollowSpace,caveSpace} from "../game/spaces.js";
import { daySettings,worldHour,wrapHour } from "../game/day-clock.js";
import { sampleDay } from "./day-palette.js";
import { createSky } from "./sky.js";
import { createWoodlandShadow } from "./woodland-shadow.js";
import { distanceToBounds } from "./streaming/lod.js";

// A guard band keeps the local atlas still across ordinary walking.
// Recenter only after meaningful travel, not every half-meter of movement.
export function shadowFocus(target,previous){
  if(previous&&Math.hypot(target.x-previous.x,target.z-previous.z)<3.5&&Math.abs(target.y-previous.y)<1.5)return previous;
  return {x:Math.round(target.x*2)*.5||0,y:Math.round(target.y*2)*.5||0,z:Math.round(target.z*2)*.5||0};
}

// Single presentation owner for global lighting. The world clock is a
// pure function of authoritative ticks; preview scrubbing is local only.
export function createLighting(scene,seed,camera=null,quality=null,desktop=true,wind=null){
  const B=BABYLON,fill=new B.HemisphericLight("fill",B.Vector3.Up(),scene),
    key=new B.DirectionalLight("key",new B.Vector3(-1,-2,-1),scene),sky=createSky(scene,seed);
  // A localized mouth light: the room does not brighten when the viewer
  // walks toward the entrance. It is disabled in every other space.
  const mouthX=caveOrigin+13.6,entranceLight=new B.PointLight("cave daylight spill",new B.Vector3(mouthX,caveFloor(mouthX)+1.1,0),scene);
  entranceLight.range=5.8;entranceLight.specular.set(.10,.10,.08);entranceLight.setEnabled(false);
  const neutral=B.Color3.White(),dark=B.Color3.Black(),characterBounce=B.Color3.FromHexString("#A8A8A8");
  const studioColor=new B.Color4(.20,.20,.20,1),baseSky=B.Color3.FromHexString("#7FD4E9");
  const contact=new Set(),characters=new Map(),dayBounce=new Map(),frame=sampleDay(daySettings.startHour);
  const effectTint=new B.Color3(1,1,1);
  let active=false,study=false,cave=false,tick=0,override=null,elapsed=0,tint=B.Color3.White(),dirty=true;
  // High-only presentation. A single local directional shadow atlas and
  // one inexpensive color pass; no new per-object lights, SSAO or bloom.
  const casters=new Set();
  let rich=false,shadow=null,disposeDapple=null,grade=null,shadowScan=0,shadowCenter=null;
  const shadowDirection=new B.Vector3(Infinity,Infinity,Infinity);
  let shadowMembers=new Set();
  function registerShadowMesh(mesh,cast=true,receive=true){
    if(!mesh)return;
    mesh.receiveShadows=receive;
    if(!cast||casters.has(mesh))return;
    casters.add(mesh);mesh.onDisposeObservable.addOnce(()=>{casters.delete(mesh);shadowScan=0;});
    shadowScan=0;
  }
  function syncQuality(){
    const wanted=active&&!!camera&&quality?.name()==="high"&&scene.getEngine().webGLVersion>=2;
    if(wanted===rich)return;
    rich=wanted;dirty=true;shadowScan=0;shadowCenter=null;shadowDirection.set(Infinity,Infinity,Infinity);shadowMembers.clear();
    if(!rich){shadow?.dispose();shadow=null;disposeDapple?.();disposeDapple=null;grade?.dispose(camera);grade=null;return;}
    key.shadowFrustumSize=38;key.autoUpdateExtends=false;key.autoCalcShadowZBounds=false;
    key.shadowMinZ=1;key.shadowMaxZ=80;
    // A single atlas must sample the same skinned pose as the main pass.
    // Mobile trades a little resolution for temporal coherence: 512² each
    // frame is fewer atlas texels over two frames than 768² every other.
    const woodland=createWoodlandShadow(desktop?768:512,key,scene,seed,frame,wind);
    shadow=woodland.shadow;disposeDapple=woodland.dispose;
    shadow.usePercentageCloserFiltering=true;shadow.filteringQuality=B.ShadowGenerator.QUALITY_MEDIUM;
    shadow.bias=.0018;shadow.normalBias=.045;shadow.setDarkness(.15);
    shadow.getShadowMap().refreshRate=1;
    // Operate on the already-rendered colors. This doesn't change the
    // color space of our custom sky/water shaders or workbench materials.
    B.Effect.ShadersStore.perplungOutdoorGradeFragmentShader=`
      precision highp float;
      varying vec2 vUV;
      uniform sampler2D textureSampler;
      uniform float gradeStrength;
      uniform float goldenDay;
      void main(){
        vec4 src=texture2D(textureSampler,vUV);
        vec3 c=src.rgb;
        float lum=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(lum),c,1.0-.09*gradeStrength);
        c+=((c-.5)*c*(1.0-c))*.52*gradeStrength;
        // A soft highlight shoulder, not a global warm filter or bloom.
        float light=smoothstep(.40,.86,lum)*goldenDay;
        c+=(1.0-c)*vec3(.22,.145,.055)*light;
        float edge=smoothstep(.32,.73,length(vUV-.5));
        c*=1.0-(.018+.058*edge)*gradeStrength;
        gl_FragColor=vec4(clamp(c,0.0,1.0),src.a);
      }`;
    grade=new B.PostProcess("woodland color finish","perplungOutdoorGrade",["gradeStrength","goldenDay"],null,1,camera,B.Texture.BILINEAR_SAMPLINGMODE,scene.getEngine());
    grade.samples=Math.min(2,scene.getEngine().getCaps().maxMSAASamples||1);
    grade.onApply=effect=>{effect.setFloat("gradeStrength",.35+.65*frame.daylight);effect.setFloat("goldenDay",frame.daylight*Math.min(1,frame.keyStrength*1.5));};
  }
  // Use the same pass IDs/defines as the real draw, not a temporary
  // material clone or synthetic forceCompilation variant. Hidden staged
  // casters are absent from the atlas list, so explicitly check depth.
  function detailReady(mesh){
    const engine=scene.getEngine(),pass=engine.currentRenderPassId;
    try{
      engine.currentRenderPassId=camera.renderPassId;
      if(!mesh.isReady(true))return false;
      if(shadow&&casters.has(mesh)){
        const instances=engine.getCaps().instancedArrays&&mesh.hasThinInstances;
        for(const id of shadow.getShadowMap().renderPassIds){
          engine.currentRenderPassId=id;
          for(const sub of mesh.subMeshes)if(!shadow.isReady(sub,instances,sub.getMaterial()?.needAlphaBlendingForMesh(mesh)??false))return false;
        }
      }
      return true;
    }finally{engine.currentRenderPassId=pass;}
  }
  function detailChanged(mesh){if(casters.has(mesh))shadowScan=0;}
  function keepShadow(mesh){
    return !!shadow&&casters.has(mesh)&&distanceToBounds(shadowFocus(camera.target,shadowCenter),mesh.getBoundingInfo().boundingBox,true)<(shadowMembers.has(mesh)?27:24);
  }
  function updateShadow(dt){
    if(!shadow)return;
    const map=shadow.getShadowMap(),center=shadowFocus(camera.target,shadowCenter),recentered=center!==shadowCenter;
    const directionChanged=!key.direction.equals(shadowDirection);
    if(recentered||directionChanged){
      shadowCenter=center;shadowDirection.copyFrom(key.direction);
      key.position.set(center.x-key.direction.x*34,center.y-key.direction.y*34,center.z-key.direction.z*34);
    }
    shadowScan-=dt;if(!recentered&&shadowScan>0)return;shadowScan=.18;
    const next=new Set();
    for(const mesh of casters){
      if(mesh.isDisposed()||!mesh.isEnabled()||!mesh.isVisible||!mesh.getTotalVertices())continue;
      const bounds=mesh.getBoundingInfo().boundingBox;
      // Don't churn batches near the edge as the player changes direction.
      if(distanceToBounds(center,bounds,true)<(shadowMembers.has(mesh)?27:24))next.add(mesh);
    }
    if(next.size!==shadowMembers.size||[...next].some(m=>!shadowMembers.has(m))){
      // Replace only on actual membership changes. Never empty/repopulate
      // an observed render list each scan; that invalidates light variants.
      shadowMembers=next;map.renderList=[...next];
    }
  }
  function color(out,v){out.set(v[0],v[1],v[2]);}
  function styleCharacter(material,original){
    // Studio self-fill is not a source of illumination outdoors.
    if(active||cave)material.emissiveColor.set(0,0,0);else material.emissiveColor.copyFrom(original);
  }
  function registerCharacter(character){
    const mats=new Set(character.meshes.map(m=>m.material));
    for(const m of character.meshes)registerShadowMesh(m,true);
    for(const m of mats)if(!characters.has(m)){
      const original=m.emissiveColor.clone();characters.set(m,original);styleCharacter(m,original);
      m.onDisposeObservable.addOnce(()=>characters.delete(m));
    }
  }
  // A tiny material-local bounce retains pigment in deep daylight shade.
  // It follows the existing clock and is zero at night or in the studio.
  function styleDayBounce(material,tone){
    const d=active?frame.daylight:0;
    material.emissiveColor.set(tone[0]*d,tone[1]*d,tone[2]*d);
  }
  function registerDayBounce(material,tone){
    dayBounce.set(material,tone);styleDayBounce(material,tone);
    material.onDisposeObservable.addOnce(()=>dayBounce.delete(material));
  }
  function styleContact(m){
    if(active){
      color(m.emissiveColor,frame.contact);
      if(rich){const d=frame.daylight;m.emissiveColor.r*=1-.13*d;m.emissiveColor.b*=1+.27*d;}
      m.alpha=frame.contactStrength;
    }
    else{m.emissiveColor.set(.1372549,.2156863,.1843137);m.alpha=1;}
  }
  function registerContact(m){if(contact.has(m))return;contact.add(m);styleContact(m);m.onDisposeObservable.addOnce(()=>contact.delete(m));}
  function apply(){
    dirty=false;
    if(!active)return;
    sampleDay(override??worldHour(tick),frame);
    // Existing sky-color control is a gentle relative tint, not a separate
    // background that can diverge from atmospheric fog.
    for(const name of ["horizon","middle","zenith"]){const v=frame[name];v[0]=Math.min(1,v[0]*tint.r);v[1]=Math.min(1,v[1]*tint.g);v[2]=Math.min(1,v[2]*tint.b);}
    color(fill.diffuse,frame.fill);fill.specular.copyFrom(fill.diffuse);color(fill.groundColor,frame.bounce);fill.intensity=frame.fillStrength*(1-frame.daylight*(rich?.36:.18));
    if(rich){
      // Sunlit surfaces keep a touch of warm direct light. In shade only
      // the cooler skylight/bounce remains, rather than a gray multiplier.
      const d=frame.daylight;
      fill.diffuse.r*=1-.24*d;fill.diffuse.g*=1-.11*d;fill.diffuse.b*=1+.17*d;
      fill.specular.copyFrom(fill.diffuse);
      fill.groundColor.scaleInPlace(1-.12*d);
      fill.groundColor.r*=1-.16*d;fill.groundColor.b*=1+.24*d;
    }
    key.direction.set(-frame.direction[0],-frame.direction[1],-frame.direction[2]);key.intensity=frame.keyStrength*(1+frame.daylight*(rich?.49:.32));
    color(key.diffuse,frame.key);
    if(rich){key.diffuse.r*=1+.025*frame.daylight;key.diffuse.b*=1-.035*frame.daylight;}
    key.specular.copyFrom(key.diffuse);
    // Sunlit distance becomes pearly green-gold, while the sky retains
    // its authored colors and the nearby woodland stays crisp. At night
    // this blends exactly back to the existing cool fog.
    const haze=frame.daylight*Math.min(1,frame.keyStrength*1.5)*.57;
    scene.fogColor.set(frame.horizon[0]*(1-haze)+.90*haze,frame.horizon[1]*(1-haze)+.88*haze,frame.horizon[2]*(1-haze)+.65*haze);
    scene.fogStart=frame.fogStart*(1-haze*.85);scene.fogEnd=frame.fogEnd*(1-haze*.48);
    scene.clearColor.set(...frame.horizon,1);
    for(const m of contact)styleContact(m);
    for(const [m,tone] of dayBounce)styleDayBounce(m,tone);
    // Match the ambient pigment of the world on unlit leaves and particles.
    // Normalized to the original morning, so daytime effects keep their identity.
    const ambient=frame.fill,brightness=frame.effectBrightness;
    effectTint.set(brightness*(.44+.56*ambient[0]/(228/255)),brightness*(.44+.56*ambient[1]/(240/255)),brightness*(.44+.56*ambient[2]));
    sky.update(frame,tick/daySettings.tickRate);
  }
  function applyCave(){
    dirty=false;sampleDay(override??worldHour(tick),frame);
    const day=frame.daylight;
    // Cool readable ambient even without a torch. Daylight spills into the
    // entrance, but the warm local torch still provides real contrast below.
    scene.clearColor.set(.028,.036,.051,1);
    fill.intensity=.32;fill.diffuse.set(.65,.73,.96);
    fill.specular.set(.28,.32,.46);fill.groundColor.set(.27,.28,.39);
    key.direction.set(-.76,-.63,.13);key.intensity=.12;key.diffuse.set(.66,.75,.92);key.specular.set(.28,.26,.22);
    entranceLight.intensity=.82*day;entranceLight.diffuse.set(.95,.91,.75);
    if(cave===hollowSpace){
      fill.intensity=.34;fill.diffuse.set(.78,.83,.98);fill.groundColor.set(.31,.25,.39);
      key.diffuse.set(.83,.79,.94);scene.clearColor.set(.025,.026,.036,1);
      entranceLight.intensity=.69*day;entranceLight.diffuse.set(.94,.93,.84);
    }
    effectTint.set(.59,.66,.82);
    for(const m of contact){m.emissiveColor.set(.12,.13,.18);m.alpha=.75;}for(const [m,tone] of dayBounce)styleDayBounce(m,tone);
  }
  function setEnvironment(outdoors,characterStudy,skyColor,underground=false){
    const changed=active!==outdoors||study!==characterStudy||cave!==underground;active=outdoors;study=characterStudy;cave=underground;
    const c=B.Color3.FromHexString(skyColor);
    tint.set(c.r/baseSky.r,c.g/baseSky.g,c.b/baseSky.b);
    if(changed){
      sky.setEnabled(active);scene.fogMode=active?B.Scene.FOGMODE_LINEAR:B.Scene.FOGMODE_NONE;
      for(const [m,original] of characters)styleCharacter(m,original);
    }
    const root=cave===hollowSpace;entranceLight.position.set(root?hollowOrigin+hollowLength-.4:mouthX,root?hollowSection(hollowOrigin+hollowLength).y+1.1:caveFloor(mouthX)+1.1,0);
    entranceLight.setEnabled(!!cave);syncQuality();
    if(active)apply();
    else if(cave){applyCave();
    }else{
      scene.clearColor.copyFrom(studioColor);fill.intensity=.65;fill.diffuse.copyFrom(neutral);fill.specular.copyFrom(neutral);
      fill.groundColor.copyFrom(study?characterBounce:dark);
      key.direction.set(-1,-2,study?1:-1);key.intensity=.70;key.diffuse.copyFrom(neutral);key.specular.copyFrom(neutral);
      effectTint.set(1,1,1);for(const m of contact)styleContact(m);for(const [m,tone] of dayBounce)styleDayBounce(m,tone);
    }
  }
  return {frame,effectTint,registerCharacter,registerContact,registerDayBounce,registerShadowMesh,detailReady,detailChanged,keepShadow,updateShadow,setEnvironment,isOutdoor:()=>active,isWorld:()=>active||!!cave,
    hour:()=>override??worldHour(tick),previewing:()=>override!==null,
    setPreview(hour){override=hour===null?null:wrapHour(hour);dirty=true;if(active)apply();else if(cave)applyCave();},
    update(dt,worldTick,actor=null){tick=worldTick;syncQuality();
      // A single spotlight-sized spill serves the two hollow mouths. The
      // midpoint is beyond both attenuation ranges, so there is no visible
      // switch or fifth overlapping light displacing a carried torch.
      if(cave===hollowSpace&&actor){const x=actor.x<hollowOrigin+hollowLength/2?hollowOrigin+.4:hollowOrigin+hollowLength-.4;
        if(entranceLight.position.x!==x)entranceLight.position.set(x,hollowSection(x).y+1.1,0);}
      elapsed-=dt;if(cave){if(dirty||elapsed<=0){elapsed=.065;applyCave();}}else if(active&&(dirty||elapsed<=0)){elapsed=.065;if(dirty||frame.hour!==(override??worldHour(tick)))apply();else sky.drift(tick/daySettings.tickRate);}}
  };
}
