import { transformedYRange } from "../geometry.js";
import { stickSize } from "../objects/stick.js";
import { potFloorY } from "../objects/pot.js";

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

  // Five intentional stacking positions; the pit begins genuinely empty.
  const canonical=[stickSize.length/scale,stickSize.thickness/scale,stickSize.thickness/scale];
  const stack=[
    [[-.02,.17,-.15],[.95,.08,.025]],
    [[.02,.17,.15],[-.88,-.10,-.035]],
    [[-.14,.36,.015],[.80,1.48,.04]],
    [[.14,.36,-.015],[-.66,1.64,-.035]],
    [[0,.53,0],[.85,.74,.02]]
  ];
  const firewood=stack.map(([pos,rot],i)=>{
    const part=placeCampfirePart(stick,"firewood "+i,pos,rot,canonical);
    part.setEnabled(false);return part;
  });
  const animation=Array(5).fill(null),fuel=[];
  let fuelCount=0,lit=false;
  function nextFuel(){
    if(fuelCount>=5)return null;
    return {index:fuelCount,matrix:firewood[fuelCount].computeWorldMatrix(true).clone()};
  }
  function addFuel(reservation,item){
    if(!reservation||reservation.index!==fuelCount||fuelCount>=5)return false;
    firewood[fuelCount].setEnabled(true);animation[fuelCount]={age:0,celebrate:false};
    fuel.push(item);fuelCount++;
    if(fuelCount===3)for(let i=0;i<3;i++)animation[i]={age:-i*.045,celebrate:true};
    return true;
  }
  function takeFuel(){
    if(lit||fuelCount===0||fuelCount>=3)return null;
    const item=fuel.pop();
    if(!item)return null;
    const i=--fuelCount,part=firewood[i],[pos,rot]=stack[i];
    animation[i]=null;part.setEnabled(false);part.position.set(...pos);part.rotation.set(...rot);part.scaling.set(...canonical);
    return item;
  }
  function update(dt){
    for(let i=0;i<fuelCount;i++){
      const a=animation[i];if(!a)continue;
      a.age+=dt;if(a.age<0)continue;
      const t=Math.min(1,a.age/(a.celebrate?.58:.43)),decay=(1-t);
      const [pos,rot]=stack[i],part=firewood[i],wave=Math.sin(Math.PI*t);
      part.position.set(pos[0],pos[1]+(a.celebrate?.18:.12)*Math.abs(Math.sin(Math.PI*2*t))*decay,pos[2]);
      part.rotation.set(rot[0]+.13*Math.sin(5*Math.PI*t)*decay,rot[1]+.12*Math.sin(4*Math.PI*t)*decay,rot[2]+.12*Math.sin(6*Math.PI*t)*decay);
      part.scaling.set(...canonical.map(v=>v*(1+.14*wave*decay)));
      if(t===1){part.position.set(...pos);part.rotation.set(...rot);part.scaling.set(...canonical);animation[i]=null;}
    }
  }
  function light(){if(fuelCount<3||lit)return false;lit=true;return true;}
  function toggle(){if(lit){lit=false;return true;}return light();}
  const cooking = pot.createCookingVariant();
  const cookingPot = cooking.mesh;
  cookingPot.parent = campfire;
  cookingPot.position.y = 0.76;
  cookingPot.scaling.setAll(1.12);

  // Cooking-only wood clipping plane, just below the interior floor.
  const cookingWoodMaterial = material.clone("cooking wood");
  const floorY=campfire.position.y+scale*(cookingPot.position.y+potFloorY*cookingPot.scaling.y);
  cookingWoodMaterial.clipPlane = new BABYLON.Plane(0, 1, 0, -(floorY - 0.015));

  function setCookingWood(potOn) {
    firewood.forEach(part => { part.material = potOn ? cookingWoodMaterial : material; });
  }
  return {root:campfire,outlineParts:[...ring,ash,...firewood],scale,radius:1.15*scale,cooking,groundContacts,setCookingWood,nextFuel,addFuel,takeFuel,update,light,toggle,get fuelCount(){return fuelCount;},get lit(){return lit;}};
}
