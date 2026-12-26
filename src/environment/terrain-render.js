import { groundY,campExtent,terrainExtent,dirtMask,rockMask,dirtMaskSize,terrainTileDescriptors,terrainTileData,terrainBackdropData,waterTileHasWater,terrainTileHasRelief } from "./terrain.js";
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
  // Green stores rock exposure beside the existing dirt coverage.
  // WebGL2 uses two bytes/texel, WebGL1 falls back to the existing RGBA path.
  const rg=engine.webGLVersion>=2&&B.Constants.TEXTUREFORMAT_RG!==undefined,channels=rg?2:4;
  const pixels=new Uint8Array(coverageMask.length*channels);
  for(let i=0;i<coverageMask.length;i++){
    pixels[i*channels]=coverageMask[i];pixels[i*channels+1]=rockMask[i];
    if(!rg)pixels[i*channels+3]=255;
  }
  const mask=rg?new B.RawTexture(pixels,dirtMaskSize,dirtMaskSize,B.Constants.TEXTUREFORMAT_RG,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE,B.Constants.TEXTURETYPE_UNSIGNED_BYTE):
    B.RawTexture.CreateRGBATexture(pixels,dirtMaskSize,dirtMaskSize,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE);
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
        vec2 exposure=vec2(0.0);
        if(all(greaterThanEqual(terrainUV,vec2(0.0))) && all(lessThan(terrainUV,vec2(1.0)))){
          exposure=TEXRD(terrainMask,terrainUV).rg;
        }
        // The same continuous coverage rendered and sampled by gameplay.
        if(exposure.r>0.0){
          vec2 earthUV=(vPositionW.xz+vec2(${campExtent.toFixed(1)}))*(0.25/4.4);
          // On a cliff, project the existing texture up the face rather
          // than stretching its flat xz projection over six vertical metres.
          // One sample, no extra texture or material/pass.
          float face=clamp(exposure.g/max(exposure.r,.001),0.0,1.0);
          if(face>.001){
            float along=abs(normalW.x)>abs(normalW.z)?vPositionW.z:vPositionW.x;
            vec2 cliffUV=vec2(along+sin(vPositionW.y*.78)*.48,vPositionW.y)*.13;
            earthUV=mix(earthUV,cliffUV,face*smoothstep(.18,.64,1.0-abs(normalW.y)));
          }
          vec3 earth=TEXRD(terrainDirt,earthUV).rgb;
          // Broad mineral patches, chipped discontinuous strata and
          // subtle scuffs derived from the same illustrated dirt texture.
          if(face>.001){
            vec3 p=vPositionW;
            float pigment=dot(earth,vec3(.30,.56,.14));
            float warp=sin(p.x*.63+p.z*.74)*1.1+sin(p.x*1.65-p.z*1.31)*.46;
            float phase=p.y*7.8+warp;
            float fracture=sin(p.x*1.8+p.z*1.45+p.y*.82);
            float strata=smoothstep(.75,.97,sin(phase))*smoothstep(-.25,.65,fracture);
            float seam=smoothstep(.87,.99,sin(phase-.8))*smoothstep(-.5,.6,fracture);
            float mineralPatch=smoothstep(-.50,.57,sin(p.x*1.14+p.z*.76+p.y*.59)+sin(p.z*.89-p.y*1.50)*.63);
            float scuff=smoothstep(.48,.79,pigment);
            vec3 rock=mix(vec3(.48,.51,.54),vec3(.69,.60,.48),mineralPatch);
            rock*=.73+pigment*.48+strata*.12-seam*.09+scuff*.045;
            earth=mix(earth*terrainDirtTint,rock,face);
          }else earth*=terrainDirtTint;
          baseColor.rgb=mix(baseColor.rgb*terrainGrassTint,earth,exposure.r);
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
    // Water and prominent relief retain exact lattice geometry even at
    // distance, so coarse approximations never erase cliffs or shorelines.
    const exact=waterTileHasWater(tile)||terrainTileHasRelief(tile);
    const fallback=make("terrain "+tile.key+" distant",terrainTileData(tile,exact?1:8));
    const entry=exact?{mesh:fallback,fallback}:lods.registerDescriptor({min:[b.minX,tile.minY,b.minZ],max:[b.maxX,tile.maxY,b.maxZ]},
      level=>make("terrain "+tile.key+(level?" L"+level:""),terrainTileData(tile,2**level)),{size:.07,protect:9,fallback});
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
