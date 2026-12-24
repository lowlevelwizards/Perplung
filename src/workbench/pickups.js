import { createPickupAction } from "../character/pickup.js";
import { gripRotation, setGripScale } from "../character/held.js";

const icons={
  stick:'<svg viewBox="0 0 40 40"><path d="M9 33 30 9M17 24 10 13M25 15 34 17" fill="none" stroke="#C17B4A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 30 28 11" stroke="#E8B17D" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stone:'<svg viewBox="0 0 40 40"><path d="m5 26 5-14 15-5 11 11-4 13-18 4z" fill="currentColor"/><path d="m10 12 15-5 11 11-22 4z" fill="#ffffff" opacity=".24"/><path d="m5 26 9-4 18 9-18 4z" fill="#000000" opacity=".16"/></svg>',
  mushroom:'<svg viewBox="0 0 40 40"><path d="M17 19h7l3 14-7 3-7-3z" fill="#EBD8BE"/><path d="M5 19C5 4 35 3 35 19l-5 5H10z" fill="#D98B7D"/><path d="M9 16c2-6 9-8 14-7" fill="none" stroke="#ECA59A" stroke-width="3" stroke-linecap="round"/></svg>'
};
const title=kind=>kind[0].toUpperCase()+kind.slice(1);
export function bindPickups(viewport,character,walk,release,assets,firepit){
  const B=BABYLON,{scene}=viewport,root=character.root,slots=Array(4).fill(null);
  const hotbar=document.getElementById("hotbar"),button=document.getElementById("pickup-button");
  const buttons=[...hotbar.querySelectorAll("button")],feedback=document.getElementById("pickup-feedback");
  let selected=0,enabled=false,candidate=null,pending=null,action=null,held=null,check=0,feedbackTime=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,popTime=0,toss=null,drag=null,suppressClick=false;
  const ghost=document.getElementById("drop-ghost");
  const range=.64,approachRange=4.5;
  const marker=B.MeshBuilder.CreateTorus("pickup contact",{diameter:.66,thickness:.018,tessellation:28},scene);
  const material=new B.StandardMaterial("pickup contact tint",scene);material.emissiveColor=new B.Color3(.98,.91,.62);
  material.disableLighting=true;marker.material=material;marker.isPickable=false;marker.setEnabled(false);
  function renderSlots(){
    buttons.forEach((slot,i)=>{
      const item=slots[i];
      slot.setAttribute("aria-pressed",String(i===selected));
      slot.setAttribute("aria-label",`Slot ${i+1}: ${item?title(item.kind):"Empty"}${i===selected&&equipWanted&&item?", equipped":""}`);
      slot.querySelector(".slot-icon").innerHTML=item?icons[item.kind]:"";
      slot.querySelector(".slot-icon").style.color=item?.color||"#99948b";
      slot.classList.toggle("occupied",!!item);
      slot.classList.toggle("equipped",i===selected&&equipWanted&&!!item);
    });
  }
  function selectSlot(i){
    if(pending||toss)return;
    equipWanted=i===selected&&equipWanted?false:!!slots[i];
    selected=i;renderSlots();syncEquip();
  }
  function clearDrag(){
    if(drag){clearTimeout(drag.timer);buttons[drag.index].classList.remove("dragging");drag=null;}
    ghost.hidden=true;firepit.setHover(false);
  }
  function startDrag(e,i){
    if(!enabled||pending||toss||!slots[i]||drag)return;
    drag={index:i,pointer:e.pointerId,x:e.clientX,y:e.clientY,started:performance.now(),held:false};
    buttons[i].setPointerCapture(e.pointerId);
    drag.timer=setTimeout(()=>{
      if(!drag)return;drag.held=true;buttons[i].classList.add("dragging");
    },220);
  }
  function moveDrag(e){
    if(!drag||drag.pointer!==e.pointerId)return;
    const d=Math.hypot(e.clientX-drag.x,e.clientY-drag.y);
    if(drag.held&&d>12){
      const item=slots[drag.index];
      ghost.innerHTML=icons[item.kind];ghost.style.color=item.color||"#99948b";
      ghost.hidden=false;ghost.style.left=e.clientX+"px";ghost.style.top=e.clientY+"px";
      firepit.setHover(item.kind==="stick"&&firepit.hit(e.clientX,e.clientY));
    }
  }
  function endDrag(e,canceled=false){
    if(!drag||drag.pointer!==e.pointerId)return;
    const current=drag,rect=hotbar.getBoundingClientRect(),dx=e.clientX-current.x,dy=e.clientY-current.y;
    const outside=e.clientX<rect.left-8||e.clientX>rect.right+8||e.clientY<rect.top-8||e.clientY>rect.bottom+8;
    const held=current.held||performance.now()-current.started>=220;
    clearDrag();
    if(held||canceled){
      suppressClick=true;setTimeout(()=>{suppressClick=false;},400);
      if(!canceled&&outside&&Math.hypot(dx,dy)>28)drop(current.index,dx,dy,e.clientX,e.clientY);
    }
  }
  buttons.forEach((slot,i)=>{
    slot.addEventListener("click",()=>{if(suppressClick){suppressClick=false;return;}selectSlot(i);});
    slot.addEventListener("contextmenu",e=>e.preventDefault());
    slot.addEventListener("pointerdown",e=>startDrag(e,i));
    slot.addEventListener("pointermove",moveDrag);
    slot.addEventListener("pointerup",e=>endDrag(e));
    slot.addEventListener("pointercancel",e=>endDrag(e,true));
    slot.addEventListener("lostpointercapture",e=>{if(drag?.pointer===e.pointerId)endDrag(e,true);});
  });
  function emptySlot(){return slots[selected]===null?selected:slots.indexOf(null);}
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  function flash(message){feedback.textContent=message;feedback.hidden=false;feedbackTime=1.6;}
  function setCandidate(item){
    candidate=item;marker.setEnabled(!!item&&enabled&&!pending);
    button.hidden=!item||!enabled;
    button.disabled=emptySlot()<0||!!pending||!!toss;
    button.textContent=toss?"Dropping…":pending?"Picking up…":emptySlot()<0?"Hotbar full":item?`Pick up ${title(item.kind).toLowerCase()}`:"Pick up";
    if(item){marker.position.set(item.x,item.surface+.014,item.z);}
  }
  function refresh(){
    let nearest=null,best=range;
    for(const item of viewport.getCollectibles()){
      if(!item.active)continue;
      const d=distance(item);if(d<best){best=d;nearest=item;}
    }
    if(nearest!==candidate)setCandidate(nearest);

  }
  function begin(item=null){
    if(!enabled||pending||toss)return;
    if(!item){refresh();item=candidate;}
    const slot=emptySlot();
    if(slot<0){flash("Hotbar full");return;}
    if(!item?.active)return;
    const d=distance(item);
    if(d>approachRange){flash("Move closer");return;}
    pending={item,slot,phase:d>range?"approach":"stop",grabbed:false};
    release();clearEquipped();setCandidate(item);
  }
  button.addEventListener("click",()=>begin());
  viewport.onTap((x,y)=>{
    if(!enabled||toss||pending)return false;
    const item=viewport.pickCollectible(x,y);
    if(!item)return false;
    begin(item);return true;
  });
  firepit.onInteract((x,y)=>{
    if(!enabled)return false;
    if(pending||toss)return true;
    if(equipWanted&&slots[selected]?.kind==="stick"){
      drop(selected,0,0,x,y,true);return true;
    }
    return false;
  });
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  // Both pickup and equipped views share the same real asset and hand socket.
  function makeHandModel(item,side,name){
    const mesh=assets[item.kind].mesh.clone(name,null,true);
    mesh.parent=character.sockets["hand"+side];
    mesh.rotationQuaternion=gripRotation(B,item.kind,side);
    setGripScale(B,mesh,item);
    if(item.kind==="stone"&&item.color){
      mesh.material=mesh.material.clone(name+" tint");
      mesh.material.diffuseColor=B.Color3.FromHexString(item.color);
      mesh.metadata={privateMaterial:mesh.material};
    }
    mesh.isPickable=false;mesh.setEnabled(true);
    return mesh;
  }
  function disposeHand(mesh){
    if(!mesh)return;
    const privateMaterial=mesh.metadata?.privateMaterial;
    mesh.dispose();privateMaterial?.dispose();
  }
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){firepit.setHeldStick(false);disposeHand(equipped);equipped=null;equippedSlot=-1;walk.setCarrying(false);}
  function syncEquip(){
    const item=enabled&&!pending&&!toss&&equipWanted?slots[selected]:null;
    if(item&&equippedSlot===selected&&equipped)return;
    clearEquipped();
    if(!item)return;
    equipped=makeHandModel(item,"R","equipped item: "+item.kind);
    equippedSlot=selected;popTime=0;
    setGripScale(B,equipped,item,.12);
    walk.setCarrying(item.kind);firepit.setHeldStick(item.kind==="stick");
    const slot=buttons[selected];slot.classList.remove("equipping");
    void slot.offsetWidth;slot.classList.add("equipping");
  }
  function cancel(message,resetRig=true){
    clearHeld();pending=null;action=null;if(resetRig)walk.reset();
    if(message)flash(message);setCandidate(null);refresh();syncEquip();
  }
  function setActive(on){
    if(enabled===on)return;
    enabled=on;hotbar.hidden=!on;
    if(!on){clearDrag();finishDrop();clearHeld();clearEquipped();pending=null;action=null;candidate=null;marker.setEnabled(false);button.hidden=true;feedback.hidden=true;}
    else {candidate=null;refresh();syncEquip();}
  }
  function grab(side){
    const {item,slot}=pending;
    if(slots[slot]||!viewport.takeCollectible(item))return;
    slots[slot]={kind:item.kind,color:item.color?.toHexString(),scale:[...item.scale],record:item};
    selected=slot;equipWanted=true;pending.grabbed=true;renderSlots();
    held=makeHandModel(slots[slot],side,"pickup in hand");
    flash(title(item.kind)+" collected");marker.setEnabled(false);
  }
  function drop(index,dx,dy,screenX,screenY,feed=false){
    const item=slots[index];
    if(!enabled||pending||toss||!item||item.record.active)return;
    const camera=viewport.camera,forward=camera.target.subtract(camera.position);forward.y=0;forward.normalize();
    const right=B.Vector3.Cross(B.Axis.Y,forward);
    const direction=right.scale(dx).add(forward.scale(-dy)).normalize();
    if(feed)direction.set(-root.position.x,0,-root.position.z).normalize();
    if(!feed&&direction.lengthSquared()<.001)return;
    const reach=.75+Math.min(.45,Math.hypot(dx,dy)/300);
    let x=root.position.x+direction.x*reach,z=root.position.z+direction.z*reach;
    const radius=firepit.campfire.radius+.13;
    const targeted=feed||firepit.hit(screenX,screenY);
    const intoPit=item.kind==="stick"&&(targeted||Math.hypot(x,z)<radius);
    let placement;
    if(intoPit){
      if(!firepit.near()){flash("Move closer to the firepit");return;}
      placement=firepit.campfire.nextFuel();
      if(!placement){flash("Firepit full · 5/5");return;}
    }else{
      const d=Math.hypot(x,z);
      if(d<radius){const a=d>.01?Math.atan2(z,x):Math.atan2(direction.z,direction.x);x=Math.cos(a)*radius;z=Math.sin(a)*radius;}
      placement=item.record.prepareDrop(x,z,Math.atan2(direction.x,direction.z));
    }
    let mesh;
    if(equipped&&equippedSlot===index){
      mesh=equipped;equipped=null;equippedSlot=-1;firepit.setHeldStick(false);setGripScale(B,mesh,item);
    }else{clearEquipped();mesh=makeHandModel(item,"R","dropping item");}
    mesh.name="dropping item: "+item.kind;
    toss={item,index,placement,mesh,time:0,released:false,intoPit};
    slots[index]=null;if(selected===index)equipWanted=false;
    renderSlots();walk.setCarrying(item.kind);walk.toss();setCandidate(candidate);
  }
  function releaseDrop(){
    const s=toss,world=s.mesh.computeWorldMatrix(true).clone();
    const scale=new B.Vector3(),startQ=new B.Quaternion(),start=new B.Vector3();
    world.decompose(scale,startQ,start);
    s.mesh.parent=null;s.mesh.position.copyFrom(start);s.mesh.rotationQuaternion=startQ.clone();
    const startScale=scale.clone();s.mesh.scaling.copyFrom(startScale);
    const endQ=new B.Quaternion(),end=new B.Vector3(),endScale=new B.Vector3();
    s.placement.matrix.decompose(endScale,endQ,end);
    Object.assign(s,{released:true,start,startQ,startScale,end,endQ,endScale});
    walk.setCarrying(false);
  }
  function finishDrop(){
    if(!toss)return;
    const s=toss;toss=null;
    // Even if the player changes view mid-toss, the world receives the same item.
    const dropped=s.intoPit?firepit.campfire.addFuel(s.placement):viewport.dropCollectible(s.item.record,s.placement);
    if(!dropped){slots[s.index]=s.item;renderSlots();}
    disposeHand(s.mesh);setCandidate(null);
    if(enabled){refresh();syncEquip();flash(dropped?s.intoPit?(firepit.campfire.fuelCount===3?"Fire ready · Tap to light":`Stick added · ${firepit.campfire.fuelCount}/5`):title(s.item.kind)+" dropped":"Could not drop item");}
  }
  function updateDrop(dt){
    if(!toss)return;
    const s=toss;s.time+=dt;
    if(!s.released&&s.time>=.12)releaseDrop();
    if(!s.released)return;
    const t=Math.min(1,(s.time-.12)/.48);
    s.mesh.position.copyFrom(B.Vector3.Lerp(s.start,s.end,t));
    s.mesh.position.y+=.24*4*t*(1-t);
    s.mesh.scaling.copyFrom(B.Vector3.Lerp(s.startScale,s.endScale,t));
    const tumble=B.Quaternion.RotationAxis(B.Axis.Z,2*Math.PI*t);
    s.mesh.rotationQuaternion=B.Quaternion.Slerp(s.startQ,s.endQ,t).multiply(tumble);
    if(t>=1)finishDrop();
  }
  function advance(dt){
    if(!pending)return false;
    const item=pending.item;
    if(action){
      if(action.update(dt))cancel(pending.grabbed?null:"Move a little closer");
      return true;
    }
    if(!item.active&&!pending.grabbed){cancel("Item no longer available",false);return true;}
    if(pending.phase==="approach"){
      const d=distance(item);
      if(d<=range-.06){pending.phase="stop";walk.update(dt,B.Vector3.Zero());}
      else walk.update(dt,new B.Vector3(item.x-root.position.x,0,item.z-root.position.z).normalize().scale(.44));
      return true;
    }
    if(pending.phase==="stop"){
      walk.update(dt,B.Vector3.Zero());
      if(!walk.contacts().walking)pending.phase=distance(item)>range?"approach":"face";
      return true;
    }
    if(distance(item)>range+.015||!item.active){cancel("Move closer");return true;}
    const direction=new B.Vector3(item.x-root.position.x,0,item.z-root.position.z);
    const delta=Math.atan2(Math.sin(Math.atan2(-direction.x,-direction.z)-root.rotation.y),Math.cos(Math.atan2(-direction.x,-direction.z)-root.rotation.y));
    if(direction.length()>.045&&(Math.abs(delta)>.085||walk.contacts().walking)){
      walk.update(dt,direction.normalize().scale(.22),true);
      return true;
    }
    action=createPickupAction(character,item,grab);
    return true;
  }
  function update(dt){
    if(!enabled)return;
    updateDrop(dt);
    if(feedbackTime>0){feedbackTime-=dt;if(feedbackTime<=0)feedback.hidden=true;}
    if(equipped&&popTime<.22){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      setGripScale(B,equipped,slots[equippedSlot],scale);
    }
    if(!pending&&!toss){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  renderSlots();
  return {setActive,advance,update,cancel:(resetRig=true)=>{clearDrag();finishDrop();if(pending)cancel(null,resetRig);},interruptApproach:()=>{if(pending&&!action)cancel(null,false);},busy:()=>!!pending};
}
