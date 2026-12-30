import {generatedRGBA,generatedRG} from "./procedural-textures.js";
import { groundY,campExtent,terrainExtent,dirtMask,rockMask,dirtMaskSize,terrainTileDescriptors,terrainTileData,terrainBackdropData,waterTileHasWater,terrainTileHasRelief } from "./terrain.js";
import { sceneMeshBounds } from "./streaming/mesh-bounds.js";
import { createGrassGroundTexture } from "./grass.js";
import {createCliffTexture} from "./terrain-detail.js";

// One opaque StandardMaterial and one mask. World-space UVs preserve the
// existing textures/painted trails across tiles and future LOD swaps.
export function createTerrainRenderer(scene,lods,coverageMask=dirtMask,mineralMask=rockMask){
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
  const cliff=createCliffTexture(scene),engine=scene.getEngine();
  // Green stores rock exposure beside the existing dirt coverage.
  // WebGL2 uses two bytes/texel, WebGL1 falls back to the existing RGBA path.
  const rg=engine.webGLVersion>=2&&B.Constants.TEXTUREFORMAT_RG!==undefined,channels=rg?2:4;
  const pixels=new Uint8Array(coverageMask.length*channels);
  for(let i=0;i<coverageMask.length;i++){
    pixels[i*channels]=coverageMask[i];pixels[i*channels+1]=mineralMask[i];
    if(!rg)pixels[i*channels+3]=255;
  }
  const mask=rg?generatedRG(pixels,dirtMaskSize,dirtMaskSize,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE,true):
    generatedRGBA(pixels,dirtMaskSize,dirtMaskSize,scene,true,false,B.Texture.BILINEAR_SAMPLINGMODE,true);
  mask.wrapU=mask.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  const material=new B.StandardMaterial("shared terrain surface",scene);
  material.diffuseTexture=grass;material.specularColor=B.Color3.Black();material.backFaceCulling=false;
  material.transparencyMode=B.Material.MATERIAL_OPAQUE;
  let grassTint=B.Color3.White(),dirtTint=B.Color3.White(),active=false;
  class TerrainSurface extends B.MaterialPluginBase{
    constructor(){super(material,"terrain surface",220,{},true,true);}
    getClassName(){return "TerrainSurface";}
    isReadyForSubMesh(){return dirt.isReady()&&mask.isReady()&&cliff.isReady();}
    getSamplers(names){names.push("terrainDirt","terrainMask","terrainCliff");}
    getUniforms(){return {externalUniforms:["terrainGrassTint","terrainDirtTint"]};}
    getActiveTextures(textures){textures.push(dirt,mask,cliff);}
    hasTexture(texture){return texture===dirt||texture===mask||texture===cliff;}
    getCustomCode(stage){
      if(stage!=="fragment")return null;
      return {CUSTOM_FRAGMENT_DEFINITIONS:`
        uniform sampler2D terrainDirt;
        uniform sampler2D terrainMask;
        uniform sampler2D terrainCliff;
        uniform vec3 terrainGrassTint;
        uniform vec3 terrainDirtTint;
      `,CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`
        vec2 terrainUV=(vPositionW.xz+vec2(${terrainExtent.toFixed(1)}))/${(terrainExtent*2).toFixed(1)};
        vec2 exposure=vec2(0.0);
        if(all(greaterThanEqual(terrainUV,vec2(0.0))) && all(lessThan(terrainUV,vec2(1.0)))){
          exposure=TEXRD(terrainMask,terrainUV).rg;
        }
        // Render-only relief continuity, based on the original surface mask.
        if(exposure.r>0.0){
          vec2 earthUV=(vPositionW.xz+vec2(${campExtent.toFixed(1)}))*(0.25/4.4);
          float face=clamp(exposure.g/max(exposure.r,.001),0.0,1.0);
          vec3 earth=TEXRD(terrainDirt,earthUV).rgb*terrainDirtTint;
          if(face>.001){
            // Rock art is projected vertically, not stretched out of a
            // horizontal dirt tile. Blend projections only near diagonal
            // slopes, avoiding a visible axis-switch seam.
            vec3 p=vPositionW;
            float blend=smoothstep(.38,.62,abs(normalW.x)/max(.001,abs(normalW.x)+abs(normalW.z)));
            vec2 uvX=vec2(p.z,p.y)*vec2(.155,.18),uvZ=vec2(p.x,p.y)*vec2(.155,.18)+vec2(.29,.13);
            vec3 rock;
            if(blend<.001)rock=TEXRD(terrainCliff,uvZ).rgb;
            else if(blend>.999)rock=TEXRD(terrainCliff,uvX).rgb;
            else rock=mix(TEXRD(terrainCliff,uvZ).rgb,TEXRD(terrainCliff,uvX).rgb,blend);
            // A subtle large-scale mineral hue variation breaks repetition.
            float pigment=.5+.5*sin(p.x*.39+p.z*.28+p.y*.57);
            rock*=mix(vec3(.96,.99,1.015),vec3(1.05,1.025,.965),pigment);
            // Upward-facing shoulders catch the warm stone pigment;
            // steep faces remain cool slate, even in the same sunlight.
            rock*=mix(vec3(.95,.985,1.018),vec3(1.075,1.045,.955),smoothstep(.22,.94,abs(normalW.y)));
            earth=mix(earth,rock,smoothstep(.04,.86,face));
            // Interrupt the airbrushed green/dirt boundary with little
            // irregular scallops. The original coverage still owns gameplay.
            float edge=4.0*exposure.r*(1.0-exposure.r);
            float fringe=sin(p.x*12.0+p.z*7.0)+.45*sin(p.z*20.0-p.x*13.0);
            exposure.r=clamp(exposure.r+fringe*.11*edge*smoothstep(.001,.25,face),0.0,1.0);
          }
          baseColor.rgb=mix(baseColor.rgb*terrainGrassTint,earth,exposure.r);
        }else{
          baseColor.rgb*=terrainGrassTint;
        }
      `};
    }
    bindForSubMesh(ubo,scene,engine,subMesh){
      const effect=subMesh.effect;
      effect?.setTexture("terrainDirt",dirt);effect?.setTexture("terrainMask",mask);effect?.setTexture("terrainCliff",cliff);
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
  return {meshes,tiles,material,cliffTexture:cliff,dirtTexture:dirt,isMesh:m=>m?.metadata?.terrain===true,isEnabled:()=>active,
    setEnabled(value){active=value;backdrop.setEnabled(value);for(const t of tiles)if(t.entry.mesh===t.entry.fallback&&t.entry.level==null)t.entry.mesh.setEnabled(value);},
    setTint(grassColor,dirtColor){grassTint=grassColor;dirtTint=dirtColor;},
    metrics:()=>({resident:tiles.filter(t=>t.entry.mesh!==t.entry.fallback).length,baseline:tiles.length,total:tiles.length,visible:tiles.filter(t=>t.entry.mesh&&scene.getActiveMeshes().contains(t.entry.mesh)).length})};
}
