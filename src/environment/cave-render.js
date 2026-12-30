import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {caveOrigin,caveSpace,caveSection,caveFloor} from "../game/spaces.js";
import {sideWall,sideRim,endWall,endRim,floorShape,mouthShapes,exitTunnelShape,continuousRockApron,floorSeal,wallEndCaps,wallFormations,caveExitX,exitAperture,foregroundWallAmount,caveCutawayTarget,hullObstructsBody,rootShape} from "./cave-shape.js";
import {caveVista} from "./cave-vista.js";
import {rockGeometry,rockWorldVertices} from "./rock-geometry.js";
import {randomStream} from "./generation.js";
import {clamp,lerp} from "../math.js";
// One scene, one existing mineral atlas, static geometry. The render
// cutaway is purely presentation and never changes authoritative contacts.
export function createCaveView(scene,dungeon,cliffTexture,layout){
  let bore=null,mouthShade=null;
  const B=BABYLON,root=new B.TransformNode("limestone cavern",scene),entrance=new B.TransformNode("limestone entrance",scene),walls=[],mouthParts=[],floors=[],mouthRoots=[];
  function material(name,color,texture=null){
    const m=new B.StandardMaterial(name,scene);m.diffuseColor.set(...color);m.diffuseTexture=texture;m.specularColor.set(.08,.075,.082);m.backFaceCulling=false;return m;
  }
  const stone=material("underground mineral", [.95,.93,.99],cliffTexture),outsideStone=material("exposed cave rock",[1.12,1.05,.98],cliffTexture),wood=material("cave exposed roots",[1,1,1]);
  stone.emissiveColor.set(.022,.023,.032);
  const boreStone=material("deeply shaded bore",[.48,.55,.64],cliffTexture),shadeStone=material("grounded tunnel shade",[.48,.55,.64],cliffTexture);
  // Keep rock in the opaque depth pass. Mesh.visibility used to move every
  // partially faded panel into the transparent queue, where adjacent
  // double-sided sections and their caps were sorted as entire objects.
  // A depth-writing ordered fade avoids the sudden reordering and holes.
  function opaqueCutaway(mat){
    class CaveCutaway extends B.MaterialPluginBase{
      constructor(){super(mat,"cave rock cutaway",231,{},true,false);this.registerForExtraEvents=true;this._enable(true);}
      getClassName(){return "CaveCutaway";}
      getUniforms(){return {externalUniforms:["caveRockOpacity"]};}
      getCustomCode(stage){return stage==="fragment"?{
        CUSTOM_FRAGMENT_DEFINITIONS:"uniform float caveRockOpacity;",
        CUSTOM_FRAGMENT_MAIN_BEGIN:`
          if(caveRockOpacity<0.999){
            vec2 pixel=mod(floor(gl_FragCoord.xy),4.);
            vec2 lo=mod(pixel,2.);vec2 hi=floor(pixel*.5);
            float bayer=(4.*(mod(lo.x+lo.y,2.)*2.+lo.y)+mod(hi.x+hi.y,2.)*2.+hi.y+.5)/16.;
            if(caveRockOpacity<bayer)discard;
          }
        `
      }:null;}
      hardBindForSubMesh(_ubo,_scene,_engine,subMesh){
        subMesh.effect?.setFloat("caveRockOpacity",subMesh.getMesh().metadata?.caveOpacity??1);
      }
    }
    new CaveCutaway();
  }
  for(const m of [stone,outsideStone,wood,boreStone])opaqueCutaway(m);
  // This one small, unlit vertex-colored batch is projected through the
  // aperture. Clip fragments along the camera ray, rather than render a
  // separate forest camera or reveal a grassy island beyond cutaway rock.
  B.Effect.ShadersStore.caveVistaVertexShader=`
    precision highp float;
    attribute vec3 position;attribute vec4 color;
    uniform mat4 world;uniform mat4 worldViewProjection;
    varying vec3 vistaPosition;varying vec4 vistaColor;
    void main(){vistaPosition=(world*vec4(position,1.0)).xyz;vistaColor=color;gl_Position=worldViewProjection*vec4(position,1.0);}
  `;
  B.Effect.ShadersStore.caveVistaFragmentShader=`
    precision highp float;
    varying vec3 vistaPosition;varying vec4 vistaColor;
    uniform vec3 vistaEye;uniform vec3 vistaTint;
    void main(){
      float dx=vistaPosition.x-vistaEye.x;
      if(vistaEye.x>=${caveExitX.toFixed(3)} || dx<=0.0001) discard;
      vec3 hit=mix(vistaEye,vistaPosition,(${caveExitX.toFixed(3)}-vistaEye.x)/dx);
      float hy=hit.y-${caveFloor(caveExitX).toFixed(3)};
      float w=mix(${exitAperture.width.toFixed(3)},${exitAperture.tip.toFixed(3)},smoothstep(${exitAperture.shoulder.toFixed(3)},${exitAperture.top.toFixed(3)},hy));
      if(hy<${exitAperture.bottom.toFixed(3)} || hy>${exitAperture.top.toFixed(3)} || abs(hit.z+${exitAperture.lean.toFixed(3)}*hy/${exitAperture.top.toFixed(3)})>w) discard;
      gl_FragColor=vec4(vistaColor.rgb*vistaTint,1.0);
    }
  `;
  const exitLight=new B.ShaderMaterial("nearby woodland vista",scene,{vertex:"caveVista",fragment:"caveVista"},{attributes:["position","color"],uniforms:["world","worldViewProjection","vistaEye","vistaTint"]});
  exitLight.backFaceCulling=false;exitLight.setVector3("vistaEye",new B.Vector3(caveOrigin+7,2,0));exitLight.setVector3("vistaTint",new B.Vector3(.85,.89,.86));
  function mesh(name,geo,mat,parent,pickable=false){
    const m=new B.Mesh(name,scene),data=new B.VertexData(),normals=[];
    B.VertexData.ComputeNormals(geo.positions,geo.indices,normals);
    Object.assign(data,{positions:geo.positions,indices:geo.indices,normals,colors:geo.colors,uvs:geo.uvs});data.applyToMesh(m);
    m.material=mat;m.parent=parent;m.isPickable=pickable;m.freezeWorldMatrix();sceneMeshBounds(scene).register(m);return m;
  }
  // Combine related static geometry into one draw. Upper and lower parts
  // have separate meshes solely because they need different cutaway state.
  function combine(...geos){
    const out={positions:[],indices:[],colors:[],uvs:[]};
    for(const g of geos){const n=out.positions.length/3;out.positions.push(...g.positions);out.indices.push(...g.indices.map(i=>i+n));out.colors.push(...g.colors);out.uvs.push(...g.uvs);}
    return out;
  }
  function ledgeGeometry(h){
    const p=h.surface.points,positions=[],indices=[],colors=[],uvs=[];
    // Soften the slab's top perimeter with narrow bevels inside the real
    // support polygon; keep the entire usable top at its authored height.
    const cx=h.x,cz=h.z,outline=[];
    for(let i=0;i<4;i++){const a=p[i],b=p[(i+1)%4];for(const t of [.07,.93])outline.push({x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t)});}
    const n=outline.length,rings=[{y:h.minY+.035,t:.91},{y:h.maxY-.23,t:1},{y:h.maxY,t:.965}];
    for(let i=0;i<rings.length;i++)for(let j=0;j<n;j++){
      const q=outline[j],{y,t}=rings[i],x=lerp(cx,q.x,t),z=lerp(cz,q.z,t),height=i===1?y+.045*Math.sin(j*1.72):y;
      positions.push(x,height,z);colors.push(.72+i*.07,.71+i*.075,.78+i*.04,1);uvs.push((x+z)*.27,height*.36+(i===2?z*.24:0));
    }
    for(let i=0;i<2;i++)for(let j=0;j<n;j++){const a=i*n+j,b=i*n+(j+1)%n;indices.push(a,b,b+n,a,b+n,a+n);}
    for(let j=1;j<n-1;j++)indices.push(2*n,2*n+j,2*n+j+1);return {positions,indices,colors,uvs};
  }
  function chips(){
    const rng=randomStream(67131),all=[];
    for(let group=0;group<8;group++){
      const x=caveOrigin+1.7+group*1.35,s=caveSection(x),side=group%2?-1:1;
      for(let j=0;j<3;j++){
        const xx=x+(rng()-.5)*.50,z=s.center+side*(s.width-.30-rng()*.42);
        const size=.10+rng()*.20,r={x:xx,z,scale:[size*1.2,size*.55,size],rotation:[0,rng()*Math.PI*2,0],shape:"slab",burial:.34};
        const g=rockGeometry[r.shape],pts=rockWorldVertices(r,caveFloor(xx)),shade=.70+rng()*.21;
        all.push({positions:pts.flatMap(p=>[p.x,p.y,p.z]),indices:g.indices,colors:pts.flatMap(()=>[shade,shade*.99,shade*1.05,1]),uvs:pts.flatMap(p=>[p.x*.38,p.z*.38])});
      }
    }
    return combine(...all);
  }
  if(dungeon.mouth){
    const mouth=dungeon.mouth,geo=mouthShapes(mouth);
    for(const group of geo.groups){const m=mesh("natural cave mouth "+group.part,group.mesh,outsideStone,entrance);mouthParts.push({m,part:group.part,alpha:1,blocked:false});}
    bore=mesh("sculpted dark tunnel bore",geo.dark,boreStone,entrance);
    bore.metadata={noShadow:true};
    mouthShade=mesh("soft grounded tunnel shade",geo.shade,shadeStone,entrance);mouthShade.hasVertexAlpha=true;mouthShade.metadata={noShadow:true};
    const rear=mesh("cave rock merging with bank",geo.rear,outsideStone,entrance);mouthParts.push({m:rear,part:"back",alpha:1,blocked:false});
    const {x,y,z}=mouth;
    const roots=rootShape([[[x+.2,y+3.13,z-1.22,.14],[x+.75,y+2.82,z-1.37,.11],[x+1.20,y+2.26,z-1.40,.09],[x+1.39,y+1.62,z-1.48,.05],[x+1.34,y+1.02,z-1.45,.012]],
      [[x-.1,y+3.17,z+.97,.13],[x+.52,y+2.91,z+1.25,.10],[x+1.17,y+2.63,z+1.48,.069],[x+1.34,y+1.98,z+1.47,.012]]]);
    mouthRoots.push(mesh("roots holding the cave mouth",roots,wood,entrance));
    const floor=mesh("textured limestone floor",floorShape(),stone,root,true);floor.metadata={caveFloor:true};floors.push(floor);
    mesh("weathered limestone chips",chips(),stone,root);
    const lowerGeos=[continuousRockApron(),floorSeal()];
    for(const h of dungeon.interior){
      if(!h.render)continue;
      if(h.traversable){mesh("weathered cave shelf",ledgeGeometry(h),stone,root);continue;}
      if(h.id==="cave:threshold-back"){
        const tunnel=exitTunnelShape();
        const upper=mesh("open limestone exit throat",tunnel.arch,stone,root);
        mesh("exit vestibule continuation",tunnel.floor,stone,root);
        mesh("nearby real woodland vista",caveVista(layout,mouth),exitLight,root);
        walls.push({h,upper,amount:0,target:0,roots:null});continue;
      }
      const profile=h.face?sideWall:endWall,rim=h.face?sideRim:endRim;
      lowerGeos.push(profile(h,false));
      const upper=mesh(h.id+":upper",combine(profile(h,true),rim(h,true),wallEndCaps(h),wallFormations(h)),stone,root);
      walls.push({h,upper,amount:0,target:0,roots:null});
      // A couple of roots in the entrance chamber, following the rock
      // rather than hovering in the playable passage.
      if(h.face&&h.x>105.8&&h.x<109.4&&((h.face>0&&h.x<107.4)||(h.face<0&&h.x>107.4))){
        const u=h.x,s=caveSection(u),edge=s.center+h.face*s.width,side=h.face;
        const paths=[[[u-.25,s.y+3.05,edge+side*.12,.12],[u-.06,s.y+2.49,edge+side*.07,.11],[u+.14,s.y+1.96,edge+side*.035,.08],[u+.04,s.y+1.28,edge+side*.035,.045],[u+.20,s.y+.83,edge+side*.035,.012]]];
        walls.at(-1).roots=mesh(h.id+":roots",rootShape(paths),wood,root);
      }
    }
    mesh("continuous cave wall foot",combine(...lowerGeos),stone,root);

  }
  root.setEnabled(false);entrance.setEnabled(false);
  const set=(m,v)=>{if(m.isEnabled(false)!==v)m.setEnabled(v);};
  function fade(m,value){
    if(!m)return;
    m.metadata??={};m.metadata.caveOpacity=clamp(value,0,1);
    // Keep shadow casters and static bounds stable even through a fade.
    // The cheap shader discards fully occluded rock without alpha sorting.
  }
  let scan=0,previous=null,mouthScan=0,mouthLast=null,lastDay=-1,boreAlpha=1,boreVisible=true;
  const vistaEye=new B.Vector3(),vistaTint=new B.Vector3();
  function cutaway(eye,actor,dt=1/60,day=.8){
    if(!actor)return;
    scan-=dt;
    const moved=!previous||Math.hypot(actor.x-previous.x,actor.y-previous.y,actor.z-previous.z,eye.x-previous.ex,eye.z-previous.ez,eye.y-previous.ey)>.035;
    if(scan<=0&&moved){
      scan=.055;previous={x:actor.x,y:actor.y,z:actor.z,ex:eye.x,ez:eye.z,ey:eye.y};
      for(const w of walls)w.target=caveCutawayTarget(foregroundWallAmount(w.h,eye,actor),w.target);
    }
    for(const w of walls){
      const target=w.target??0,prior=w.amount;
      w.amount=target+(prior-target)*Math.exp(-dt/(target>prior?.085:.22));
      if(Math.abs(w.amount-target)<.01)w.amount=target;
      if(w.amount===prior)continue;
      fade(w.upper,1-w.amount);if(w.roots)fade(w.roots,1-w.amount);
    }
    vistaEye.set(eye.x,eye.y,eye.z);exitLight.setVector3("vistaEye",vistaEye);
    const brightness=.15+.85*day;if(Math.abs(brightness-lastDay)>.015){lastDay=brightness;vistaTint.set(.12+.88*day,.19+.81*day,.28+.72*day);exitLight.setVector3("vistaTint",vistaTint);}
  }
  function exteriorCutaway(eye,actor,dt=1/60){
    if(!actor||!dungeon.mouth)return;
    const {x,z}=dungeon.mouth,near=Math.hypot(actor.x-x,actor.z-z)<3.1;
    mouthScan-=dt;
    const moved=!mouthLast||Math.hypot(actor.x-mouthLast.x,actor.z-mouthLast.z,eye.x-mouthLast.ex,eye.z-mouthLast.ez,eye.y-mouthLast.ey)>.04;
    if(mouthScan<=0&&moved){
      mouthScan=.055;mouthLast={x:actor.x,z:actor.z,ex:eye.x,ez:eye.z,ey:eye.y};
      for(const part of mouthParts){
        const h=dungeon.outdoor.find(h=>part.part==="hood"?h.id.endsWith(":lintel"):part.part==="back"?h.id.endsWith(":dark"):h.id.endsWith(":"+part.part));
        // Far from the entrance keep its complete silhouette. Close to it,
        // clear an entire foreground section, not a little stippled window.
        const blocked=near&&h&&hullObstructsBody(h,eye,actor)&&Math.hypot(actor.x-h.x,actor.z-h.z)<2.7;
        part.blocked=!!blocked;
      }
    }
    for(const part of mouthParts){part.hold=part.blocked?.16:Math.max(0,(part.hold??0)-dt);const target=part.hold>0?0:1,old=part.alpha;part.alpha=target+(old-target)*Math.exp(-dt/.12);if(Math.abs(part.alpha-target)<.01)part.alpha=target;if(part.alpha!==old)fade(part.m,part.alpha);}
    const hood=mouthParts.find(p=>p.part==="hood");if(hood)for(const m of mouthRoots)fade(m,hood.alpha);
    // When viewing the cutaway from the bank side, the tunnel is buried;
    // do not reveal an artificial closure from the side/back of the rock.
    const forward=eye.x-x,side=Math.abs(eye.z-z),coverage=clamp((forward-.02)/.45,0,1)*clamp((Math.max(.95,(forward+.75)*1.35)-side+.25)/.6,0,1);
    boreVisible=!!caveCutawayTarget(coverage,boreVisible);const target=boreVisible?1:0;
    boreAlpha=target+(boreAlpha-target)*Math.exp(-dt/.10);if(Math.abs(boreAlpha-target)<.01)boreAlpha=target;
    if(bore){fade(bore,boreAlpha);mouthShade.visibility=boreAlpha;set(mouthShade,boreAlpha>.015);}

  }
  return {root,entrance,isFloor:m=>floors.includes(m),cutaway,exteriorCutaway,visible(h,y){
    if(!h?.dungeon)return true;if(!h.render)return false;const wall=walls.find(w=>w.h===h);
    if(wall)return wall.amount<.58||y<=h.minY+.82;
    const part=mouthParts.find(p=>h.id.endsWith(p.part==="hood"?":lintel":p.part==="back"?":dark":":"+p.part));return !part||part.alpha>.40;
  },setSpace(id,world){root.setEnabled(world&&id===caveSpace);entrance.setEnabled(world&&id!==caveSpace);previous=mouthLast=null;scan=mouthScan=0;}};
}
