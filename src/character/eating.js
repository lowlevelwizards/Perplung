import { consuming, consumeTicks } from "../game/actions.js";
import { tickRate } from "../game/world.js";
import { clamp, smooth } from "../math.js";
import { createHeldModel, disposeHeldModel, setGripScale } from "./held.js";

// Shared presentation for the local character and remote avatars. The action
// is a confirmed timestamp, not a second inventory or movement controller.
export function createEatingPresenter(character,assets,itemFor,effects){
  const B=BABYLON,V=B.Vector3,{root,rig}=character,{bones,ik}=rig;
  const total=consumeTicks/tickRate,contact=.23;
  let start=-1,age=0,mesh=null,item=null,splashed=false;
  function clear(){disposeHeldModel(mesh);mesh=null;item=null;}
  function update(action,tick,dt,visible=true){
    if(!visible||!consuming(action,tick)){clear();return;}
    if(tick<action.startTick)return;
    if(start!==action.startTick){
      clear();start=action.startTick;age=Math.max(0,(tick-start)/tickRate);
      splashed=age>contact+.12;
      if(action.id&&age<contact+.11){
        item=itemFor(action.id);
        if(item)mesh=createHeldModel(character,assets,item,"R","eating mushroom");
      }
    }else age=Math.max(age+dt,(tick-start)/tickRate);
    if(age>=total){clear();return;}
    // Quick arc to the mouth, two tiny slurp/bite nods, eased follow-through.
    // Leave root/feet to the shared motor; movement can continue underneath.
    const reach=smooth(age/.20),release=1-smooth((age-.36)/(total-.36)),weight=reach*release;
    const chew=Math.sin(clamp((age-.19)/.19,0,1)*Math.PI*2)*.043*weight;
    const head=bones.head.getRotation(B.Space.LOCAL),chest=bones.chest.getRotation(B.Space.LOCAL);
    bones.chest.setRotation(new V(chest.x-.045*weight,chest.y-.045*weight,chest.z),B.Space.LOCAL);
    bones.head.setRotation(new V(head.x-.20*weight+chew,head.y-.08*weight,head.z+.045*weight),B.Space.LOCAL);
    rig.skeleton.computeAbsoluteMatrices();
    // Target the lower front edge of the oversized head, not its center.
    const mouth=V.TransformCoordinates(new V(-.075,.112,-.288),bones.head.getAbsoluteTransform());
    const shoulder=ik.position("shoulderR"),wrist=mouth.add(shoulder.subtract(mouth).normalize().scale(.080));
    ik.blendHand("R",wrist,weight);
    if(mesh){
      const size=1-smooth((age-contact)/.12);
      if(size<=.001)clear();else setGripScale(B,mesh,item,size);
    }
    if(action.kind==="soup"&&!splashed&&age>=contact){
      splashed=true;
      const matrix=root.computeWorldMatrix(true);
      const point=V.TransformCoordinates(mouth.add(new V(0,-.025,-.04)),matrix);
      const forward=V.TransformNormal(new V(0,0,-1),matrix).normalize();
      effects?.soupSplash(point,forward);
    }
  }
  return {update,clear};
}
