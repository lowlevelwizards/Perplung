import { craftHoldMs } from "../../game/crafting.js";
import { holdGestureMs } from "../../game/actions.js";
import { rayItemSurface,rayWaterSurface,groundSupport } from "../../game/item-surfaces.js";

// One owner for pointer gestures, projected coordinates and world picking.
// No inventory or visual-placement mutation belongs to this layer.
export function createScenePicking({canvas,scene,engine,camera,terrain,layout,cutaway,items}){
  const tapHandlers=[],holdHandlers=[];
  const contactsDown=new Set();
  let tap=null;
  function abort(){if(!tap?.completed)tap?.hold?.cancel?.();tap=null;}
  canvas.addEventListener("pointerdown",e=>{
    contactsDown.add(e.pointerId);abort();
    if(contactsDown.size!==1||e.button!==0)return;
    tap={id:e.pointerId,x:e.clientX,y:e.clientY,started:performance.now(),hold:null,completed:false};
    for(const handler of holdHandlers){const hold=handler(e.clientX,e.clientY);if(hold){tap.hold=hold;if(hold.update(0)===false){tap.completed=true;hold.cancel();}break;}}
  });
  canvas.addEventListener("pointermove",e=>{
    if(tap?.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>9)abort();
  });
  scene.onBeforeRenderObservable.add(()=>{
    if(!tap?.hold||tap.completed)return;
    const progress=Math.min(1,(performance.now()-tap.started)/(tap.hold.duration??craftHoldMs));
    if(tap.hold.update(progress)===false){tap.completed=true;tap.hold.cancel();return;}
    if(progress>=1){tap.completed=true;tap.hold.complete();}
  });
  function endTap(e){
    contactsDown.delete(e.pointerId);
    if(tap?.id!==e.pointerId)return;
    const t=tap;
    const ok=e.type==="pointerup"&&Math.hypot(e.clientX-t.x,e.clientY-t.y)<=9;
    const elapsed=performance.now()-t.started,held=ok&&elapsed>=holdGestureMs;
    if(ok&&!t.completed&&t.hold&&elapsed>=(t.hold.duration??craftHoldMs)){t.completed=true;if(t.hold.update(1)!==false)t.hold.complete();else t.hold.cancel();}
    abort();
    // A quick tap remains pickup. Cancelling a crafting hold never
    // accidentally collects or consumes one of its ingredients.
    if(ok&&!t.completed){if(t.hold?.hint)t.hold.hint();else if(!t.hold||!held)for(const handler of tapHandlers)if(handler(e.clientX,e.clientY,held))break;}
  }
  for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,endTap);
  window.addEventListener("blur",()=>{contactsDown.clear();abort();});
  // A camera/viewport snapshot is shared by every point in the same query.
  const identity=BABYLON.Matrix.Identity();
  let projectionData=null,revision=0;
  function projection(rect=canvas.getBoundingClientRect()){
    const w=engine.getRenderWidth(),h=engine.getRenderHeight(),view=camera.getViewMatrix(),proj=camera.getProjectionMatrix();
    const key=[view.updateFlag,proj.updateFlag,w,h,rect.left,rect.top,rect.width,rect.height];
    if(projectionData&&key.every((v,i)=>v===projectionData.key[i]))return projectionData;
    const transform=view.multiply(proj),area=camera.viewport.toGlobal(w,h);
    projectionData={key,revision:++revision,project(point){
      const p=BABYLON.Vector3.Project(point,identity,transform,area);
      return {x:rect.left+p.x/w*rect.width,y:rect.top+p.y/h*rect.height,z:p.z};
    }};
    return projectionData;
  }
  function groundAt(x,y){
    const r=canvas.getBoundingClientRect();
    if(x<r.left||x>r.right||y<r.top||y>r.bottom)return null;
    const ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
    if(ray.direction.y>=-.001)return null;
    const hit=scene.pickWithRay(ray,m=>terrain.isMesh(m));
    const water=hit?.hit?rayWaterSurface(ray.origin,ray.direction,hit.distance):null;
    const prop=rayItemSurface(layout.solidHulls,ray.origin,ray.direction,water?.distance??(hit?.hit?hit.distance:Infinity),cutaway.visible);
    return prop?{...prop,y:prop.surfaceY}:water?{...water,y:water.surfaceY}:hit?.hit?{x:hit.pickedPoint.x,y:hit.pickedPoint.y,z:hit.pickedPoint.z,surfaceY:hit.pickedPoint.y,supportId:groundSupport}:null;
  }
  // Aim at a horizontal plane through the actor even when the camera ray
  // has no terrain hit (sky, occluded valley, or the far edge of the map).
  function throwDirectionAt(x,y,actor){
    const r=canvas.getBoundingClientRect(),ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
    const t=(actor.y+.38-ray.origin.y)/ray.direction.y,visible=groundAt(x,y);
    let dx=visible?visible.x-actor.x:t>0&&Number.isFinite(t)?ray.origin.x+ray.direction.x*t-actor.x:ray.direction.x*5,
      dz=visible?visible.z-actor.z:t>0&&Number.isFinite(t)?ray.origin.z+ray.direction.z*t-actor.z:ray.direction.z*5;
    const length=Math.hypot(dx,dz);
    if(length<.10)return {x:actor.x,z:actor.z};
    const reach=Math.min(4.5,Math.max(1.4,length));
    return {x:actor.x+dx/length*reach,z:actor.z+dz/length*reach};
  }
  function pickCollectible(x,y,includeOpen=false){
    const r=canvas.getBoundingClientRect();
    // Static solid batches are resolved by the shared hull ray below,
    // including the cutaway mask. Never let a hidden render mesh override it.
    const occluder=m=>terrain.isMesh(m)&&m.isEnabled();
    const pick=scene.pick(x-r.left,y-r.top,m=>m.isEnabled()&&(!!m.metadata?.collectibleAt||occluder(m)));
    const exact=pick?.hit?pick.pickedMesh.metadata?.collectibleAt?.(pick.thinInstanceIndex):null;
    if(exact?.active&&items.collectibleReady(exact)&&(includeOpen||exact.kind!=="openBasket")){
      const ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
      if(!rayItemSurface(layout.solidHulls,ray.origin,ray.direction,Math.max(0,pick.distance-.025),cutaway.visible))return exact;
    }
    const candidates=[],{project}=projection(r),center=new BABYLON.Vector3();
    for(const item of items.getCollectibles()){
      if(!item.active||!items.collectibleReady(item)||(!includeOpen&&item.kind==="openBasket")||!item.pool?.mesh?.isEnabled())continue;
      center.set(item.x,item.y,item.z);
      const p=project(center),d=(x-p.x)**2+(y-p.y)**2;
      if(p.z>=0&&p.z<=1&&d<15**2)candidates.push({item,d});
    }
    // Rank screen hits before doing expensive terrain/solid occlusion
    // rays. The first visible candidate is the exact same nearest result;
    // previous scan did rays for every new provisional best.
    candidates.sort((a,b)=>a.d-b.d);
    for(const {item} of candidates){
      center.set(item.x,item.y,item.z);
      const dir=center.subtract(camera.globalPosition),distance=dir.length(),reach=Math.max(0,distance-.025);
      dir.normalize();
      const blocked=scene.pickWithRay(new BABYLON.Ray(camera.globalPosition,dir,reach),occluder);
      if(!blocked?.hit&&!rayItemSurface(layout.solidHulls,camera.globalPosition,dir,reach,cutaway.visible))return item;
    }
    return null;
  }
  return {projection,groundAt,throwDirectionAt,pickCollectible,onTap:fn=>tapHandlers.push(fn),onHold:fn=>holdHandlers.push(fn)};
}
