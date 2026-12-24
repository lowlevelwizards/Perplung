import { createPickupAction } from "../character/pickup.js";

const icons={
  stick:'<svg viewBox="0 0 40 40"><path d="M9 33 30 9M17 24 10 13M25 15 34 17" fill="none" stroke="#C17B4A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 30 28 11" stroke="#E8B17D" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stone:'<svg viewBox="0 0 40 40"><path d="m5 26 5-14 15-5 11 11-4 13-18 4z" fill="currentColor"/><path d="m10 12 15-5 11 11-22 4z" fill="#ffffff" opacity=".24"/><path d="m5 26 9-4 18 9-18 4z" fill="#000000" opacity=".16"/></svg>',
  mushroom:'<svg viewBox="0 0 40 40"><path d="M17 19h7l3 14-7 3-7-3z" fill="#EBD8BE"/><path d="M5 19C5 4 35 3 35 19l-5 5H10z" fill="#D98B7D"/><path d="M9 16c2-6 9-8 14-7" fill="none" stroke="#ECA59A" stroke-width="3" stroke-linecap="round"/></svg>'
};
const title=kind=>kind[0].toUpperCase()+kind.slice(1);
export function bindPickups(viewport,character,walk,release,assets){
  const B=BABYLON,{scene}=viewport,root=character.root,slots=Array(4).fill(null);
  const hotbar=document.getElementById("hotbar"),button=document.getElementById("pickup-button");
  const buttons=[...hotbar.querySelectorAll("button")],feedback=document.getElementById("pickup-feedback");
  let selected=0,enabled=false,candidate=null,pending=null,action=null,held=null,check=0,feedbackTime=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,popTime=0;
  const range=.64;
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
    if(pending)return;
    equipWanted=i===selected&&equipWanted?false:!!slots[i];
    selected=i;renderSlots();syncEquip();
  }
  buttons.forEach((slot,i)=>slot.addEventListener("click",()=>selectSlot(i)));
  function emptySlot(){return slots[selected]===null?selected:slots.indexOf(null);}
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  function flash(message){feedback.textContent=message;feedback.hidden=false;feedbackTime=1.6;}
  function setCandidate(item){
    candidate=item;marker.setEnabled(!!item&&enabled&&!pending);
    button.hidden=!item||!enabled;
    button.disabled=emptySlot()<0||!!pending;
    button.textContent=pending?"Picking up…":emptySlot()<0?"Hotbar full":item?`Pick up ${title(item.kind).toLowerCase()}`:"Pick up";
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
  function begin(){
    if(!enabled||pending)return;
    refresh();
    const slot=emptySlot();
    if(slot<0){flash("Hotbar full");return;}
    if(!candidate||distance(candidate)>range)return;
    pending={item:candidate,slot,phase:"stop",grabbed:false};
    release();clearEquipped();setCandidate(candidate);
  }
  button.addEventListener("click",begin);
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  // Both pickup and equipped views share the same real asset and hand socket.
  function makeHandModel(item,side,name){
    const mesh=assets[item.kind].mesh.clone(name,null,true);
    const sign=side==="L"?1:-1;
    mesh.parent=character.sockets["hand"+side];mesh.position.setAll(0);
    mesh.scaling.set(...item.scale);
    mesh.rotationQuaternion=item.kind==="stick"?B.Quaternion.RotationYawPitchRoll(-Math.PI/2,0,sign*.16):
      B.Quaternion.RotationYawPitchRoll(0,0,sign*1.12);
    if(item.kind==="mushroom"){
      // The hand grips the stem below the cap rather than the center of the cap.
      const rotation=new B.Matrix();mesh.rotationQuaternion.toRotationMatrix(rotation);
      mesh.position.copyFrom(B.Vector3.TransformNormal(new B.Vector3(0,.25*item.scale[1],0),rotation));
    }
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
  function clearEquipped(){disposeHand(equipped);equipped=null;equippedSlot=-1;walk.setCarrying(false);}
  function syncEquip(){
    const item=enabled&&!pending&&equipWanted?slots[selected]:null;
    if(item&&equippedSlot===selected&&equipped)return;
    clearEquipped();
    if(!item)return;
    equipped=makeHandModel(item,"R","equipped item: "+item.kind);
    equippedSlot=selected;popTime=0;
    equipped.scaling.set(...item.scale.map(n=>n*.12));
    walk.setCarrying(true);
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
    if(!on){clearHeld();clearEquipped();pending=null;action=null;candidate=null;marker.setEnabled(false);button.hidden=true;feedback.hidden=true;}
    else {candidate=null;refresh();syncEquip();}
  }
  function grab(side){
    const {item,slot}=pending;
    if(slots[slot]||!viewport.takeCollectible(item))return;
    slots[slot]={kind:item.kind,color:item.color?.toHexString(),scale:[...item.scale]};
    selected=slot;equipWanted=true;pending.grabbed=true;renderSlots();
    held=makeHandModel(slots[slot],side,"pickup in hand");
    flash(title(item.kind)+" collected");marker.setEnabled(false);
  }
  function advance(dt){
    if(!pending)return false;
    const item=pending.item;
    if(action){
      if(action.update(dt))cancel(pending.grabbed?null:"Move a little closer");
      return true;
    }
    if(pending.phase==="stop"){
      walk.update(dt,B.Vector3.Zero());
      if(!walk.contacts().walking)pending.phase="face";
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
    if(feedbackTime>0){feedbackTime-=dt;if(feedbackTime<=0)feedback.hidden=true;}
    if(equipped&&popTime<.22){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      equipped.scaling.set(...slots[equippedSlot].scale.map(n=>n*scale));
    }
    if(!pending){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  renderSlots();
  return {setActive,advance,update,cancel:(resetRig=true)=>{if(pending)cancel(null,resetRig);},busy:()=>!!pending};
}
