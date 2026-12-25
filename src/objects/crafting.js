// Small shared, vertex-colored meshes. All ground props enter the same
// regional thin-instance pools as stones and sticks.
import { setGloss } from "../materials.js";
// The red instance (or material) tint carries a single char factor. Undo
// the general tint on the shaft; darkening is localized to the wrap.
const charMaterials=new WeakSet();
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
        float torchTint=max(.19,torchCharData.y*vDiffuseColor.r);
        float head=smoothstep(.23,.50,torchCharData.x);
        baseColor.rgb/=torchTint;
        baseColor.rgb*=mix(vec3(1.),vec3(torchTint,torchTint*mix(1.,.85,1.-torchTint),torchTint*mix(1.,.74,1.-torchTint)),head);
      `};
      return null;
    }
  }
  new TorchChar();
}
export function createCraftingAssets(scene){
  const B=BABYLON;
  const material=new B.StandardMaterial("crafted goods",scene);material.diffuseColor=B.Color3.White();setGloss(material,.12);
  function color(mesh,hex){
    const c=B.Color3.FromHexString(hex),v=[];
    for(let i=0;i<mesh.getTotalVertices();i++)v.push(c.r,c.g,c.b,1);
    mesh.setVerticesData(B.VertexBuffer.ColorKind,v);return mesh;
  }
  function finish(parts,name){
    const mesh=B.Mesh.MergeMeshes(parts,true,true);mesh.name=name;mesh.material=material;mesh.setEnabled(false);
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
  function basket(open){
    const parts=[weave("wicker bowl",[[.29,0],[.40,.055],[.47,.13],[.49,.22],[.49,.30],[.46,.36],[.40,.36]]),
      cylinder("basket floor",.78,.60,.038,.045,"#986538"),
      weave("basket inner lining",[[.38,.065],[.42,.14],[.43,.30],[.40,.36]].reverse())];
    const rim=B.MeshBuilder.CreateTorus("rolled rim",{diameter:.89,thickness:.085,tessellation:20},scene);rim.position.y=.36;parts.push(color(rim,"#E0B477"));
    const lid=[weave("woven lid",[[.48,0],[.47,.055],[.40,.10],[.30,.13],[.17,.15],[.025,.16]]),
      cylinder("lid underside",.88,.88,.035,.014,"#C49256")];
    const handle=B.MeshBuilder.CreateTorus("loop handle",{diameter:.24,thickness:.075,tessellation:12},scene);handle.rotation.x=Math.PI/2;handle.position.y=.22;lid.push(color(handle,"#A86C3D"));
    const cap=B.Mesh.MergeMeshes(lid,true,true);cap.rotation.z=open?-.88:0;cap.position.set(open?.43:0,open?.43:.37,0);parts.push(cap);
    return finish(parts,open?"opened wicker basket":"wicker basket");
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
  function torch(){
    const shaft=B.MeshBuilder.CreateCylinder("torch wooden shaft",{diameterTop:.18,diameterBottom:.24,height:1.48,tessellation:8},scene);
    shaft.rotation.z=-Math.PI/2;shaft.position.x=-.05;
    const parts=[color(shaft,"#BE7847")];
    for(let n=0;n<3;n++){
      const wrap=B.MeshBuilder.CreateCylinder("chunky cloth wrap",{diameterTop:.43+n*.025,diameterBottom:.40+n*.025,height:.18,tessellation:9},scene);
      wrap.rotation.z=-Math.PI/2;wrap.position.x=.38+n*.145;wrap.rotation.y=(n-1)*.05;parts.push(color(wrap,n%2?"#C9AB8D":"#E4CEB2"));
    }
    const tie=B.MeshBuilder.CreateCylinder("cloth binding",{diameter:.46,height:.065,tessellation:9},scene);tie.rotation.z=-Math.PI/2;tie.position.x=.34;parts.push(color(tie,"#A58462"));
    const asset=finish(parts,"wrapped torch");asset.material=material.clone("torch head finish");asset.mesh.material=asset.material;installTorchCharMaterial(asset.material);return asset;
  }
  return {basket:basket(false),openBasket:basket(true),cloth:cloth(),torch:torch()};
}
