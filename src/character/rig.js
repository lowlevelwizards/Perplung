import { stanceDimensions } from "../game/motor.js";
import { createLimbIK } from "./ik.js";

// One bind pose for body, garments and equipment. Y up, front -Z;
// X is lateral, origin at the soles. Distances are in scene world units.
export const characterHeight = 1.65;
export const headDepthScale = 1.20;
const {hipY,ankleY,width,spineY,chestY,shoulderY,shoulderX,upperArm,forearm}=stanceDimensions;
export const joints = {
  pelvis: [null, [0,hipY,0]],
  spine: ["pelvis", [0,spineY,0]],
  chest: ["spine", [0,chestY,0]],
  neck: ["chest", [0,.94,0]],
  head: ["neck", [0,1.00,0]],
  shoulderL: ["chest", [shoulderX,shoulderY,0]],
  elbowL: ["shoulderL", [shoulderX+upperArm,shoulderY,0]],
  wristL: ["elbowL", [shoulderX+upperArm+forearm,shoulderY,0]],
  handL: ["wristL", [shoulderX+upperArm+forearm+.065,shoulderY,0]],
  shoulderR: ["chest", [-shoulderX,shoulderY,0]],
  elbowR: ["shoulderR", [-(shoulderX+upperArm),shoulderY,0]],
  wristR: ["elbowR", [-(shoulderX+upperArm+forearm),shoulderY,0]],
  handR: ["wristR", [-(shoulderX+upperArm+forearm+.065),shoulderY,0]],
  hipL: ["pelvis", [width,hipY,0]],
  kneeL: ["hipL", [width,.245,0]],
  ankleL: ["kneeL", [width,ankleY,0]],
  footL: ["ankleL", [width,.045,-.05]],
  hipR: ["pelvis", [-width,hipY,0]],
  kneeR: ["hipR", [-width,.245,0]],
  ankleR: ["kneeR", [-width,ankleY,0]],
  footR: ["ankleR", [-width,.045,-.05]]
};

export function createCharacterRig(scene) {
  const B = BABYLON, skeleton = new B.Skeleton("character rig", "character-rig", scene);
  const bones = {};
  for (const [name, [parent, point]] of Object.entries(joints)) {
    const origin = parent ? joints[parent][1] : [0,0,0];
    bones[name] = new B.Bone(name, skeleton, parent ? bones[parent] : null,
      B.Matrix.Translation(...point.map((n,i)=>n-origin[i])));
  }
  // Four lightweight garment-only bones are children of the pelvis, so
  // the leg IK and collision never depend on the clothing. A translated
  // panel makes room for a lifted thigh without folding the hem into the belt.
  for(const side of ["L","R"])for(const panel of ["tunicFront","tunicBack"]){
    const name=panel+side;
    bones[name]=new B.Bone(name,skeleton,bones.pelvis,B.Matrix.Identity());
  }
  const drapeQuaternion=new B.Quaternion(),down=new B.Vector3(0,-1,0),thighDirection=new B.Vector3(),drapeOffset=new B.Vector3();
  function updateTunicDrape(side){
    const sign=side==="L"?1:-1;
    bones["hip"+side].getRotationQuaternionToRef(B.Space.LOCAL,null,drapeQuaternion);
    down.rotateByQuaternionToRef(drapeQuaternion,thighDirection);
    const outward=Math.max(0,sign*thighDirection.x);
    for(let direction=-1;direction<=1;direction+=2){
      const flex=Math.max(0,direction*thighDirection.z);
      drapeOffset.set(sign*(.025*flex+.04*outward),.075*flex*flex,direction*.125*flex);
      bones[(direction<0?"tunicFront":"tunicBack")+side].setPosition(drapeOffset,B.Space.LOCAL);
    }
  }
  // Equipment attaches to the same bones that move the skin and garments.
  function createSockets(mesh) {
    const definitions = {
      headwear: ["head", [0,.65,0]],
      facewear: ["head", [0,.27,-.26*headDepthScale]],
      neckwear: ["neck", [0,.025,0]],
      chest: ["chest", [0,0,-.184]],
      back: ["chest", [0,0,.165]],
      waist: ["spine", [0,-.04,0]],
      handL: ["handL", [.012,-.024,0]],
      handR: ["handR", [-.012,-.024,0]],
      footL: ["footL", [0,-.045,0]],
      footR: ["footR", [0,-.045,0]]
    };
    return Object.fromEntries(Object.entries(definitions).map(([name,[bone,offset]])=>{
      const socket = new B.TransformNode("socket "+name,scene);
      socket.attachToBone(bones[bone],mesh);
      socket.position.set(...offset);
      return [name,socket];
    }));
  }
  function setPose(pose) {
    skeleton.returnToRest();
    const relaxed = pose !== "bind";
    for (const [side,sign] of [["L",1],["R",-1]]) {
      bones["shoulder"+side].setRotation(new B.Vector3(0,0,relaxed ? -sign*.98 : 0),B.Space.LOCAL);
      bones["elbow"+side].setRotation(new B.Vector3(0,relaxed ? sign*.12 : 0,0),B.Space.LOCAL);
    }
  }
  const jointDefaults={shoulder:34,elbow:7,hip:0,knee:0,ankle:0};
  function setJointAngles(side, angles) {
    const sign=side==="L"?1:-1, rad=Math.PI/180;
    const rotate=(name,x,y,z)=>bones[name+side].setRotation(new B.Vector3(x*rad,y*rad,z*rad),B.Space.LOCAL);
    rotate("shoulder",0,0,sign*(angles.shoulder-90));
    rotate("elbow",0,sign*angles.elbow,0);
    rotate("hip",angles.hip,0,0);
    rotate("knee",-angles.knee,0,0);
    rotate("ankle",angles.ankle,0,0);
    updateTunicDrape(side);
    skeleton.computeAbsoluteMatrices();
  }
  const rig={ skeleton, bones, createSockets, setPose, jointDefaults, setJointAngles,updateTunicDrape };
  rig.ik=createLimbIK(rig,joints);
  return rig;
}
