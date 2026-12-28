// A small shared one-draw skinned animal rig. Species own shaped geometry
// and their pose curves; the renderer owns bone transforms and disposal.
export function createAnimalSkin(scene,label,names,geometry,material,min,max){
  const B=BABYLON,skeleton=new B.Skeleton(label+" rig",label+" rig",scene),bones={};
  for(const name of names)bones[name]=new B.Bone(name,skeleton,null,B.Matrix.Identity());
  const mesh=new B.Mesh(label,scene),data=new B.VertexData();Object.assign(data,geometry);data.applyToMesh(mesh);
  mesh.skeleton=skeleton;mesh.numBoneInfluencers=1;mesh.material=material;mesh.isPickable=false;mesh.metadata={wildlife:true};
  mesh.setBoundingInfo(new B.BoundingInfo(new B.Vector3(...min),new B.Vector3(...max)));
  const v=new B.Vector3(),scale=new B.Vector3(),q=new B.Quaternion(),local=B.Space.LOCAL;
  function set(name,x,y,z,sx=1,sy=1,sz=1,yaw=0,pitch=0,roll=0){
    const b=bones[name];v.set(x,y,z);b.setPosition(v,local);scale.set(sx,sy,sz);b.setScale(scale);
    B.Quaternion.RotationYawPitchRollToRef(yaw,pitch,roll,q);b.setRotationQuaternion(q,local);
  }
  function segment(name,a,b,sign,width=1){
    const dx=(b[0]-a[0])*sign,dy=b[1]-a[1],dz=b[2]-a[2],d=Math.hypot(dx,dy,dz)||1;
    const bone=bones[name];v.set((a[0]+b[0])*sign*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5);bone.setPosition(v,local);
    scale.set(width,width,d*1.36);bone.setScale(scale);
    if(dz/d<-.9999)q.set(0,1,0,0);else q.set(-dy/d,dx/d,0,1+dz/d).normalize();
    bone.setRotationQuaternion(q,local);
  }
  return {mesh,skeleton,set,segment,dispose(){mesh.dispose();skeleton.dispose();}};
}
