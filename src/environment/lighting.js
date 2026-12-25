import { daySettings,worldHour,wrapHour } from "../game/day-clock.js";
import { sampleDay } from "./day-palette.js";
import { createSky } from "./sky.js";

// Single presentation owner for global lighting. The world clock is a
// pure function of authoritative ticks; preview scrubbing is local only.
export function createLighting(scene,seed){
  const B=BABYLON,fill=new B.HemisphericLight("fill",B.Vector3.Up(),scene),
    key=new B.DirectionalLight("key",new B.Vector3(-1,-2,-1),scene),sky=createSky(scene,seed);
  const neutral=B.Color3.White(),dark=B.Color3.Black(),characterBounce=B.Color3.FromHexString("#A8A8A8");
  const studioColor=new B.Color4(.20,.20,.20,1),baseSky=B.Color3.FromHexString("#7FD4E9");
  const contact=new Set(),characters=new Map(),frame=sampleDay(daySettings.startHour);
  const effectTint=new B.Color3(1,1,1);
  let active=false,study=false,tick=0,override=null,elapsed=0,tint=B.Color3.White(),dirty=true;
  function color(out,v){out.set(v[0],v[1],v[2]);}
  function styleCharacter(material,original){
    // Studio self-fill is not a source of illumination outdoors.
    if(active)material.emissiveColor.set(0,0,0);else material.emissiveColor.copyFrom(original);
  }
  function registerCharacter(character){
    const mats=new Set(character.meshes.map(m=>m.material));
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
    color(fill.diffuse,frame.fill);fill.specular.copyFrom(fill.diffuse);color(fill.groundColor,frame.bounce);fill.intensity=frame.fillStrength;
    key.direction.set(-frame.direction[0],-frame.direction[1],-frame.direction[2]);key.intensity=frame.keyStrength;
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
    if(active)apply();
    else{
      scene.clearColor.copyFrom(studioColor);fill.intensity=.65;fill.diffuse.copyFrom(neutral);fill.specular.copyFrom(neutral);
      fill.groundColor.copyFrom(study?characterBounce:dark);
      key.direction.set(-1,-2,study?1:-1);key.intensity=.70;key.diffuse.copyFrom(neutral);key.specular.copyFrom(neutral);
      effectTint.set(1,1,1);for(const m of contact)styleContact(m);
    }
  }
  return {frame,effectTint,registerCharacter,registerContact,setEnvironment,isOutdoor:()=>active,
    hour:()=>override??worldHour(tick),previewing:()=>override!==null,
    setPreview(hour){override=hour===null?null:wrapHour(hour);dirty=true;if(active)apply();},
    update(dt,worldTick){tick=worldTick;elapsed-=dt;if(active&&(dirty||elapsed<=0)){elapsed=.065;apply();}}
  };
}
