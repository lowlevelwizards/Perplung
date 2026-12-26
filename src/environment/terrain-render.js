import { groundY,campExtent,terrainExtent,dirtMask,dirtMaskSize,terrainTileDescriptors,terrainTileData,terrainBackdropData,waterTileHasWater } from "./terrain.js";
import { sceneMeshBounds } from "./streaming/mesh-bounds.js";
import { createGrassGroundTexture } from "./grass.js";

// One opaque StandardMaterial and one mask. World-space UVs preserve the
// existing textures/painted trails across tiles and future LOD swaps.
export function createTerrainRenderer(scene,lods,coverageMask=dirtMask){
  const B=BABYLON;
  function asset(name){
    const url=new URL("../../assets/textures/"+name+".webp",import.meta.url),fresh=new URL(import.meta.url).searchParams.get("_fresh");
    if(fresh)url.searchParams.set("_fresh",fresh);
    return url.href;
  }
  const grass=createGrassGroundTexture(scene,asset("grass"));
  grass.wrapU=grass.wrapV=B.Texture.WRAP_ADDRESSMODE;
  grass.uScale=grass.vScale=12.5;grass.anisotropicFilteringLevel=4;
  const dirt=new B.Texture(asset("dirt"),scene,false,true,B.Texture.TRILINEAR_SAMPLINGMODE);
  dirt.wrapU=dirt.wrapV=B.Texture.WRAP_ADDRESSMODE;dirt.anisotropicFilteringLevel=4;
  const engine=scene.getEngine();
  let mask;
  if(engine.webGLVersion>=2&&B.RawTexture.CreateRTexture)mask=B.RawTexture.CreateRTexture(coverageMask,dirtMaskSize,dirtMaskSize,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE,B.Constants.TEXTURETYPE_UNSIGNED_BYTE);
  else{
    const pixels=new Uint8Array(coverageMask.length*4);
    for(let i=0;i<coverageMask.length;i++){pixels[i*4]=pixels[i*4+1]=pixels[i*4+2]=coverageMask[i];pixels[i*4+3]=255;}
    mask=B.RawTexture.CreateRGBATexture(pixels,dirtMaskSize,dirtMaskSize,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE);
  }
  mask.wrapU=mask.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  const material=new B.StandardMaterial("shared terrain surface",scene);
  material.diffuseTexture=grass;material.specularColor=B.Color3.Black();material.backFaceCulling=false;
  material.transparencyMode=B.Material.MATERIAL_OPAQUE;
  let grassTint=B.Color3.White(),dirtTint=B.Color3.White(),active=false;
  class TerrainSurface extends B.MaterialPluginBase{
    constructor(){super(material,"terrain surface",220,{},true,true);}
    getClassName(){return "TerrainSurface";}
    isReadyForSubMesh(){return dirt.isReady()&&mask.isReady();}
    getSamplers(names){names.push("terrainDirt","terrainMask");}
    getUniforms(){return {externalUniforms:["terrainGrassTint","terrainDirtTint"]};}
    getActiveTextures(textures){textures.push(dirt,mask);}
    hasTexture(texture){return texture===dirt||texture===mask;}
    getCustomCode(stage){
      if(stage!=="fragment")return null;
      return {CUSTOM_FRAGMENT_DEFINITIONS:`
        uniform sampler2D terrainDirt;
        uniform sampler2D terrainMask;
        uniform vec3 terrainGrassTint;
        uniform vec3 terrainDirtTint;
      `,CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`
        vec2 terrainUV=(vPositionW.xz+vec2(${terrainExtent.toFixed(1)}))/${(terrainExtent*2).toFixed(1)};
        float cover=0.0;
        if(all(greaterThanEqual(terrainUV,vec2(0.0))) && all(lessThan(terrainUV,vec2(1.0)))){
          cover=TEXRD(terrainMask,terrainUV).r;
        }
        // The same continuous coverage rendered and sampled by gameplay.
        if(cover>0.0){
          vec3 earth=TEXRD(terrainDirt,(vPositionW.xz+vec2(${campExtent.toFixed(1)}))*(0.25/4.4)).rgb;
          baseColor.rgb=mix(baseColor.rgb*terrainGrassTint,earth*terrainDirtTint,cover);
        }else{
          baseColor.rgb*=terrainGrassTint;
        }
      `};
    }
    bindForSubMesh(ubo,scene,engine,subMesh){
      const effect=subMesh.effect;
      effect?.setTexture("terrainDirt",dirt);effect?.setTexture("terrainMask",mask);
      effect?.setColor3("terrainGrassTint",grassTint);effect?.setColor3("terrainDirtTint",dirtTint);
    }
  }
  new TerrainSurface();
  const meshes=[];
  function make(name,data){
    const mesh=new B.Mesh(name,scene),vertexData=new B.VertexData();
    Object.assign(vertexData,data);vertexData.applyToMesh(mesh);
    mesh.position.y=groundY;mesh.material=material;mesh.isPickable=true;mesh.receiveShadows=true;mesh.freezeWorldMatrix();
    mesh.metadata={terrain:true};meshes.push(mesh);sceneMeshBounds(scene).register(mesh);
    mesh.onDisposeObservable.addOnce(()=>{
      const i=meshes.indexOf(mesh);if(i>=0)meshes.splice(i,1);
    });
    return mesh;
  }
  const tiles=terrainTileDescriptors().map(tile=>{
    const b=tile.bounds;
    // Wet tiles retain the exact shoreline lattice even at distance.
    // A coarse approximation could otherwise rise through the water.
    const wet=waterTileHasWater(tile);
    const fallback=make("terrain "+tile.key+" distant",terrainTileData(tile,wet?1:8));
    const entry=wet?{mesh:fallback,fallback}:lods.registerDescriptor({min:[b.minX,-4,b.minZ],max:[b.maxX,4,b.maxZ]},
      level=>make("terrain "+tile.key+(level?" L"+level:""),terrainTileData(tile,wet?1:2**level)),{size:.07,protect:9,fallback});
    return {tile,entry};
  });
  const backdrop=make("terrain horizon",terrainBackdropData());backdrop.metadata.horizon=true;
  // Keep terrain geometry and appearance ownership here. Gameplay's plain
  // height/surface functions remain independent of camera and rendering.
  return {meshes,tiles,material,isMesh:m=>m?.metadata?.terrain===true,isEnabled:()=>active,
    setEnabled(value){active=value;backdrop.setEnabled(value);for(const t of tiles)if(t.entry.mesh===t.entry.fallback&&t.entry.level==null)t.entry.mesh.setEnabled(value);},
    setTint(grassColor,dirtColor){grassTint=grassColor;dirtTint=dirtColor;},
    metrics:()=>({resident:tiles.filter(t=>t.entry.mesh!==t.entry.fallback).length,baseline:tiles.length,total:tiles.length,visible:tiles.filter(t=>t.entry.mesh&&scene.getActiveMeshes().contains(t.entry.mesh)).length})};
}
