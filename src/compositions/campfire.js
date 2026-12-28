import { flingSample } from "../game/actions.js";
import { cookedMushroomTint,cookedFishTint,isFish,stonePalette } from "../game/catalog.js";
import { terrainHeight } from "../environment/terrain.js";
import { firepitScale, firepitRadius } from "../game/layout.js";
import * as rules from "../game/campfire-state.js";
import { clamp, lerp, smooth } from "../math.js";
import { transformedYRange } from "../geometry.js";
import { stickSize } from "../objects/stick.js";
import { potFloorY, potBaseY, potSize } from "../objects/pot.js";

export function createCampfire(scene, stick, stone, material, pot, liveState, resolveItem, foodAssets, currentTick, ghostMaterial=null) {
  // First composition: shared meshes, individually authored placements.
  const campfire = new BABYLON.TransformNode("campfire", scene);
  campfire.position.set(liveState.x,liveState.y??-.22,liveState.z);
  const scale=firepitScale;
  campfire.scaling.setAll(scale);
  function placeCampfirePart(source, name, position, rotation, scale) {
    const part = source.clone(name, campfire, true);
    part.position.set(...position);
    part.rotation.set(...rotation);
    part.scaling.set(...scale);
    return part;
  }

  // Intentionally mix tall, squat, broad and narrow stones instead of repeating a perfect ring.
  // Position, rotation (all axes), non-uniform scale and shared mineral color.
  const ringStones = [
    [0.75, 0.01, [0.10, 1.44, -0.12], [0.73, 0.54, 0.65], "slate"],
    [0.53, 0.54, [-0.18, 0.90, 0.10], [0.58, 0.65, 0.67], "dustyTan"],
    [0.01, 0.76, [0.06, 0.04, 0.13], [0.77, 0.45, 0.64], "chalk"],
    [-0.54, 0.53, [0.16, -0.91, -0.11], [0.60, 0.67, 0.54], "olive"],
    [-0.76, -0.01, [-0.08, -1.42, 0.16], [0.72, 0.50, 0.56], "rose"],
    [-0.53, -0.54, [0.14, 0.74, -0.08], [0.63, 0.58, 0.72], "slate"],
    [0.00, -0.75, [-0.13, -0.14, 0.05], [0.68, 0.42, 0.64], "dustyTan"],
    [0.54, -0.53, [0.11, -0.79, -0.17], [0.68, 0.72, 0.58], "chalk"]
  ];
  const groundContacts = [[liveState.x,liveState.z,1.4*scale,1.4*scale,.28]];
  const vertex = new BABYLON.Vector3();
  const ring=ringStones.map(([x, z, rotation, stoneScale, color], i) => {
    const part = placeCampfirePart(stone.mesh, "ring stone " + i,
      [x, 0, z], rotation, stoneScale);
    part.material = stone.materialFor(color);
    // Seat the lowest real vertex, not the rotated bounding-box corner.
    const matrix = part.computeWorldMatrix(true);
    const positions = part.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const [minY,maxY] = transformedYRange(positions, matrix, vertex);
    const surface=liveState.y==null?campfire.position.y:terrainHeight(liveState.x+x*scale,liveState.z+z*scale);
    part.position.y += (surface - .20*(maxY-minY) - minY)/scale;
    const [sx,,sz] = stoneScale;
    if(liveState.stones?.[i]!==null)groundContacts.push([liveState.x+x*scale,liveState.z+z*scale,(0.50*sx+0.09)*scale,(0.40*sz+0.09)*scale,0.31,rotation[1]]);
    return part;
  });

  const baseRing=ring.map(part=>({position:part.position.clone(),rotation:part.rotation.clone(),scale:part.scaling.clone()}));
  const ringAnimation=Array(ring.length).fill(null),shownStones=[...(liveState.stones??Array(8).fill(true))],ghosts=[];
  let ghostOn=false;
  function setGhost(on){
    ghostOn=on;
    if(on&&ghostMaterial&&!ghosts.length)for(let i=0;i<ring.length;i++){
      const mesh=ring[i].clone("missing stone "+i,campfire,true);mesh.material=ghostMaterial;mesh.isPickable=false;
      mesh.position.copyFrom(baseRing[i].position);mesh.rotation.copyFrom(baseRing[i].rotation);mesh.scaling.copyFrom(baseRing[i].scale);
      ghosts.push(mesh);
    }
    for(let i=0;i<ghosts.length;i++)ghosts[i].setEnabled(on&&!shownStones[i]);
  }
  function showRingStone(i){
    const id=shownStones[i],part=ring[i];part.setEnabled(!!id);
    const color=id&&id!==true?resolveItem(id)?.color:null;
    if(color){const hex=color.toHexString().toUpperCase(),key=Object.keys(stonePalette).find(k=>stonePalette[k].toUpperCase()===hex);if(key)part.material=stone.materialFor(key);}
  }
  for(let i=0;i<ring.length;i++)showRingStone(i);
  function ringDrop(i){
    if(i<0||i>=ring.length)return null;
    const b=baseRing[i],local=BABYLON.Matrix.Compose(b.scale,BABYLON.Quaternion.RotationYawPitchRoll(b.rotation.y,b.rotation.x,b.rotation.z),b.position);
    return {index:i,matrix:local.multiply(campfire.computeWorldMatrix(true))};
  }

  // A squat irregular mound reuses the stone silhouette, but not its material.
  const ash = placeCampfirePart(stone.mesh, "ash mound",
    [0, 0.039, 0], [0, 0.10, 0], [1.30, 0.17, 1.72]);
  const ashMaterial = new BABYLON.StandardMaterial("ash", scene);
  ashMaterial.diffuseColor = BABYLON.Color3.FromHexString("#57534F");
  ashMaterial.specularColor = BABYLON.Color3.Black();
  ash.material = ashMaterial;

  // Sticks share a canonical size and a bounded stack. One fuel record burns
  // at a time, then the remaining stack settles down into the earlier slots.
  const canonical=[stickSize.length/scale,stickSize.thickness/scale,stickSize.thickness/scale];
  const stack=[
    [[-.02,.075,-.15],[.95,.08,.025]],
    [[.02,.155,.15],[-.88,-.10,-.035]],
    [[-.14,.235,.015],[.80,1.48,.04]],
    [[.14,.315,-.015],[-.66,1.64,-.035]],
    [[0,.395,0],[.85,.74,.02]]
  ];
  const firewood=stack.map(([pos,rot],i)=>{
    const part=placeCampfirePart(stick,"firewood "+i,pos,rot,canonical);
    part.material=material.clone("fuel finish "+i);part.setEnabled(false);return part;
  });
  const woodVertices=stick.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  const supportRadius=potSize*.35+.035;
  const animation=Array(5).fill(null),fuelTint=Array.from({length:5},()=>BABYLON.Color3.FromHexString("#C17B4A"));
  let state=liveState,fuel=state.fuel,shownIds=[],shownPotId=null;
  let study=false,previewPot=false,potMotion=null,lastWarm=-1;
  const cooking=pot.createCookingVariant(),cookingPot=cooking.mesh;
  cookingPot.parent=campfire;cookingPot.scaling.setAll(potSize/scale);
  const potScale=potSize/scale;
  // Use only wood under the actual base, rather than the highest stray fork.
  // A small seating tolerance avoids the appearance of hovering over the logs.
  let support=.060,supportDirty=31;
  const supportTops=new Float64Array(5),shownRemaining=new Float64Array(5),shownExposure=new Float64Array(5),shownGlow=new Float64Array(5);
  shownRemaining.fill(-1);shownExposure.fill(-1);shownGlow.fill(-1);
  function measureSupport(){
    if(!supportDirty)return;
    let top=campfire.position.y+.071*scale;
    const B=BABYLON;
    for(let i=0;i<fuel.length;i++){
      if(supportDirty&(1<<i)){
        let highest=campfire.position.y+.071*scale;
        const matrix=firewood[i].computeWorldMatrix(true);
        for(let j=0;j<woodVertices.length;j+=3){
          B.Vector3.TransformCoordinatesFromFloatsToRef(woodVertices[j],woodVertices[j+1],woodVertices[j+2],matrix,vertex);
          if((vertex.x-campfire.position.x)**2+(vertex.z-campfire.position.z)**2<=supportRadius**2)highest=Math.max(highest,vertex.y);
        }
        supportTops[i]=highest;
      }
      top=Math.max(top,supportTops[i]);
    }
    supportDirty=0;
    support=Math.max(.015,(top-campfire.position.y-.065)/scale);
  }
  const potTarget=()=>support-potBaseY*potScale;
  function seatPot(){
    measureSupport();
    // Tilting changes the lowest rim of the flat base. Keep it seated while
    // retaining the small wobble, never an independent vertical hop.
    const r=cookingPot.rotation,s=cookingPot.scaling;
    const tilt=Math.hypot(r.x,r.z),baseDepth=potBaseY*s.y-.35*s.x*Math.sin(tilt);
    cookingPot.position.y=support-baseDepth;
    clip.d=-(campfire.position.y+scale*(cookingPot.position.y+potFloorY*potScale)-.015);
  }
  cookingPot.position.y=potTarget();
  const clip=new BABYLON.Plane(0,1,0,0);
  function showPot(){return study?previewPot:state.potId!==null;}
  function settlePot(){
    potMotion={age:0};
  }
  function syncPot(animate=false){
    const visible=showPot();
    if(visible!==cookingPot.isEnabled(false)){
      cookingPot.setEnabled(visible);
      if(visible){
        seatPot();
        if(animate)potMotion={age:0};
      }else potMotion=null;
    }
    for(const part of firewood)part.material.clipPlane=visible?clip:null;
  }
  function setStudy(on,preview){
    if(on!==study){study=on;state=on?JSON.parse(JSON.stringify(liveState)):liveState;fuel=state.fuel;}
    previewPot=preview;
    syncState();
  }
  function nextPot(yaw=state.potYaw){
    if(state.potId!==null)return null;
    measureSupport();
    const pos=new BABYLON.Vector3(0,potTarget(),0),matrix=BABYLON.Matrix.Compose(new BABYLON.Vector3(potScale,potScale,potScale),BABYLON.Quaternion.RotationYawPitchRoll(yaw,0,0),pos);
    return {yaw,matrix:matrix.multiply(campfire.computeWorldMatrix(true))};
  }
  function resetLog(i){
    const [pos,rot]=stack[i],part=firewood[i];
    part.position.set(...pos);part.rotation.set(...rot);part.scaling.set(...canonical);
    part.material.emissiveColor.set(0,0,0);
    animation[i]=null;
    shownRemaining[i]=shownExposure[i]=shownGlow[i]=-1;supportDirty|=1<<i;
  }
  function nextFuel(i=fuel.length){
    if(i<0||i>=5)return null;
    const B=BABYLON,[pos,rot]=stack[i];
    const local=B.Matrix.Compose(B.Vector3.FromArray(canonical),B.Quaternion.RotationYawPitchRoll(rot[1],rot[0],rot[2]),B.Vector3.FromArray(pos));
    return {index:i,matrix:local.multiply(campfire.computeWorldMatrix(true))};
  }
  // Roasting and landing use the same physical mushroom record. Only up to
  // three temporary meshes exist, and the ground instance returns at landing.
  const roastViews=new Map(),noRoasts=[];
  function foodPlacement(item,destination,slot=0){
    const record=resolveItem(item.id);if(!record)return null;
    const angle=slot*Math.PI*2/3+.4;
    const x=campfire.position.x+(destination==="roast"?Math.cos(angle)*.20:0),z=campfire.position.z+(destination==="roast"?Math.sin(angle)*.20:0);
    const placement=record.prepareDrop(x,z,record.rotation[1]);
    const y=destination==="soup"?cookingPot.getAbsolutePosition().y+.16:campfire.position.y+.25;
    placement.matrix.setTranslationFromFloats(x,y,z);
    return placement;
  }
  function bouncePlacement(item,entry){
    const record=resolveItem(item.id);if(!record)return null;
    const a=(entry.index??0)*2.399963,r=.065;
    const placement=record.prepareDrop(campfire.position.x+Math.cos(a)*r,campfire.position.z+Math.sin(a)*r,record.rotation[1],.025);
    measureSupport();
    const top=showPot()?(cookingPot.computeWorldMatrix(true),cookingPot.getBoundingInfo().boundingBox.maximumWorld.y):campfire.position.y+scale*(support+.13);
    placement.matrix.setTranslationFromFloats(campfire.position.x+Math.cos(a)*r,top+.04,campfire.position.z+Math.sin(a)*r);
    return placement;
  }
  function nextDrop(item,transfer,entry=transfer.pitItems?.find(row=>row.id===item.id)??transfer){
    const dest=entry.destination;
    if(dest==="stone")return ringDrop(entry.index);
    if(dest==="bounce")return bouncePlacement(item,entry);
    if(dest==="soup"||dest==="roast")return foodPlacement(item,dest,entry.index??0);
    return (dest==="pot"?nextPot(transfer.yaw):nextFuel(entry.index??fuel.length))??bouncePlacement(item,entry);
  }
  function syncRoasts(foodEffects){
    const active=study?noRoasts:state.roasts;
    if(!active.length&&!roastViews.size)return;
    for(const [id,view] of roastViews)if(!active.some(r=>r.id===id)){view.mesh.material.dispose();view.mesh.dispose();roastViews.delete(id);}
    const tick=currentTick();
    for(const r of active){
      const record=resolveItem(r.id);if(!record)continue;
      let view=roastViews.get(r.id);
      if(!view){
        const asset=foodAssets[record.kind];if(!asset)continue;
        const mesh=(asset.meshFor?.(r.id)??asset.mesh).clone("roasting "+record.kind+" "+r.id,null,true);mesh.isPickable=false;
        mesh.material=asset.material.clone("roast tint "+r.id);
        const from=foodPlacement(record,"roast",r.slot).matrix.getTranslation();
        const end=record.prepareDrop(r.x,r.z,record.rotation[1]).matrix.getTranslation();
        mesh.scaling.set(...record.scale);
        view={mesh,from,end,lastTrailTick:-Infinity,lastT:-1,lastToast:-1};roastViews.set(r.id,view);
      }
      const {mesh,from,end}=view,B=BABYLON;
      if(!mesh.isEnabled())mesh.setEnabled(true);
      const t=r.ejectTick?clamp((tick-r.ejectTick)/Math.max(1,r.landTick-r.ejectTick),0,1):0;
      if(t!==view.lastT){
        const sample=flingSample(t,record.kind,"roast");
        view.lastT=t;B.Vector3.LerpToRef(from,end,sample.travel,mesh.position);
        mesh.position.y+=sample.lift;
        mesh.rotation.set(record.rotation[0]+sample.tumble,record.rotation[1],record.rotation[2]);
      }
      const elapsed=Math.max(0,tick-r.startTick),toast=r.ejectTick?(r.cooked?1:0):clamp(elapsed/(r.cookTicks??rules.recipe.roastTicks),0,1);
      if(toast!==view.lastToast){view.lastToast=toast;const tint=isFish(record.kind)?cookedFishTint:cookedMushroomTint;mesh.material.diffuseColor.set(lerp(1,tint[0],toast),lerp(1,tint[1],toast),lerp(1,tint[2],toast));}
      if(foodEffects&&r.cooked&&r.ejectTick&&t<1&&tick-view.lastTrailTick>=4){
        foodEffects.roastTrail(mesh.position,end.x-from.x,end.z-from.z);
        view.lastTrailTick=tick;
      }
    }
  }
  // The composition projects committed world state; no gameplay mutation.
  // Compare only the five IDs; the existing authored stack animation is reused.
  function syncState(){
    const stones=state.stones??shownStones;
    if(stones.some((id,i)=>id!==shownStones[i])){
      const wasComplete=shownStones.every(Boolean);
      for(let i=0;i<ring.length;i++)if(stones[i]!==shownStones[i]){
        shownStones[i]=stones[i];showRingStone(i);
        if(stones[i])ringAnimation[i]={age:0,celebrate:false};
      }
      if(!wasComplete&&shownStones.every(Boolean))for(let i=0;i<ring.length;i++)ringAnimation[i]={age:0,celebrate:false,thenCelebrate:true,wait:!ringAnimation[i]};
      setGhost(ghostOn);
    }
    if(fuel.length!==shownIds.length||fuel.some((f,i)=>f.id!==shownIds[i])){
      const ids=fuel.map(f=>f.id),from=firewood.map(part=>part.position.clone()),old=shownIds;
      for(let i=0;i<firewood.length;i++){
        if(ids[i]!==undefined&&ids[i]===old[i])continue;
        resetLog(i);firewood[i].setEnabled(i<ids.length);
        const color=!study&&ids[i]?resolveItem(ids[i])?.color:null;fuelTint[i].copyFrom(color??BABYLON.Color3.FromHexString("#C17B4A"));firewood[i].material.diffuseColor.copyFrom(fuelTint[i]);
        if(i<ids.length){
          const previous=old.indexOf(ids[i]);
          animation[i]={age:0,celebrate:false,...(previous<0?{}:{from:from[previous]})};
        }
      }
      if(ids.length===3&&old.length===2&&!state.lit)for(let i=0;i<3;i++)animation[i]={age:-i*.045,celebrate:true};
      // Removed slots still change the maximum, even if no retained mesh moved.
      shownIds=ids;supportDirty|=1<<5;if(showPot())settlePot();
    }
    if(state.potId!==shownPotId){
      shownPotId=state.potId;cookingPot.rotation.set(0,state.potYaw,0);
      syncPot(true);
    }else if(showPot()!==cookingPot.isEnabled(false))syncPot();
  }
  function update(dt,foodEffects){
    if(!campfire.isEnabled()){for(const {mesh} of roastViews.values())if(mesh.isEnabled())mesh.setEnabled(false);return;}
    if(study)rules.advance(state,dt);
    syncState();syncRoasts(foodEffects);
    for(let i=0;i<ring.length;i++){
      const a=ringAnimation[i];if(!a)continue;
      const part=ring[i],b=baseRing[i];a.age+=dt;
      const t=clamp(a.age/(a.celebrate?.56:.44),0,1),decay=1-t,hop=a.wait?0:Math.abs(Math.sin(t*Math.PI*2))*decay;
      part.position.set(b.position.x,b.position.y+hop*(a.celebrate?.17:.23),b.position.z);
      part.rotation.set(b.rotation.x+(a.wait?0:.13*Math.sin(t*Math.PI*5)*decay),b.rotation.y,b.rotation.z+(a.wait?0:.10*Math.sin(t*Math.PI*4)*decay));
      part.scaling.copyFrom(b.scale).scaleInPlace(1+(a.wait?0:.12*Math.sin(t*Math.PI)*decay));
      if(t===1)ringAnimation[i]=a.thenCelebrate?{age:0,celebrate:true}:null;
    }
    const warmTarget=rules.coalStrength(state);
    let warm=lerp(Math.max(0,lastWarm),warmTarget,1-Math.exp(-dt*8));
    if(Math.abs(warm-warmTarget)<.0001)warm=warmTarget;
    for(let i=0;i<fuel.length;i++){
      const f=fuel[i],part=firewood[i],a=animation[i];
      // Warming/char are independent of actual wood transforms. Burning
      // the next stick does not dirtify the four unchanged support meshes.
      const changedRemaining=shownRemaining[i]!==f.remaining,changedExposure=shownExposure[i]!==f.exposure;
      const inner=warm*(.54+.26*(1-f.remaining)+.11*f.exposure)*(1-.075*i);
      if(inner!==shownGlow[i]){
        part.material.emissiveColor.set(.63*inner,.22*inner,.035*inner);shownGlow[i]=inner;
      }
      if(!state.lit&&!a)continue;
      if(changedRemaining||changedExposure){
        const dark=clamp((1-f.remaining)*.88+f.exposure*.23,0,1);
        part.material.diffuseColor.set(fuelTint[i].r*lerp(1,.45,dark),fuelTint[i].g*lerp(1,.42,dark),fuelTint[i].b*lerp(1,.38,dark));
        const sheen=lerp(.12,.035,dark);part.material.specularColor.set(sheen,sheen,sheen);
      }
      shownRemaining[i]=f.remaining;shownExposure[i]=f.exposure;
      if(!a&&!changedRemaining)continue;
      supportDirty|=1<<i;
      // Charred wood thins progressively as it is consumed.
      const shrink=1-.30*(1-f.remaining);let hop=0,wobble=0,pop=1,slide=0;
      if(a){
        a.age+=dt;
        const t=clamp(a.age/(a.celebrate?.58:.43),0,1),decay=1-t;
        hop=(a.celebrate?.18:.12)*Math.abs(Math.sin(Math.PI*2*t))*decay;
        slide=a.from?1-smooth(t):0;wobble=Math.sin(5*Math.PI*t)*decay;pop=1+.14*Math.sin(Math.PI*t)*decay;
        if(t===1)animation[i]=null;
      }
      const [pos,rot]=stack[i];
      part.position.set(lerp(pos[0],a?.from?.x??pos[0],slide),lerp(pos[1],a?.from?.y??pos[1],slide)+hop,lerp(pos[2],a?.from?.z??pos[2],slide));
      part.rotation.set(rot[0]+.13*wobble,rot[1]+.10*wobble,rot[2]+.12*wobble);
      part.scaling.set(canonical[0]*pop*(1-.12*(1-f.remaining)),canonical[1]*pop*shrink,canonical[2]*pop*shrink);
    }
    const potAnimating=!!potMotion;
    if(potMotion){
      potMotion.age+=dt;const t=clamp(potMotion.age/.48,0,1),decay=1-t;
      cookingPot.rotation.set(.09*Math.sin(5*Math.PI*t)*decay,state.potYaw,.12*Math.sin(4*Math.PI*t)*decay);
      cookingPot.scaling.setAll(potScale*(1+.055*Math.sin(Math.PI*t)*decay));
      if(t===1){cookingPot.rotation.set(0,state.potYaw,0);cookingPot.scaling.setAll(potScale);potMotion=null;}
    }
    if(warm!==lastWarm){lastWarm=warm;ashMaterial.emissiveColor.set(.28*warm,.095*warm,.018*warm);}
    if(showPot()&&(potAnimating||supportDirty))seatPot();
  }
  const lightPreview=()=>study&&rules.light(state),togglePreview=()=>study&&rules.toggle(state);
  syncPot();
  return {id:liveState.id,root:campfire,setGhost,ring,
    get complete(){return rules.completeRing(state);},outlineParts:[...ring,ash,...firewood,cookingPot],scale,radius:firepitRadius,cooking,groundContacts,
    nextFuel,nextPot,nextDrop,setStudy,update,syncState,lightPreview,togglePreview,
    get ingredients(){return state.ingredients;},get servings(){return state.servings;},get stirring(){return !!state.stirUntil;},get roastCount(){return state.roasts.length;},
    get potItem(){return resolveItem(state.potId)??null;},get potVisible(){return showPot();},get fuelCount(){return fuel.length;},get lit(){return state.lit;},get strength(){return rules.strength(state);},get ember(){return state.ember;},get coalStrength(){return rules.coalStrength(state);}};
}
