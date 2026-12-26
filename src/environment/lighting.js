import { daySettings,worldHour,wrapHour } from "../game/day-clock.js";
import { sampleDay } from "./day-palette.js";
import { createSky } from "./sky.js";
import { distanceToBounds } from "./streaming/lod.js";

// Single presentation owner for global lighting. The world clock is a
// pure function of authoritative ticks; preview scrubbing is local only.
export function createLighting(scene,seed,camera=null,quality=null){
  const B=BABYLON,fill=new B.HemisphericLight("fill",B.Vector3.Up(),scene),
    key=new B.DirectionalLight("key",new B.Vector3(-1,-2,-1),scene),sky=createSky(scene,seed);
  const neutral=B.Color3.White(),dark=B.Color3.Black(),characterBounce=B.Color3.FromHexString("#A8A8A8");
  const studioColor=new B.Color4(.20,.20,.20,1),baseSky=B.Color3.FromHexString("#7FD4E9");
  const contact=new Set(),characters=new Map(),frame=sampleDay(daySettings.startHour);
  const effectTint=new B.Color3(1,1,1);
  let active=false,study=false,tick=0,override=null,elapsed=0,tint=B.Color3.White(),dirty=true;
  // High-only presentation. A single local directional shadow atlas and
  // one inexpensive color pass; no new per-object lights, SSAO or bloom.
  const casters=new Set();
  let rich=false,shadow=null,grade=null,shadowScan=0;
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
    rich=wanted;dirty=true;shadowScan=0;
    if(!rich){shadow?.dispose();shadow=null;grade?.dispose(camera);grade=null;return;}
    key.shadowFrustumSize=38;key.autoUpdateExtends=false;key.autoCalcShadowZBounds=false;
    key.shadowMinZ=1;key.shadowMaxZ=80;
    shadow=new B.ShadowGenerator(1024,key);
    shadow.usePercentageCloserFiltering=true;shadow.filteringQuality=B.ShadowGenerator.QUALITY_MEDIUM;
    shadow.bias=.0018;shadow.normalBias=.045;shadow.setDarkness(.15);
    shadow.getShadowMap().refreshRate=2;
    // Operate on the already-rendered colors. This doesn't change the
    // color space of our custom sky/water shaders or workbench materials.
    B.Effect.ShadersStore.perplungOutdoorGradeFragmentShader=`
      precision highp float;
      varying vec2 vUV;
      uniform sampler2D textureSampler;
      uniform float gradeStrength;
      void main(){
        vec4 src=texture2D(textureSampler,vUV);
        vec3 c=src.rgb;
        float lum=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(lum),c,1.0-.16*gradeStrength);
        c+=((c-.5)*c*(1.0-c))*.42*gradeStrength;
        float edge=smoothstep(.32,.73,length(vUV-.5));
        c*=1.0-(.035+.065*edge)*gradeStrength;
        gl_FragColor=vec4(clamp(c,0.0,1.0),src.a);
      }`;
    grade=new B.PostProcess("woodland color finish","perplungOutdoorGrade",["gradeStrength"],null,1,camera,B.Texture.BILINEAR_SAMPLINGMODE,scene.getEngine());
    grade.samples=Math.min(2,scene.getEngine().getCaps().maxMSAASamples||1);
    grade.onApply=effect=>effect.setFloat("gradeStrength",.35+.65*frame.daylight);
  }
  function updateShadow(dt){
    if(!shadow)return;
    // Keep the small atlas centered on the player/camera target. The
    // bounded caster region includes nearby upstream branches.
    const x=Math.round(camera.target.x*2)*.5,z=Math.round(camera.target.z*2)*.5,y=Math.round(camera.target.y*2)*.5;
    const px=x-key.direction.x*34,py=y-key.direction.y*34,pz=z-key.direction.z*34;
    if(key.position.x!==px||key.position.y!==py||key.position.z!==pz)key.position.set(px,py,pz);
    shadowScan-=dt;if(shadowScan>0)return;shadowScan=.18;
    const list=shadow.getShadowMap().renderList;
    list.length=0;
    const point={x,y,z};
    for(const mesh of casters){
      if(mesh.isDisposed()||!mesh.isEnabled()||!mesh.isVisible||!mesh.getTotalVertices())continue;
      const bounds=mesh.getBoundingInfo().boundingBox;
      if(distanceToBounds(point,bounds,true)<24)list.push(mesh);
    }
  }
  function color(out,v){out.set(v[0],v[1],v[2]);}
  function styleCharacter(material,original){
    // Studio self-fill is not a source of illumination outdoors.
    if(active)material.emissiveColor.set(0,0,0);else material.emissiveColor.copyFrom(original);
  }
  function registerCharacter(character){
    const mats=new Set(character.meshes.map(m=>m.material));
    for(const m of character.meshes)registerShadowMesh(m,true);
    for(const m of mats)if(!characters.has(m)){
      const original=m.emissiveColor.clone();characters.set(m,original);styleCharacter(m,original);
      m.onDisposeObservable.addOnce(()=>characters.delete(m));
    }
  }
  function styleContact(m){
    if(active){color(m.emissiveColor,frame.contact);m.alpha=frame.contactStrength;}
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
    color(fill.diffuse,frame.fill);fill.specular.copyFrom(fill.diffuse);color(fill.groundColor,frame.bounce);fill.intensity=frame.fillStrength*(1-frame.daylight*(rich?.28:.08));
    if(rich)fill.groundColor.scaleInPlace(1-frame.daylight*.18);
    key.direction.set(-frame.direction[0],-frame.direction[1],-frame.direction[2]);key.intensity=frame.keyStrength*(1+frame.daylight*(rich?.19:.05));
    color(key.diffuse,frame.key);key.specular.copyFrom(key.diffuse);
    scene.fogColor.set(...frame.horizon);scene.fogStart=frame.fogStart;scene.fogEnd=frame.fogEnd;
    scene.clearColor.set(...frame.horizon,1);
    for(const m of contact)styleContact(m);
    // Match the ambient pigment of the world on unlit leaves and particles.
    // Normalized to the original morning, so daytime effects keep their identity.
    const ambient=frame.fill,brightness=frame.effectBrightness;
    effectTint.set(brightness*(.44+.56*ambient[0]/(228/255)),brightness*(.44+.56*ambient[1]/(240/255)),brightness*(.44+.56*ambient[2]));
    sky.update(frame,tick/daySettings.tickRate);
  }
  function setEnvironment(outdoors,characterStudy,skyColor){
    const changed=active!==outdoors||study!==characterStudy;active=outdoors;study=characterStudy;
    const c=B.Color3.FromHexString(skyColor);
    tint.set(c.r/baseSky.r,c.g/baseSky.g,c.b/baseSky.b);
    if(changed){
      sky.setEnabled(active);scene.fogMode=active?B.Scene.FOGMODE_LINEAR:B.Scene.FOGMODE_NONE;
      for(const [m,original] of characters)styleCharacter(m,original);
    }
    syncQuality();
    if(active)apply();
    else{
      scene.clearColor.copyFrom(studioColor);fill.intensity=.65;fill.diffuse.copyFrom(neutral);fill.specular.copyFrom(neutral);
      fill.groundColor.copyFrom(study?characterBounce:dark);
      key.direction.set(-1,-2,study?1:-1);key.intensity=.70;key.diffuse.copyFrom(neutral);key.specular.copyFrom(neutral);
      effectTint.set(1,1,1);for(const m of contact)styleContact(m);
    }
  }
  return {frame,effectTint,registerCharacter,registerContact,registerShadowMesh,setEnvironment,isOutdoor:()=>active,
    hour:()=>override??worldHour(tick),previewing:()=>override!==null,
    setPreview(hour){override=hour===null?null:wrapHour(hour);dirty=true;if(active)apply();},
    update(dt,worldTick){tick=worldTick;syncQuality();elapsed-=dt;if(active&&(dirty||elapsed<=0)){elapsed=.065;apply();}updateShadow(dt);}
  };
}
