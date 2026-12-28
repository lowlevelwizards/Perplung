import {isFish} from "../game/catalog.js";
import { consuming, consumeTicks } from "../game/actions.js";
import { tickRate } from "../game/world.js";
import { clamp, smooth } from "../math.js";
import { createHeldModel, disposeHeldModel, setGripScale } from "./held.js";

// Shared presentation for the local character and remote avatars. The action
// is a confirmed timestamp, not a second inventory or movement controller.
export function createEatingPresenter(character,assets,itemFor,effects){
  const B=BABYLON,V=B.Vector3,{root,rig}=character,{bones,ik}=rig;
  const total=consumeTicks/tickRate,contact=.26;
  let side="R",sign=-1;
  const handRotation=new B.Quaternion(),upright=new B.Quaternion();
  let start=-1,age=0,mesh=null,item=null,splashed=false,base=null;
  let overlayBones=["chest","head","shoulderR","elbowR","wristR"];
  function restore(){
    if(!base)return;
    for(let i=0;i<overlayBones.length;i++)bones[overlayBones[i]].setRotationQuaternion(base[i],B.Space.LOCAL);
    base=null;
  }
  function clearMesh(){disposeHeldModel(mesh);mesh=null;item=null;}
  function clear(){restore();clearMesh();}
  function update(action,tick,dt,visible=true){
    if(!visible||!consuming(action,tick)){clear();return;}
    if(tick<action.startTick)return;
    if(start!==action.startTick){
      clearMesh();side=action.hand==="L"?"L":"R";sign=side==="L"?1:-1;overlayBones=["chest","head","shoulder"+side,"elbow"+side,"wrist"+side];start=action.startTick;age=Math.max(0,(tick-start)/tickRate);
      splashed=age>contact+.12;
      if(action.id&&age<contact+.11){
        item=itemFor(action.id);
        if(item)mesh=createHeldModel(character,assets,item,side,"eating food");
      }
    }else age=Math.max(age+dt,(tick-start)/tickRate);
    if(age>=total){clearMesh();return;}
    // Keep idle carry smoothing from reading the previous eating overlay as
    // its base. The motor receives its own unmodified pose on the next tick.
    base=overlayBones.map(name=>bones[name].getRotationQuaternion(B.Space.LOCAL).clone());
    // Keep the elbow down and to the side while the wrist travels OUT of
    // the torso, then rises in a shallow arc. Solve that moving target,
    // rather than rotating the whole arm toward a single end pose.
    const lift=smooth(age/.24),release=1-smooth((age-.36)/(total-.36)),reach=lift*release;
    const nod=Math.sin(Math.PI*clamp((age-.16)/.26,0,1));
    const head=bones.head.getRotation(B.Space.LOCAL),chest=bones.chest.getRotation(B.Space.LOCAL);
    bones.chest.setRotation(new V(chest.x-.028*reach,chest.y+sign*.035*reach,chest.z),B.Space.LOCAL);
    bones.head.setRotation(new V(head.x-.10*reach-.055*nod,head.y+sign*.05*reach,head.z-sign*.023*reach),B.Space.LOCAL);
    rig.skeleton.computeAbsoluteMatrices();
    const mouth=V.TransformCoordinates(new V(sign*.075,.112,-.298),bones.head.getAbsoluteTransform());
    const shoulder=ik.position("shoulder"+side),startWrist=ik.position("wrist"+side);
    // The mushroom has height above its stem grip: keep the actual hand
    // lower so the cap, not the fist, reaches the lower face.
    const palm=mouth.add(new V(sign*.025,action.kind==="mushroom"?-.115:-.035,-.042));
    const wrist=palm.add(shoulder.subtract(palm).normalize().scale(.080));
    const target=V.Lerp(startWrist,wrist,reach),arc=Math.sin(Math.PI*reach);
    target.x+=sign*.055*arc;target.z-=.075*arc;
    // Fade into the stable elbow plane only at the ends, so mid-motion
    // follows the physical wrist arc without a second slerp easing.
    ik.blendHand(side,target,smooth(Math.min(1,reach*4)),new V(sign*.68,-.93,-.16).normalize());
    if(mesh){
      const size=1-smooth((age-contact)/.13);
      if(size<=.001)clearMesh();else{
        // Keep the cap mostly upright during the bite rather than letting
        // the forearm's changing axial roll turn the mushroom sideways.
        character.sockets["hand"+side].computeWorldMatrix(true).decompose(undefined,handRotation);
        B.Quaternion.RotationYawPitchRollToRef(root.rotation.y+(isFish(action.kind)?Math.PI/2:0),-.13*reach,-sign*.08*reach,upright);
        mesh.rotationQuaternion=handRotation.conjugate().multiply(upright);
        setGripScale(B,mesh,item,size);
      }
    }
    if(action.kind==="soup"&&!splashed&&age>=contact){
      splashed=true;
      const matrix=root.computeWorldMatrix(true);
      const point=V.TransformCoordinates(mouth.add(new V(0,-.025,-.04)),matrix);
      const forward=V.TransformNormal(new V(0,0,-1),matrix).normalize();
      effects?.soupSplash(point,forward);
    }
  }
  return {update,clear,restore};
}
