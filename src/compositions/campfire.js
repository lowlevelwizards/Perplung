import * as rules from "../game/campfire-state.js";
import { clamp, lerp, smooth } from "../math.js";
import { transformedYRange } from "../geometry.js";
import { stickSize } from "../objects/stick.js";
import { potFloorY, potBaseY, potSize } from "../objects/pot.js";

export function createCampfire(scene, stick, stone, material, pot) {
  // First composition: shared meshes, individually authored placements.
  const campfire = new BABYLON.TransformNode("campfire", scene);
  campfire.position.y = -0.22;
  const scale=.66;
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
  const groundContacts = [[0, 0, 1.4*scale, 1.4*scale, 0.28]];
  const vertex = new BABYLON.Vector3();
  const ring=ringStones.map(([x, z, rotation, stoneScale, color], i) => {
    const part = placeCampfirePart(stone.mesh, "ring stone " + i,
      [x, 0, z], rotation, stoneScale);
    part.material = stone.materialFor(color);
    // Seat the lowest real vertex, not the rotated bounding-box corner.
    const matrix = part.computeWorldMatrix(true);
    const positions = part.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const [minY,maxY] = transformedYRange(positions, matrix, vertex);
    part.position.y += (campfire.position.y - .20*(maxY-minY) - minY)/scale;
    const [sx,,sz] = stoneScale;
    groundContacts.push([x*scale,z*scale,(0.50*sx+0.09)*scale,(0.40*sz+0.09)*scale,0.31,rotation[1]]);
    return part;
  });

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
  const animation=Array(5).fill(null),state=rules.createCampfireState(),{fuel}=state;
  // Only presentation/transfer handles live here; rules store stable item IDs.
  const items=new Map();
  let study=false,previewPot=false,potMotion=null,lastWarm=-1;
  const cooking=pot.createCookingVariant(),cookingPot=cooking.mesh;
  cookingPot.parent=campfire;cookingPot.scaling.setAll(potSize/scale);
  const potScale=potSize/scale;
  // Use only wood under the actual base, rather than the highest stray fork.
  // A small seating tolerance avoids the appearance of hovering over the logs.
  let support=.060,supportDirty=true;
  function measureSupport(){
    if(!supportDirty)return;supportDirty=false;
    let top=campfire.position.y+.071*scale;
    const B=BABYLON;
    for(let i=0;i<fuel.length;i++){
      const matrix=firewood[i].computeWorldMatrix(true);
      for(let j=0;j<woodVertices.length;j+=3){
        B.Vector3.TransformCoordinatesFromFloatsToRef(woodVertices[j],woodVertices[j+1],woodVertices[j+2],matrix,vertex);
        if((vertex.x-campfire.position.x)**2+(vertex.z-campfire.position.z)**2<=supportRadius**2)top=Math.max(top,vertex.y);
      }
    }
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
  }
  cookingPot.position.y=potTarget();
  const clip=new BABYLON.Plane(0,1,0,0);
  function showPot(){return study?previewPot:state.potId!==null;}
  function settlePot(){
    supportDirty=true;potMotion={age:0};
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
  function setStudy(on,preview){study=on;previewPot=preview;syncPot();}
  function nextPot(yaw=state.potYaw){
    if(state.potId!==null)return null;
    measureSupport();
    const pos=new BABYLON.Vector3(0,potTarget(),0),matrix=BABYLON.Matrix.Compose(new BABYLON.Vector3(potScale,potScale,potScale),BABYLON.Quaternion.RotationYawPitchRoll(yaw,0,0),pos);
    return {yaw,matrix:matrix.multiply(campfire.computeWorldMatrix(true))};
  }
  function placePot(item,placement){
    const id=item?.record?.id;
    if(item?.kind!=="pot"||!rules.placePot(state,id,placement?.yaw??state.potYaw))return false;
    items.set(id,item);cookingPot.rotation.set(0,state.potYaw,0);syncPot(true);return true;
  }
  function takePot(){
    const id=rules.takePot(state),item=items.get(id);
    items.delete(id);syncPot();return item??null;
  }
  function resetLog(i){
    const [pos,rot]=stack[i],part=firewood[i];
    part.position.set(...pos);part.rotation.set(...rot);part.scaling.set(...canonical);
    animation[i]=null;
  }
  function nextFuel(){
    const i=fuel.length;if(i>=5)return null;
    resetLog(i);return {index:i,matrix:firewood[i].computeWorldMatrix(true).clone()};
  }
  function addFuel(reservation,item){
    if(!reservation||item?.kind!=="stick"||!rules.addFuel(state,item.record?.id))return false;
    items.set(item.record.id,item);
    const i=fuel.length-1;resetLog(i);firewood[i].setEnabled(true);supportDirty=true;
    animation[i]={age:0,celebrate:false};
    if(fuel.length===3&&!state.lit)for(let j=0;j<3;j++)animation[j]={age:-j*.045,celebrate:true};
    if(showPot())settlePot();
    return true;
  }
  function takeFuel(){
    const id=rules.takeFuel(state);if(id===null)return null;
    const item=items.get(id),i=fuel.length;items.delete(id);
    firewood[i].setEnabled(false);resetLog(i);supportDirty=true;
    if(showPot())settlePot();return item;
  }
  function settleConsumed(id){
    items.delete(id);
    const from=firewood.slice(1).map(part=>part.position.clone());
    for(let i=0;i<firewood.length;i++){
      resetLog(i);firewood[i].setEnabled(i<fuel.length);
      if(i<fuel.length)animation[i]={age:0,celebrate:false,from:from[i]};
    }
    if(showPot())settlePot();
  }
  function update(dt){
    if(!campfire.isEnabled())return;
    const consumed=rules.advance(state,dt);if(consumed!==null)settleConsumed(consumed);
    for(let i=0;i<fuel.length;i++){
      const f=fuel[i],part=firewood[i],a=animation[i];
      if(!state.lit&&!a)continue;
      supportDirty=true;
      const dark=clamp((1-f.remaining)*.88+f.exposure*.23,0,1);
      // Warm, readable charcoal: tint the existing bark to this explicit floor.
      part.material.diffuseColor.set(lerp(1,.45,dark),lerp(1,.42,dark),lerp(1,.38,dark));
      const sheen=lerp(.12,.035,dark);part.material.specularColor.set(sheen,sheen,sheen);
      // Charred wood thins progressively as it is consumed.
      let shrink=1-.30*(1-f.remaining),hop=0,wobble=0,pop=1,slide=0;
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
    if(potMotion){
      potMotion.age+=dt;const t=clamp(potMotion.age/.48,0,1),decay=1-t;
      cookingPot.rotation.set(.09*Math.sin(5*Math.PI*t)*decay,state.potYaw,.12*Math.sin(4*Math.PI*t)*decay);
      cookingPot.scaling.setAll(potScale*(1+.055*Math.sin(Math.PI*t)*decay));
      if(t===1){cookingPot.rotation.set(0,state.potYaw,0);cookingPot.scaling.setAll(potScale);potMotion=null;}
    }
    const warm=state.lit?.6:state.ember*state.ember;
    if(warm!==lastWarm){lastWarm=warm;ashMaterial.emissiveColor.set(.20*warm,.048*warm,.006*warm);}
    if(showPot())seatPot();
    if(showPot())clip.d=-(campfire.position.y+scale*(cookingPot.position.y+potFloorY*potScale)-.015);
  }
  const light=()=>rules.light(state),toggle=()=>rules.toggle(state);
  syncPot();
  return {root:campfire,outlineParts:[...ring,ash,...firewood,cookingPot],scale,radius:1.15*scale,cooking,groundContacts,
    nextFuel,addFuel,takeFuel,nextPot,placePot,takePot,setStudy,update,light,toggle,
    get potItem(){return items.get(state.potId)??null;},get potVisible(){return showPot();},get fuelCount(){return fuel.length;},get lit(){return state.lit;},get strength(){return rules.strength(state);},get ember(){return state.ember;}};
}
