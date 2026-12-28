import {generatedRGBA} from "./procedural-textures.js";
import { terrainHeight } from "./terrain.js";
import { foliageLayers,foliagePoint,foliageSurface,berryFoliage,shrubFoliage,isBlackberryBush } from "./foliage-shape.js";
import { plantRenderer } from "./plant-render.js";
import { attachWind,treeWindWeight,bushWindWeights } from "./wind.js";
import { randomStream } from "./generation.js";
import { setGloss } from "../materials.js";
import { treeSpecies } from "./wood-geometry.js";

// Four leaf tiles plus a solid pigment tile. Rectangular power-of-two
// atlas; no per-species material or separate decoration draw.
const tile=128,atlasWidth=512,atlasHeight=256,atlasCells={oak:[0,0],berry:[1,0],hazel:[0,1],elder:[1,1],solid:[2,0],shrub:[2,1]};
const atlasUV=(kind,u,v)=>{const [x,y]=atlasCells[kind];return [(x*tile+.5+u*(tile-1))/atlasWidth,(y*tile+.5+v*(tile-1))/atlasHeight];};
const solidUV=atlasUV("solid",.5,.5);
// Broad overlapping painted leaf silhouettes, shared by every card.
// No tiny veins or scattered sprite objects; the silhouette does the work.
function leafTexture(scene){
  const canvas=document.createElement("canvas");
  canvas.width=atlasWidth;canvas.height=atlasHeight;
  const ctx=canvas.getContext("2d");
  function swatch(kind){
    const berry=kind==="berry",hazel=kind==="hazel",elder=kind==="elder",[cx,cy]=atlasCells[kind],ox=cx*tile,oy=cy*tile;
    const random=randomStream(40217),palette=berry?berryFoliage.leafColors:kind==="shrub"?shrubFoliage.leafColors:treeSpecies[kind].leafColors;
    ctx.save();ctx.translate(ox,oy);ctx.beginPath();ctx.rect(0,0,tile,tile);ctx.clip();
    function leaf(x,y,angle,length,width,color){
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);
      ctx.beginPath();ctx.moveTo(-length*.48,0);
      if(berry||elder||kind==="shrub"){
        ctx.bezierCurveTo(-length*.22,-width*.62,length*.08,-width*.59,length*.32,-width*.37);
        ctx.quadraticCurveTo(length*.44,-width*.22,length*.51,-width*.07);
        ctx.quadraticCurveTo(length*.55,0,length*.51,width*.07);
        ctx.quadraticCurveTo(length*.44,width*.22,length*.32,width*.37);
        ctx.bezierCurveTo(length*.08,width*.59,-length*.22,width*.62,-length*.48,0);
      }else if(hazel){
        // Rounded heart-shaped leaf with a tiny pointed tip, without oak lobes.
        const l=length,w=width;
        ctx.bezierCurveTo(-.56*l,-.29*w,-.35*l,-.60*w,-.10*l,-.53*w);
        ctx.bezierCurveTo(.18*l,-.57*w,.35*l,-.29*w,.54*l,0);
        ctx.bezierCurveTo(.35*l,.29*w,.18*l,.57*w,-.10*l,.53*w);
        ctx.bezierCurveTo(-.35*l,.60*w,-.56*l,.29*w,-.48*l,0);
      }else{
        // Oak leaf outline: a blunt rounded tip and three big rounded
        // lobes on each side, readable even when the card is distant.
        const l=length,w=width;
        ctx.bezierCurveTo(-.50*l,-.24*w,-.37*l,-.47*w,-.25*l,-.35*w);
        ctx.bezierCurveTo(-.32*l,-.58*w,-.03*l,-.66*w,.04*l,-.39*w);
        ctx.bezierCurveTo(.09*l,-.65*w,.34*l,-.57*w,.32*l,-.30*w);
        ctx.bezierCurveTo(.51*l,-.38*w,.58*l,-.14*w,.56*l,0);
        ctx.bezierCurveTo(.58*l,.14*w,.51*l,.38*w,.32*l,.30*w);
        ctx.bezierCurveTo(.34*l,.57*w,.09*l,.65*w,.04*l,.39*w);
        ctx.bezierCurveTo(-.03*l,.66*w,-.32*l,.58*w,-.25*l,.35*w);
        ctx.bezierCurveTo(-.37*l,.47*w,-.50*l,.24*w,-.48*l,0);
      }
      ctx.fillStyle=color;ctx.fill();ctx.restore();
    }
    if(elder){
      // A handful of broad compound leaf sprays, each with opposing
      // leaflet pairs and a terminal leaflet. Large readable silhouettes,
      // no fine veins or speckle.
      for(let ring=0;ring<2;ring++){
        const count=ring?4:8;
        for(let i=0;i<count;i++){
          const a=(i+.18*random())/count*2*Math.PI+(ring?.7:0),r=ring?14+random()*9:30+random()*4;
          ctx.save();ctx.translate(64+Math.cos(a)*r,64+Math.sin(a)*r);ctx.rotate(a);
          const color=palette[Math.floor(random()*palette.length)],length=ring?26:31,width=ring?17:19;
          for(const side of [-1,1]){
            leaf(-11,side*10,side*.93,length,width,color);
            leaf(5,side*8,side*.64,length*.93,width*.94,color);
          }
          leaf(19,0,0,length*.94,width*.92,color);ctx.restore();
        }
      }
      ctx.restore();return;
    }
    for(let ring=0;ring<2;ring++){
      const count=berry?(ring?7:11):hazel?(ring?5:9):(ring?5:10);
      for(let i=0;i<count;i++){
        const a=(i+.30*random())/count*Math.PI*2+(ring?.5:0),r=ring?18+random()*8:37+random()*5;
        leaf(64+Math.cos(a)*r,64+Math.sin(a)*r,a+(random()-.5)*1.36,
          berry?(ring?41+random()*7:42+random()*6):(ring?42+random()*7:43+random()*7),
          berry?(ring?29+random()*4:29+random()*6):(ring?32+random()*6:32+random()*8),
          palette[Math.floor(random()*palette.length)]);
      }
    }
    leaf(64,64,2.1,41,33,palette[2]);ctx.restore();
  }
  swatch("oak");swatch("berry");swatch("hazel");swatch("elder");swatch("shrub");
  // Solid white atlas cell: bush cores and small flower/fruit accents share the card material.
  ctx.fillStyle="#FFFFFF";ctx.fillRect(2*tile,0,tile,tile);
  const pixels=ctx.getImageData(0,0,atlasWidth,atlasHeight).data;
  for(let i=0;i<pixels.length;i+=4)if(!pixels[i+3]){pixels[i]=99;pixels[i+1]=159;pixels[i+2]=81;}
  const tex=generatedRGBA(new Uint8Array(pixels),atlasWidth,atlasHeight,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE,true);
  tex.hasAlpha=true;tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return {texture:tex,alpha:{pixels,width:atlasWidth,height:atlasHeight}};
}

export function createBushPatches(scene,groundY,rows,wind,resources,system,detail=0,lighting=null){
  const positions=[],normals=[],uvs=[],indices=[],colors=[],plants=[],plantShape=[],windData=[],cutawayRanges=[];
  for(const bush of rows){
    const first=indices.length;
    const crown=bush.y!=null;
    const {x,z,width,depth,height,layers,color,yaw}=bush;
    const plant={...bush,displayY:crown?bush.y:terrainHeight(x,z),contactRadius:crown||detail?0:Math.max(width,depth)*.61+.36,contactFrequency:17,contactDamping:.58};
    const tree=bush.windTree,kind=crown?bush.foliage:isBlackberryBush(bush)?"berry":"shrub",baseHex=crown?treeSpecies[kind].leaf:kind==="berry"?berryFoliage.leaf:shrubFoliage.leaf;
    const pigment=[parseInt(baseHex.slice(1,3),16)/255,parseInt(baseHex.slice(3,5),16)/255,parseInt(baseHex.slice(5,7),16)/255];
    const bottom=crown?bush.y-height*.64:groundY,top=crown?bush.y+height*.62:groundY+height;
    function addVertex(wx,wy,wz,localY,edge,uv,normal,card,accent=null,tier=null){
      positions.push(wx,wy,wz);normals.push(...normal);uvs.push(...uv);
      const {bend,main,flutter}=bushWindWeights(width,height,localY-groundY,edge);
      plantShape.push(plants.length,width*.22*bend,height*.14*bend,depth*.22*bend);
      const local=card?(crown?width*.028*(.28+.72*edge):flutter):0;
      windData.push(tree?.x??x,tree?.z??z,tree?treeWindWeight(tree,wy):main,detail>=2?0:local);
      const vertical=Math.max(0,Math.min(1,(localY-bottom)/(top-bottom)));
      // Actual card tier is the primary cue, with a local height blend
      // to avoid a hard band between successive overlapping cards.
      const t=tier==null?vertical:(crown?.14:.32)*vertical+(crown?.86:.68)*tier;
      const low=crown?[.61,.79,1.08]:[.58,.73,1.10],mid=[.98,1.0,1.0],high=crown?[1.22,1.15,.91]:[1.23,1.20,.99],u=t<.5?t*2:(t-.5)*2;
      const tint=accent?[1,1,1]:(t<.5?low:mid).map((v,k)=>v+((t<.5?mid:high)[k]-v)*u);
      for(let k=0;k<3;k++)colors.push(Math.min(1,color[k]*tint[k]*(accent?accent[k]:card?1:pigment[k]*(.96+.09*t))));
      colors.push(1);
    }
    // Keep the low shrub core, but remove opaque volumes from trees.
    // Overlapping curved card tiers carry the silhouette on their own.
    if(!crown){
      const n=detail===0?7:detail===1?6:5,base=positions.length/3,c=Math.cos(yaw),s=Math.sin(yaw);
      const cy=groundY+height*.47,
        rx=width*.35,rz=depth*.35,ry=height*.52;
      const coreVertex=(dx,dy,dz)=>{
        const wx=x+dx*c+dz*s,wz=z-dx*s+dz*c,localY=cy+dy,wy=localY+terrainHeight(wx,wz)-groundY;
        const ny=dy/ry,normal=[(dx/rx*c+dz/rz*s)*.53,Math.max(.25,.68+ny*.32),(-dx/rx*s+dz/rz*c)*.53];
        const l=Math.hypot(...normal);
        addVertex(wx,wy,wz,localY,0,solidUV,normal.map(v=>v/l),false);
      };
      const rings=detail===0?[[-.38,.91],[.46,.81]]:[[.02,.94]];
      coreVertex(0,-ry,0);
      for(const [v,r] of rings)for(let j=0;j<n;j++){const a=j/n*Math.PI*2;coreVertex(Math.cos(a)*rx*r,v*ry,Math.sin(a)*rz*r);}
      const tip=positions.length/3;coreVertex(0,ry*.92,0);
      for(let j=0;j<n;j++){
        const a=base+1+j,b=base+1+(j+1)%n;
        indices.push(base,b,a);
        if(rings.length===2){indices.push(a,b,b+n,a,b+n,a+n,a+n,b+n,tip);}
        else indices.push(a,b,tip);
      }
    }
    const shapes=foliageLayers(bush,groundY);
    for(const shape of shapes){
      const {layer,t}=shape;
      const selected=detail===0||detail===1&&(layer===Math.floor(layers/2)||layer===layers-1||crown&&layer===0)||detail>=2&&(layer===layers-1||crown&&detail===2&&layer===0);
      if(!selected)continue;
      const start=positions.length/3,segments=detail?2:crown?3:4,stride=segments+1;
      for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){
        const u=col/segments,v=row/segments,{x:wx,y:wy,z:wz,localY:y,edge,normal}=foliagePoint(shape,u,v,true);
        // Soft analytic normals shade whole curves rather than individual triangles.
        addVertex(wx,wy,wz,y,edge,atlasUV(kind,u,v),normal??[0,1,0],true,null,t);
        if(row<segments&&col<segments){const n=start+row*stride+col;indices.push(n,n+stride,n+stride+1,n,n+stride+1,n+1);}
      }
    }
    if(crown&&bush.decoration){
      // Flattened flower buttons or rounded berries, attached to the
      // actual moving upper/edge card. Reuse the solid atlas cell and
      // batch wind/cutaway attributes; no additional meshes or materials.
      const flower=bush.decoration==="flowers",random=randomStream(bush.seed^0x95271),topCard=shapes.at(-1);
      const n=detail?5:7,spokes=detail>=2?3:detail===1?5:7,
        cream=[1,.93,.70],butter=[.95,.85,.57],purple=[.30,.17,.36],plum=[.43,.25,.48];
      function button(center,rx,ry,rz,pigment){
        const start=positions.length/3,level=detail>=2?[[0,1]]:[[-.4,.85],[.42,.86]];
        const vertex=(dx,dy,dz)=>{
          const normal=[dx/rx,dy/ry,dz/rz],l=Math.hypot(...normal)||1;
          addVertex(center.x+dx,center.y+dy,center.z+dz,center.y+dy,0,solidUV,normal.map(v=>v/l),false,pigment);
        };
        vertex(0,-ry,0);
        for(const [dy,r] of level)for(let j=0;j<n;j++){const a=j/n*Math.PI*2;vertex(Math.cos(a)*rx*r,dy*ry,Math.sin(a)*rz*r);}
        const tip=positions.length/3;vertex(0,ry,0);
        for(let j=0;j<n;j++){
          const a=start+1+j,b=start+1+(j+1)%n;indices.push(start,b,a);
          if(level.length===2)indices.push(a,b,b+n,a,b+n,a+n,a+n,b+n,tip);else indices.push(a,b,tip);
        }
      }
      if(flower){
        const radial=.14,petal=width*.087;
        for(let j=0;j<spokes;j++){
          const a=j/(spokes-1)*Math.PI*2+random()*.1,r=j===0?0:radial*(.88+random()*.17),
            p=foliageSurface(topCard,.5+Math.cos(a)*r,.5+Math.sin(a)*r,detail?2:3);
          const size=petal*(.90+random()*.22);
          button({...p,y:p.y+size*.27},size,size*.29,size*.92,j%3===0?butter:cream);
        }
      }else{
        const phase=random()*2*Math.PI,a=phase,
          p=foliageSurface(topCard,.5+Math.cos(a)*.46,.5+Math.sin(a)*.46,detail?2:3),
          ball=width*.062,center={x:p.x,y:p.y-ball*1.60,z:p.z};
        // Tiny visible green stem bridges the lower fruit bunch to a leaf.
        button({x:p.x,y:p.y-ball*.58,z:p.z},ball*.25,ball*.72,ball*.25,[.38,.52,.25]);
        for(let j=0;j<spokes;j++){
          const t=j/(spokes-1)*Math.PI*2,spread=j===0?0:ball*.77;
          button({x:center.x+Math.cos(t)*spread,y:center.y-(j%2)*ball*.42,z:center.z+Math.sin(t)*spread},
            ball*.77,ball*.85,ball*.77,j%3===0?plum:purple);
        }
      }
    }
    cutawayRanges.push([first,indices.length]);
    plants.push(plant);
  }
  const mesh=new BABYLON.Mesh("layered woodland foliage",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,indices,colors});data.applyToMesh(mesh);
  const leaf=resources.get("leaf atlas",()=>leafTexture(scene));
  const material=resources.get("leaf material",()=>{
    const m=new BABYLON.StandardMaterial("leaf cards",scene);
    m.diffuseTexture=leaf.texture;m.useAlphaFromDiffuseTexture=true;
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHATEST;m.alphaCutOff=.5;
    setGloss(m,.12);m.backFaceCulling=false;
    if(lighting){
      // Stylized transmission at warmly lit leaf edges. The already
      // shadowed diffuse contribution gates it, never an emissive night tint.
      class LeafTransmission extends BABYLON.MaterialPluginBase{
        constructor(){super(m,"leaf sunlight",210,{},true,true);}
        getClassName(){return "LeafTransmission";}
        getUniforms(){return {externalUniforms:["woodlandSun"]};}
        getCustomCode(stage){if(stage!=="fragment")return null;return {
          CUSTOM_FRAGMENT_DEFINITIONS:"uniform vec4 woodlandSun;",
          CUSTOM_FRAGMENT_BEFORE_FOG:`
            float leafSun=max(0.0,dot(normalW,woodlandSun.xyz));
            float leafEdge=1.0-abs(dot(normalW,viewDirectionW));
            float leafLight=smoothstep(.32,.76,dot(diffuseBase,vec3(.2126,.7152,.0722)));
            float leafGreen=smoothstep(0.0,.15,baseColor.g-baseColor.r);
            float leafGlow=woodlandSun.w*leafLight*leafGreen*smoothstep(.06,.65,leafSun)*(.36+.64*leafEdge*leafEdge);
            color.rgb+=baseColor.rgb*vec3(.32,.19,.015)*leafGlow;
          `
        };}
        bindForSubMesh(ubo,scene,engine,subMesh){
          const f=lighting.frame;subMesh.effect?.setFloat4("woodlandSun",...f.sun,f.daylight*Math.min(1,f.keyStrength*1.55));
        }
      }
      new LeafTransmission();
    }
    return m;
  });
  mesh.metadata={cutawayRanges,cutawayAlpha:leaf.alpha};
  mesh.material=material;mesh.isPickable=false;mesh.freezeWorldMatrix();
  // Expand fixed bounds once for the largest permitted bend.
  const bounds=mesh.getBoundingInfo().boundingBox,padding=new BABYLON.Vector3(.50,.08,.50);
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(bounds.minimum.subtract(padding),bounds.maximum.add(padding)));
  plantRenderer(mesh,material,plants,{plantShape},`
    vec3 push=plantMotionAt(plantShape.x);
    positionUpdated+=vec3(push.x*plantShape.y,-push.z*plantShape.z,push.y*plantShape.w);
  `,false,system);
  attachWind(mesh,material,wind,windData);
  return mesh;
}
