// A single shared inverted-hull material. Only selected meshes get a proxy;
// all ordinary props remain in their existing thin-instance batches.
export function createOutlines(scene){
  const B=BABYLON;
  const shader={
    vertexSource:`precision highp float;
      attribute vec3 position; attribute vec3 normal;
      uniform mat4 worldViewProjection; uniform vec2 pixelSize;
      void main(){
        vec4 p=worldViewProjection*vec4(position,1.0);
        vec4 q=worldViewProjection*vec4(position+normal*.1,1.0);
        vec2 d=(q.xy/q.w-p.xy/p.w)/pixelSize;
        p.xy+=normalize(d+vec2(.000001))*pixelSize*p.w;
        gl_Position=p;
      }`,
    fragmentSource:`precision highp float; uniform vec3 tint;
      void main(){gl_FragColor=vec4(tint,1.0);}`
  };
  function makeMaterial(name,color){
    const material=new B.ShaderMaterial(name,scene,shader,{attributes:["position","normal"],uniforms:["worldViewProjection","pixelSize","tint"]});
    material.backFaceCulling=true;material.cullBackFaces=false;material.disableDepthWrite=true;
    material.setColor3("tint",color);return material;
  }
  const white=makeMaterial("white selection outline",B.Color3.White()),amber=makeMaterial("amber selection outline",B.Color3.FromHexString("#FFD264"));
  let width=0,height=0;
  scene.onBeforeRenderObservable.add(()=>{
    const canvas=scene.getEngine().getRenderingCanvas(),w=canvas.clientWidth,h=canvas.clientHeight;
    if(w===width&&h===height)return;
    width=w;height=h;
    for(const m of [white,amber])m.setVector2("pixelSize",new B.Vector2(3.8/Math.max(1,w),3.8/Math.max(1,h)));
  });
  function proxy(source,name){
    const mesh=new B.Mesh(name,scene);source.geometry.applyToMesh(mesh);
    mesh.material=white;mesh.isPickable=false;mesh.setEnabled(false);mesh.renderingGroupId=1;
    mesh.alwaysSelectAsActiveMesh=true;
    mesh.metadata={amber:false};let flag=-1;
    return {
      show(matrix,ready=false){
        if(mesh.metadata.amber!==ready){mesh.metadata.amber=ready;mesh.material=ready?amber:white;}
        if(flag!==matrix.updateFlag){flag=matrix.updateFlag;mesh.freezeWorldMatrix(matrix);}
        if(!mesh.isEnabled())mesh.setEnabled(true);
      },
      hide(){if(mesh.isEnabled())mesh.setEnabled(false);}
    };
  }
  return {proxy};
}
