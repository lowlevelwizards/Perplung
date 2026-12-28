import {generatedRGBA} from "../environment/procedural-textures.js";
import { torchChar } from "../game/crafting.js";
// Small shared, vertex-colored meshes. All ground props enter the same
// regional thin-instance pools as stones and sticks.
import { setGloss } from "../materials.js";
// The red instance (or material) tint carries a single char factor. Undo
// the general tint on the shaft; darkening is localized to the wrap.
const charMaterials=new WeakSet();
export const torchDisplayTint=(item,tick)=>1-.88*Math.round(torchChar(item,tick)*40)/40;

export function installTorchCharMaterial(material){
  if(charMaterials.has(material))return;charMaterials.add(material);
  const B=BABYLON;
  if(material.pluginManager?.getPlugin("torch head char"))return;
  class TorchChar extends B.MaterialPluginBase{
    constructor(){super(material,"torch head char",220,{},true,true);}
    getClassName(){return "TorchChar";}
    getCustomCode(stage){
      if(stage==="vertex")return {CUSTOM_VERTEX_DEFINITIONS:"varying vec2 torchCharData;",CUSTOM_VERTEX_MAIN_END:`
        torchCharData=vec2(position.x,1.0);
        #if defined(INSTANCES) && defined(INSTANCESCOLOR)
        torchCharData.y=instanceColor.r;
        #endif
      `};
      if(stage==="fragment")return {CUSTOM_FRAGMENT_DEFINITIONS:"varying vec2 torchCharData;",CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`
        float torchTint=max(.10,torchCharData.y*vDiffuseColor.r);
        float head=smoothstep(.23,.50,torchCharData.x);
        baseColor.rgb/=torchTint;
        baseColor.rgb*=mix(vec3(1.),vec3(torchTint,torchTint*mix(1.,.85,1.-torchTint),torchTint*mix(1.,.74,1.-torchTint)),head);
      `};
      return null;
    }
  }
  new TorchChar();
}
// Hinge point remains attached to the right edge of the bowl.
export function basketLidPose(open){
  const angle=1.52*open;return {x:.43*(1-Math.cos(angle)),y:.37+.43*Math.sin(angle),angle:-angle};
}
export function createCraftingAssets(scene){
  const B=BABYLON;
  const material=new B.StandardMaterial("crafted goods",scene);material.diffuseColor=B.Color3.White();setGloss(material,.12);
  function color(mesh,hex){
    const c=B.Color3.FromHexString(hex),v=[];
    for(let i=0;i<mesh.getTotalVertices();i++)v.push(c.r,c.g,c.b,1);
    mesh.setVerticesData(B.VertexBuffer.ColorKind,v);return mesh;
  }
  function finish(parts,name,finishMaterial=material){
    const mesh=B.Mesh.MergeMeshes(parts,true,true);mesh.name=name;mesh.material=finishMaterial;mesh.setEnabled(false);
    return {mesh,material,shade(){}};
  }
  function cylinder(name,top,bottom,height,y,hex){
    const m=B.MeshBuilder.CreateCylinder(name,{diameterTop:top,diameterBottom:bottom,height,tessellation:12},scene);m.position.y=y;return color(m,hex);
  }
  // Alternating woven bands are broad pigment blocks rather than
  // individual strands or a dense collection of modeled wicker pieces.
  function weave(name,rings,segments=32){
    const positions=[],indices=[],colors=[],palette=["#C18A51","#D7A66A","#DDAF78","#C89559"];
    for(let j=0;j<rings.length-1;j++)for(let i=0;i<segments;i++){
      const start=positions.length/3,a=i*Math.PI*2/segments,b=(i+1)*Math.PI*2/segments;
      for(const [k,t] of [[j,a],[j,b],[j+1,b],[j+1,a]]){const [r,y]=rings[k];positions.push(Math.cos(t)*r,y,Math.sin(t)*r);}
      indices.push(start,start+1,start+2,start,start+2,start+3);
      const c=B.Color3.FromHexString(palette[(Math.floor(i/2+j*.5)+j%2)%palette.length]);for(let k=0;k<4;k++)colors.push(c.r,c.g,c.b,1);
    }
    const m=new B.Mesh(name,scene),normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
    const vd=new B.VertexData();Object.assign(vd,{positions,indices,normals,colors,uvs:Array(positions.length/3*2).fill(0)});vd.applyToMesh(m);return m;
  }
  function baskets(){
    const parts=[weave("wicker bowl",[[.29,0],[.40,.055],[.47,.13],[.49,.22],[.49,.30],[.46,.36],[.40,.36]]),
      cylinder("basket floor",.78,.60,.038,.045,"#986538"),
      weave("basket inner lining",[[.38,.065],[.42,.14],[.43,.30],[.40,.36]].reverse())];
    const rim=B.MeshBuilder.CreateTorus("rolled rim",{diameter:.89,thickness:.085,tessellation:20},scene);rim.position.y=.36;parts.push(color(rim,"#E0B477"));
    const lid=[weave("woven lid",[[.48,0],[.47,.055],[.40,.10],[.30,.13],[.17,.15],[.025,.16]]),
      cylinder("lid underside",.88,.88,.035,.014,"#C49256")];
    const handle=B.MeshBuilder.CreateTorus("loop handle",{diameter:.24,thickness:.075,tessellation:12},scene);handle.rotation.x=Math.PI/2;handle.position.y=.22;lid.push(color(handle,"#A86C3D"));
    const body=finish(parts,"wicker bowl template").mesh,cap=finish(lid,"wicker lid template").mesh;
    function positionLid(mesh,amount){const pose=basketLidPose(amount);mesh.position.set(pose.x,pose.y,0);mesh.rotation.z=pose.angle;}
    function staticBasket(open){
      const b=body.clone("basket body",null,true),l=cap.clone("basket lid",null,true);
      b.setEnabled(true);l.setEnabled(true);positionLid(l,open?1:0);
      return finish([b,l],open?"opened wicker basket":"wicker basket");
    }
    function animate(matrix){
      const root=new B.TransformNode("basket lid motion",scene),b=body.clone("animated wicker bowl",root,true),l=cap.clone("animated wicker lid",root,true);
      root.rotationQuaternion=B.Quaternion.Identity();matrix.decompose(root.scaling,root.rotationQuaternion,root.position);
      b.isPickable=l.isPickable=false;b.setEnabled(true);l.setEnabled(true);
      return {pose(amount,visible){root.setEnabled(visible);positionLid(l,amount);},dispose(){root.dispose();}};
    }
    return {basket:{...staticBasket(false),animate},openBasket:staticBasket(true)};
  }
  function cloth(){
    const parts=[];
    const outline=[[-.62,-.39],[-.42,-.57],[.15,-.49],[.52,-.55],[.65,-.22],[.46,-.04],[.61,.44],[.14,.52],[-.12,.40],[-.51,.55],[-.62,.14],[-.47,-.05]];
    for(let layer=0;layer<2;layer++){
      const positions=[layer*.025,.04+layer*.10,0],indices=[],colors=[],n=outline.length;
      for(let i=0;i<n;i++){const [x,z]=outline[i];positions.push(x+(layer?.06:-.05),.02+layer*.10+.06*Math.sin(i*1.8),z+(layer?-.035:.07));}
      for(let i=0;i<n;i++)indices.push(0,i+1,(i+1)%n+1);
      // Double-sided folded sheets with broad edges, no tiny frayed strands.
      const m=new B.Mesh("folded scrap",scene),normals=[];B.VertexData.ComputeNormals(positions,indices,normals);const vd=new B.VertexData();Object.assign(vd,{positions,indices:[...indices,...indices.slice().reverse()],normals,uvs:Array(positions.length/3*2).fill(0)});vd.applyToMesh(m);
      parts.push(color(m,layer?"#F1DFC5":"#CBB39F"));
      const band=B.MeshBuilder.CreateBox("cloth hem",{width:.86,height:.022,depth:.065},scene);band.position.set(-.03,.085+layer*.10,.33+(layer?-.035:.07));parts.push(color(band,"#C8A89D"));
    }
    return finish(parts,"cloth scrap");
  }
  // A stout turned wooden spool with an actual hollow core. The winding
  // profile is one surface, not a collection of tiny individual threads.
  function thread(){
    const lathe=(name,profile,hex)=>color(B.MeshBuilder.CreateLathe(name,{shape:profile.map(([r,y])=>new B.Vector3(r,y,0)),tessellation:16,closed:true},scene),hex);
    const core=lathe("spool wooden core",[[.125,.015],[.15,.015],[.41,.015],[.445,.015],[.48,.048],[.48,.15],[.45,.18],[.255,.18],[.255,.64],[.45,.64],[.48,.67],[.48,.77],[.445,.80],[.41,.80],[.15,.80],[.125,.80],[.125,.015]],"#BB7946");
    const wraps=lathe("wound cream thread",[[.255,.18],[.351,.18],[.389,.22],[.397,.29],[.375,.33],[.397,.36],[.40,.43],[.375,.46],[.393,.49],[.389,.57],[.35,.64],[.255,.64]],"#E9D0A5");
    const tail=B.MeshBuilder.CreateTube("loose thread tip",{path:[[.36,.29,.04],[.43,.21,.105],[.54,.13,.16],[.64,.095,.10],[.68,.11,.04]].map(p=>new B.Vector3(...p)),radius:.043,tessellation:8,cap:B.Mesh.CAP_ALL},scene);
    return finish([core,wraps,color(tail,"#E9D0A5")],"thread spool");
  }
  function rope(){
    // One tiny repeating pigment tile represents the twist. All the
    // windings use the same surface, including the central tie and tail.
    const size=32,pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const stripe=(x+y)%size<11,c=stripe?[177,132,94]:[211,166,119];
      pixels.set([...c,255],(y*size+x)*4);
    }
    const braid=generatedRGBA(pixels,size,size,scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);
    braid.wrapU=braid.wrapV=B.Texture.WRAP_ADDRESSMODE;
    const finishMaterial=new B.StandardMaterial("muted braided rope",scene);finishMaterial.diffuseTexture=braid;setGloss(finishMaterial,.12);
    const parts=[],loop=(fn,n=24)=>Array.from({length:n+1},(_,i)=>new B.Vector3(...fn(i/n*Math.PI*2)));
    function tube(name,path,radius,repeats,cap=B.Mesh.NO_CAP){
      const m=B.MeshBuilder.CreateTube(name,{path,radius,tessellation:8,cap},scene);
      const uv=m.getVerticesData(B.VertexBuffer.UVKind);
      for(let i=1;i<uv.length;i+=2)uv[i]*=repeats;
      m.setVerticesData(B.VertexBuffer.UVKind,uv);
      parts.push(color(m,"#FFFFFF"));
    }
    // Two stout lobes, three broad windings, with the crossing hidden
    // under the pair of tightening wraps in the center.
    for(const sign of [-1,1])for(let row=0;row<3;row++){
      const y=.125+row*.17,x=sign*(.49+row*.008);
      tube("rope lobe",loop(a=>[x+Math.cos(a)*(.46-row*.012),y,.31*Math.sin(a)]),.105,7);
    }
    for(const x of [-.095,.095])tube("rope binding",loop(a=>[x,.315+.272*Math.cos(a),.245*Math.sin(a)],16),.087,4);
    tube("short rope end",[[.67,.18,-.25],[.84,.13,-.30],[.96,.115,-.37],[1.10,.11,-.37]].map(p=>new B.Vector3(...p)),.092,2,B.Mesh.CAP_ALL);
    return finish(parts,"figure-eight rope coil",finishMaterial);
  }
  function torch(){
    // A slightly crooked turned handle and rounded overlapping cloth
    // bands. Build both from broad rings, with one merged mesh.
    function turned(name,rings,hex,sides=10){
      const positions=[],indices=[],normals=[],uvs=[];
      for(const [x,r,cy,cz] of rings)for(let j=0;j<sides;j++){
        const a=j/sides*Math.PI*2;positions.push(x,cy+r*Math.cos(a),cz+r*Math.sin(a));uvs.push(j/sides,x);
      }
      for(let i=0;i<rings.length-1;i++)for(let j=0;j<sides;j++){
        const a=i*sides+j,b=i*sides+(j+1)%sides;indices.push(a,b+sides,b,a,a+sides,b+sides);
      }
      // Close both ends without adding a separate cap mesh.
      for(let j=1;j<sides-1;j++)indices.push(0,j,j+1,(rings.length-1)*sides,(rings.length-1)*sides+j+1,(rings.length-1)*sides+j);
      B.VertexData.ComputeNormals(positions,indices,normals);
      const m=new B.Mesh(name,scene),vd=new B.VertexData();Object.assign(vd,{positions,indices,normals,uvs});vd.applyToMesh(m);return color(m,hex);
    }
    const parts=[turned("crooked torch handle",[[-.79,.10,0,0],[-.75,.155,0,0],[-.65,.145,.006,0],[-.52,.114,.018,.006],[-.25,.101,.04,.014],[.04,.093,.018,.008],[.31,.085,0,0],[.70,.078,0,0]],"#BE7847",9)];
    parts.push(turned("wrapped cloth core",[[.24,.11,0,0],[.30,.21,0,0],[.43,.257,0,0],[.58,.277,0,0],[.72,.255,0,0],[.84,.17,0,0],[.87,.075,0,0]],"#E4CEB2",12));
    // Two broad overlapping hems follow the rounded silhouette rather
    // than reading as three separate straight cylinders.
    parts.push(turned("lower folded hem",[[.30,.208,0,0],[.34,.242,.005,0],[.405,.254,-.003,0],[.43,.257,0,0]],"#C9AB8D",12));
    parts.push(turned("upper folded hem",[[.53,.271,0,0],[.565,.284,.008,0],[.64,.283,-.008,0],[.67,.270,0,0]],"#D4B89B",12));
    const asset=finish(parts,"wrapped torch");asset.material=material.clone("torch head finish");asset.mesh.material=asset.material;installTorchCharMaterial(asset.material);return asset;
  }
  return {...baskets(),cloth:cloth(),thread:thread(),rope:rope(),torch:torch()};
}
