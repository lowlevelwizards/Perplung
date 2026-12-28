import {canUseHands} from "../game/items.js";
import { thumbstickStrength,thumbstickTravel,thumbstickDeadZone } from "./thumbstick.js";
import { bindVitality } from "./vitality.js";
import { createWalkController, walkDefaults } from "../character/walk.js";
import { planHandTraversal,isHandTraversal,isTraversing,ropeTangent } from "../game/motor.js";
import { traversalPreview } from "../game/traversal-preview.js";
import { canQueueTraversalJump } from "../game/mantle.js";
import { movementMode } from "../game/world.js";
import { bindPickups } from "./pickups.js";
import { ropeContactAt } from "../game/rope.js";
import { clamp } from "../math.js";

// Resolve input against the visible cable tangent in screen space. A
// near-vertical rope therefore stays up/down, a horizontal line rotates
// with the camera, and the perpendicular control pumps the loose tail.
export function ropeScreenDrive(a,nx,ny,strength,forward,right,beta,keyboard=false){
  const {plan,progress}=a,t=ropeTangent(a),
    lo=ropeContactAt(plan,Math.max(0,progress-.28)).grip,
    hi=ropeContactAt(plan,Math.min(plan.length,progress+.28)).grip,
    dx=hi.x-lo.x,dy=hi.y-lo.y,dz=hi.z-lo.z,
    project=(x,y,z)=>({x:x*right.x+z*right.z,y:-(x*forward.x+z*forward.z)*Math.cos(beta)-y*Math.sin(beta)});
  let screen=project(dx,dy,dz),n=Math.hypot(screen.x,screen.y);
  if(n<.035){screen=project(t.x,0,t.z);n=Math.hypot(screen.x,screen.y);}
  if(n<.035){screen={x:0,y:-(a.uphill??1)};n=1;}
  const sx=screen.x/n,sy=screen.y/n,mag=Math.max(.001,Math.hypot(nx,ny)),
    along=clamp((nx*sx+ny*sy)/mag,-1,1)*strength,
    cross=clamp((-nx*sy+ny*sx)/mag,-1,1);
  if(a.swing){
    const sw=a.swing,axis=project(sw.x,0,sw.z),
      orient=axis.x*(-sy)+axis.y*sx>=0?1:-1,
      pump=cross*strength*orient;
    return {x:t.x*along+(sw.driveX??sw.x)*pump,z:t.z*along+(sw.driveZ??sw.z)*pump};
  }
  if(plan.freeEnd&&a.phase==="wall"&&Math.abs(cross)>.84&&Math.abs(along)<.30){
    const side=cross*(keyboard?1:strength);return {x:-t.z*side,z:t.x*side};
  }
  return {x:t.x*along,z:t.z*along};
}


// Touch/keyboard only describe a camera-relative desired direction.
// The locomotion controller alone owns step placement and the character root.
export function bindMovement(viewport,character,poseWorkbench,assets,firepit,surfaceEffects,client,foodEffects){
  const B=BABYLON,{camera}=viewport,walk=createWalkController(character,(point,heading,speed,supportId,landing)=>surfaceEffects?.footfall(point,heading,speed,supportId,landing),null,viewport.colliders,null,(point,heading,speed,profile)=>surfaceEffects?.slopeContact(point,heading,speed,profile));
  const byId=id=>document.getElementById(id);
  const stick=byId("move-stick"),knob=byId("move-knob"),panel=byId("walk-controls"),preview=byId("walk-preview");
  const inputs=[...panel.querySelectorAll("input")],keys=new Set();
  const previewPace=byId("preview-pace"),paceLabel=byId("walk-pace");
  let lastPace="Idle",shift=false;
  let pointer=null,x=0,y=0,travel=1,active=false,outdoors=false,previewing=false,jumpId=0,cameraHeight=0;
  const restButton=byId("rest-button"),vitality=bindVitality(viewport,character,client);
  const jumpButton=byId("jump-button"),jumpIcon=jumpButton.querySelector("path"),jumpPath=jumpIcon.getAttribute("d");
  let cueAge=1,mantleCue=null,cueKey="";
  const options={...walkDefaults};
  const preset=byId("traversal-preset"),scrub=byId("traversal-time"),timeValue=byId("traversal-time-value");
  let clip=[],previewActive=false,shownFrame=-1;const clipCache=new Map();
  function showTraversal(){
    if(!previewActive||!clip.length)return;
    const frame=Math.round(Number(scrub.value)/1000*(clip.length-1));
    // A large or backward seek only needs the preceding response window.
    // Contacts are sampled exactly; the upper-body response warms up over
    // the prior quarter-second, without replaying the entire IK sequence.
    if(frame<shownFrame||shownFrame<0||frame-shownFrame>16){
      const first=Math.max(0,frame-16),start=clip[first];
      character.root.position.set(start.position.x,start.position.y,start.position.z);character.root.rotation.y=start.yaw;
      walk.reset();shownFrame=first-1;
    }
    for(let i=shownFrame+1;i<=frame;i++)walk.present(structuredClone(clip[i]),1/60,null);
    shownFrame=frame;
    const root=character.root.position;camera.target.set(root.x,root.y+.63,root.z);
    viewport.moveReferenceShadow(root);poseWorkbench.updateWalkOverlay();
    timeValue.textContent=(frame/60).toFixed(2)+" s";
  }
  function changeTraversal(){
    if(!previewActive)return;
    const key=preset.value;
    if(!clipCache.has(key))clipCache.set(key,traversalPreview(key,viewport.colliders,viewport.referenceSpot));
    clip=clipCache.get(key);shownFrame=-1;scrub.value=0;scrub.disabled=!clip.length;
    if(!clip.length){timeValue.textContent="No matching surface";return;}
    showTraversal();
  }
  preset.addEventListener("change",changeTraversal);scrub.addEventListener("input",showTraversal);
  function setTraversalPreview(on){
    if(previewActive===on){if(on){shownFrame=-1;showTraversal();}return;}
    previewActive=on;
    if(on){
      walk.setTerrain(viewport.surfaceAt);walk.setCarrying(null);changeTraversal();
    }else{shownFrame=-1;clip=[];}
  }
  const zero=B.Vector3.Zero(),drive=new B.Vector3(),forward=new B.Vector3(),right=new B.Vector3();
  function setStick(nx,ny){
    const length=Math.hypot(nx,ny),scale=length>1?1/length:1;
    x=nx*scale;y=ny*scale;
    knob.style.transform=`translate(${x*travel}px,${y*travel}px)`;
  }
  function readPointer(e){
    const r=stick.getBoundingClientRect();
    travel=thumbstickTravel(Math.min(r.width,r.height),knob.offsetWidth);
    setStick((e.clientX-r.left-r.width/2)/travel,(e.clientY-r.top-r.height/2)/travel);
  }
  function release(){pointer=null;setStick(0,0);keys.clear();shift=false;client.stop();}
  const pickups=bindPickups(viewport,character,walk,release,assets,firepit,surfaceEffects,client,foodEffects,requestJump);
  const restBlocked=()=>{const p=client.player();return !!p.equipped||!canUseHands(client.world(),p,2)||pickups.busy()||isTraversing(client.motion());};
  function requestRest(){if(!active||!outdoors||restBlocked())return;release();client.command({type:"rest"});}
  restButton.addEventListener("click",requestRest);
  const jumpBlocked=()=>!movementMode(client.world(),client.player()).jumpAllowed||pickups.jumpBlocked()||!canQueueTraversalJump(client.motion().traversal);
  function requestJump(){
    if(!active||!outdoors||jumpBlocked())return;
    pickups.interruptApproach(true);
    jumpId=Math.max(jumpId,client.motion().lastJumpId??0)+1;
  }
  jumpButton.addEventListener("pointerdown",e=>{e.preventDefault();requestJump();});
  jumpButton.addEventListener("click",e=>{if(e.detail===0)requestJump();});
  stick.addEventListener("pointerdown",e=>{
    if(pointer!==null||!active||!outdoors)return;
    pickups.interruptApproach();
    e.preventDefault();pointer=e.pointerId;stick.setPointerCapture(pointer);readPointer(e);
  });
  stick.addEventListener("pointermove",e=>{if(e.pointerId===pointer)readPointer(e);});
  for(const event of ["pointerup","pointercancel","lostpointercapture"])
    stick.addEventListener(event,e=>{if(e.pointerId===pointer)release();});
  const mapping={KeyW:[0,-1],ArrowUp:[0,-1],KeyS:[0,1],ArrowDown:[0,1],KeyA:[-1,0],ArrowLeft:[-1,0],KeyD:[1,0],ArrowRight:[1,0]};
  window.addEventListener("keydown",e=>{
    shift=e.shiftKey;
    const editing=e.target.isContentEditable||["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName);
    if(e.code==="KeyR"&&active&&outdoors&&!editing&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      e.preventDefault();if(!e.repeat)requestRest();return;
    }
    if(e.code==="Space"&&active&&outdoors&&!editing&&e.target.tagName!=="BUTTON"){
      e.preventDefault();if(!e.repeat)requestJump();return;
    }
    if(!active||!outdoors||!mapping[e.code]||editing||e.target.tagName==="BUTTON")return;
    e.preventDefault();pickups.interruptApproach();keys.add(e.code);
  });
  window.addEventListener("keyup",e=>{keys.delete(e.code);shift=e.shiftKey;});
  window.addEventListener("blur",release);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)release();});
  for(const input of inputs) input.addEventListener("input",()=>{
    options[input.dataset.walk]=Number(input.value)/100;
    walk.configure(options);
    byId(input.id+"-value").textContent=input.dataset.walk==="speed"?options.speed.toFixed(2)+" m/s":input.value+" cm";
  });
  function setPreview(on){
    previewing=on;preview.setAttribute("aria-pressed",String(on));preview.textContent=on?"Stop preview":"Walk preview";
  }
  preview.addEventListener("click",()=>setPreview(!previewing));
  function setActive(enabled,external,reset=false){
    walk.setTerrain(enabled&&external?viewport.surfaceAt:null);
    walk.bindAuthority(enabled&&external?client:null);
    if(active!==enabled||outdoors!==external||reset){
      pickups.cancel(false);release();setPreview(false);
      if(enabled)walk.reset();
    }
    active=enabled;outdoors=external;
    if(active&&outdoors){character.root.position.x=client.motion().position.x;character.root.position.z=client.motion().position.z;character.root.position.y=client.motion().position.y;character.root.rotation.y=client.motion().yaw;}
    pickups.setActive(active&&outdoors);surfaceEffects?.setActive(active&&outdoors);if(!active||!outdoors)foodEffects?.clear();
    cameraHeight=character.root.position.y; jumpId=client.motion().lastJumpId??0;
    const touchControls=active&&outdoors&&!viewport.desktop;
    jumpButton.hidden=restButton.hidden=stick.hidden=!touchControls;
    panel.hidden=!active||(client.online&&outdoors);preview.hidden=outdoors;byId("preview-pace-control").hidden=outdoors;
  }
  function reset(){
    if(previewActive){scrub.value=0;shownFrame=-1;showTraversal();return;}
    pickups.cancel(false);release();setPreview(false);if(active)walk.reset();
  }
  function update(dt){
    if(!active){client.stop();return;}
    let direction=zero;
    if(outdoors){
      let nx=x,ny=y;
      for(const k of keys){nx+=mapping[k][0];ny+=mapping[k][1];}
      const magnitude=Math.hypot(nx,ny);
      if(magnitude>(pointer!==null?thumbstickDeadZone:.10)){
        const strength=pointer!==null?thumbstickStrength(magnitude):shift?1:.44;
        camera.target.subtractToRef(camera.position,forward);forward.y=0;forward.normalize();
        B.Vector3.CrossToRef(B.Axis.Y,forward,right);
        right.scaleToRef(nx/magnitude*strength,drive);forward.scaleAndAddToRef(-ny/magnitude*strength,drive);
        const traversal=client.motion().traversal;
        if(traversal?.kind==="rope"){
          const d=ropeScreenDrive(traversal,nx,ny,strength,forward,right,camera.beta,pointer===null);
          drive.set(d.x,0,d.z);
        }
        direction=drive;
      }
    }else if(previewing){
      const yaw=character.root.rotation.y;
      direction=new B.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)).scale(Number(previewPace.value));
    }
    if(!outdoors)client.stop();
    walk.setVitality(outdoors?client.player().vitality:null);
    pickups.beforePose();
    const beforeX=character.root.position.x,beforeY=character.root.position.y,beforeZ=character.root.position.z;
    if(pickups.busy()?pickups.advance(dt,direction):walk.update(dt,direction,false,jumpId)){
      const dx=character.root.position.x-beforeX,dy=character.root.position.y-beforeY,dz=character.root.position.z-beforeZ;
      camera.target.x+=dx;camera.target.z+=dz;
      if(outdoors){
        const m=client.motion(),sliding=!!m.traversal?.slopeSlide,target=m.traversal?.kind==="air"&&!sliding?viewport.cameraSupportHeight(m.position):m.position.y;
        const next=cameraHeight+(target-cameraHeight)*(1-Math.exp(-dt*(sliding?24:10)));camera.target.y+=next-cameraHeight;cameraHeight=next;
      }else camera.target.y+=dy;
      if(dx||dy||dz)viewport.moveReferenceShadow(character.root.position);
      poseWorkbench.updateWalkOverlay();
    }
    pickups.update(dt);
    // These cues are exclusively for the touch controls; keyboard actions
    // use the same authority without probing a hidden icon every tick.
    if(!viewport.desktop){
      const player=client.player(),restDisabled=restBlocked();
      if(restButton.disabled!==restDisabled)restButton.disabled=restDisabled;
      const resting=String(!!player.resting);if(restButton.getAttribute("aria-pressed")!==resting)restButton.setAttribute("aria-pressed",resting);
      const blocked=jumpBlocked();
      if(jumpButton.disabled!==blocked)jumpButton.disabled=blocked;
      cueAge+=dt;
      if(outdoors&&cueAge>=.12){
        cueAge=0;
        const m=client.motion(),key=[blocked,m.position.x,m.position.y,m.position.z,m.yaw,direction.x,direction.z,m.supportId,m.traversal?.kind,m.step?.lowStep?.kind].map(v=>typeof v==="number"?Math.round(v*24):v).join("|");
        const next=key===cueKey?mantleCue:blocked?null:m.traversal?.kind==="rope"?"release":isHandTraversal(m.traversal)?null:planHandTraversal(m,direction,viewport.colliders)?.kind??null;
        cueKey=key;
        if(next!==mantleCue){
          mantleCue=next;jumpButton.setAttribute("aria-label",next==="release"?"Release rope":next==="climb"?"Climb":next?"Mantle":"Jump");
          jumpIcon.setAttribute("d",next==="release"?"M16 5v20m-8-8 8 8 8-8":next==="climb"?"M5 27h7V19h7V11h8M11 10l6-6 6 6M17 4v10":next?"M5 26h10V15h12M11 12l6-6 6 6M17 6v13":jumpPath);
        }
      }
    }
    const gait=pickups.busy()?"Picking up":walk.paceName();if(gait!==lastPace){lastPace=gait;paceLabel.textContent=gait;}
  }
  function present(){
    const dt=Math.min(.05,viewport.engine.getDeltaTime()/1000);
    vitality.update(dt,active&&outdoors);
    if(!active||!outdoors)return;
    if(!client.presentation){pickups.presentStaff(dt);return;}
    const pose=client.presentation();if(!pose){pickups.presentStaff(dt);return;}
    const r=character.root,dx=pose.x-r.position.x,dz=pose.z-r.position.z,newY=pose.y??client.motion().position.y,dy=newY-r.position.y;
    r.position.x=pose.x;r.position.z=pose.z;r.position.y=newY;r.rotation.y=pose.yaw;
    if(dx||dy||dz){camera.target.x+=dx;camera.target.z+=dz;viewport.moveReferenceShadow(r.position);}
    pickups.presentStaff(dt);
  }
  return {setActive,update,reset,present,presentRopes:pickups.presentRopes,setTraversalPreview};
}
