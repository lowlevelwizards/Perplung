import { terrainHeight } from "./terrain.js";
import { foliageLayers,foliagePoint } from "./foliage-shape.js";
import { plantRenderer } from "./plant-render.js";
import { attachWind,treeWindWeight,bushWindWeights } from "./wind.js";
import { randomStream } from "./generation.js";
import { treeSpecies } from "./wood-geometry.js";

// Broad overlapping painted leaf silhouettes, shared by every card.
// No tiny veins or scattered sprite objects; the silhouette does the work.
function leafTexture(scene){
  const tile=128,size=tile*2,canvas=document.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d"),berryColors=["#518C55","#619F55","#70AC54","#8CC25A","#639D56"];
  function swatch(kind){
    const berry=kind==="berry",hazel=kind==="hazel",ox=berry?tile:0,oy=hazel?tile:0;
    const random=randomStream(40217),palette=berry?berryColors:treeSpecies[kind].leafColors;
    ctx.save();ctx.translate(ox,oy);ctx.beginPath();ctx.rect(0,0,tile,tile);ctx.clip();
    function leaf(x,y,angle,length,width,color){
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);
      ctx.beginPath();ctx.moveTo(-length*.48,0);
      if(berry){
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
  swatch("oak");swatch("berry");swatch("hazel");
  const pixels=ctx.getImageData(0,0,size,size).data;
  for(let i=0;i<pixels.length;i+=4)if(!pixels[i+3]){pixels[i]=99;pixels[i+1]=159;pixels[i+2]=81;}
  const tex=BABYLON.RawTexture.CreateRGBATexture(new Uint8Array(pixels),size,size,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  tex.hasAlpha=true;tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return {texture:tex,alpha:{pixels,size}};
}

export function createBushPatches(scene,groundY,contacts,bushes,crowns=[],wind,resources,system,detail=0){
  const positions=[],normals=[],uvs=[],indices=[],colors=[],plants=[],plantShape=[],windData=[],cutawayRanges=[];
  for(const bush of [...bushes,...crowns]){
    const first=indices.length;
    const crown=bush.y!=null;
    const {x,z,width,depth,height,layers,color,yaw}=bush;
    const plant={...bush,displayY:crown?bush.y:terrainHeight(x,z),contactRadius:crown||detail?0:Math.max(width,depth)*.61+.36,contactFrequency:17,contactDamping:.58};
    for(const shape of foliageLayers(bush,groundY)){
      const {layer,t}=shape;
      const shade=crown?.75+.32*t:.77+.29*t;
      const selected=detail===0||detail===1&&(layer===0||layer===Math.floor(layers/2)||layer===layers-1)||
        detail===2&&(layer===Math.floor(layers/2)||layer===layers-1)||detail===3&&layer===Math.floor(layers/2);
      if(!selected)continue;
      const start=positions.length/3;
      // Round off the crown and turn the edges down far enough to overlap
      // the next tier, even at ground-level camera angles. Bury the bottom skirt.
      const segments=detail||bush.foliage==="hazel"?2:crown?3:4,stride=segments+1;
      for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){
        const u=col/segments,v=row/segments;
        const {x:wx,y:wy,z:wz,localY:y,edge}=foliagePoint(shape,u,v);
        positions.push(wx,wy,wz);
        const {bend,main,flutter}=bushWindWeights(width,height,y-groundY,edge);
        plantShape.push(plants.length,width*.22*bend,height*.14*bend,depth*.22*bend);
        const tree=bush.windTree,local=crown?width*.044*(.28+.72*edge):flutter;
        windData.push(tree?.x??x,tree?.z??z,tree?treeWindWeight(tree,wy):main,detail>=2?0:local);
        normals.push(0,1,0);uvs.push(((crown?0:128)+.5+u*127)/256,((bush.foliage==="hazel"?128:0)+.5+v*127)/256);
        colors.push(color[0]*shade,color[1]*(shade+.04),color[2]*(shade+(crown?.09:.11)),1);
        if(row<segments&&col<segments){const n=start+row*stride+col;indices.push(n,n+stride,n+stride+1,n,n+stride+1,n+1);}
      }
    }
    cutawayRanges.push([first,indices.length]);
    plants.push(plant);
    if(!crown&&!detail)contacts.push([x,z,width*.56,depth*.56,.53,yaw]);
  }
  const mesh=new BABYLON.Mesh("layered woodland foliage",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,indices,colors});data.applyToMesh(mesh);
  const leaf=resources.get("leaf atlas",()=>leafTexture(scene));
  const material=resources.get("leaf material",()=>{
    const m=new BABYLON.StandardMaterial("leaf cards",scene);
    m.diffuseTexture=leaf.texture;m.useAlphaFromDiffuseTexture=true;
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHATEST;m.alphaCutOff=.5;
    m.specularColor=BABYLON.Color3.Black();m.backFaceCulling=false;return m;
  });
  mesh.metadata={cutawayRanges,cutawayAlpha:leaf.alpha};
  mesh.material=material;mesh.isPickable=false;mesh.freezeWorldMatrix();
  // Expand fixed bounds once for the largest permitted bend.
  const bounds=mesh.getBoundingInfo().boundingBox,padding=new BABYLON.Vector3(.50,.08,.50);
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(bounds.minimum.subtract(padding),bounds.maximum.add(padding)));
  const react=plantRenderer(mesh,material,plants,{plantShape},`
    vec3 push=plantMotionAt(plantShape.x);
    positionUpdated+=vec3(push.x*plantShape.y,-push.z*plantShape.z,push.y*plantShape.w);
  `,false,system);
  attachWind(mesh,material,wind,windData);
  return {mesh,react};
}
