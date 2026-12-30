import {sceneMeshBounds} from "./streaming/mesh-bounds.js";
import {caveOrigin,caveSpace,caveSection,caveFloor} from "../game/spaces.js";
import {sideWall,sideRim,endWall,endRim,floorShape,mouthShapes,exitTunnelShape,continuousRockApron,floorSeal,wallFormations,caveExitX,exitAperture,foregroundWallAmount,caveSideCoverage,caveCutHeight,caveCutawayTarget,hullObstructsBody,rootShape,caveDripContact,builder} from "./cave-shape.js";
import {caveWetSeams,caveRestShelf} from "../game/dungeon-layout.js";
import {caveVista} from "./cave-vista.js";
import {rockGeometry,rockWorldVertices} from "./rock-geometry.js";
import {randomStream} from "./generation.js";
import {clamp,lerp} from "../math.js";
// One scene, one existing mineral atlas, static geometry. The render
// cutaway is purely presentation and never changes authoritative contacts.
export function opaqueCutaway(mat){
    const B=BABYLON;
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

export function createCaveView(scene,dungeon,cliffTexture,layout){
  let bore=null,mouthShade=null,drip=null,dripTime=0;
  const B=BABYLON,root=new B.TransformNode("limestone cavern",scene),entrance=new B.TransformNode("limestone entrance",scene),walls=[],floors=[],mouthRoots=[];let mouthShell=null,mouthAlpha=1,mouthBlocked=false,mouthHold=0;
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
    // Fragments collect at the two wet wall feet and the sheltered edge
    // of the entrance, rather than lining both walls at regular intervals.
    const clusters=[{x:97.55,side:1,n:4},{x:98.95,side:1,n:3},{x:103.65,side:1,n:4},{x:108.7,side:-1,n:3}];
    for(const {x,side,n} of clusters)for(let j=0;j<n;j++){
      const xx=x+(rng()-.5)*.62,s=caveSection(xx),z=s.center+side*(s.width-.16-rng()*.16);
      const size=.09+rng()*.13,r={x:xx,z,scale:[size*1.2,size*.55,size],rotation:[0,rng()*Math.PI*2,0],shape:"slab",burial:.34};
      const g=rockGeometry[r.shape],pts=rockWorldVertices(r,caveFloor(xx)),shade=.74+rng()*.17;
      all.push({positions:pts.flatMap(p=>[p.x,p.y,p.z]),indices:g.indices,colors:pts.flatMap(()=>[shade,shade*.99,shade*1.05,1]),uvs:pts.flatMap(p=>[p.x*.38,p.z*.38])});
    }
    return combine(...all);
  }
  function dampRoots(){
    return rootShape(caveWetSeams.flatMap(x=>{
      const s=caveSection(x),z=s.center+s.width,y=s.y;
      return [[[x+.30,y+.10,z+.01,.07],[x+.06,y+.045,z-.28,.062],[x-.20,y+.028,z-.52,.038],[x-.44,y+.018,z-.71,.009]],
        [[x+.06,y+.045,z-.28,.041],[x+.33,y+.024,z-.50,.025],[x+.48,y+.016,z-.57,.006]]];
    }));
  }
  function restTrace(h){
    // An old, cold soot mark and a few small flat stones at the sheltered
    // back edge. Not another active firepit or an obstacle on the ledge.
    const b=builder(),x=caveRestShelf.x+.38,z=caveRestShelf.z-.04,y=h.maxY+.007;
    const center=b.point([x,y,z],[.32,.34,.38,1],[x*.27,z*.27]),n=10;
    for(let i=0;i<n;i++){
      const a=i*2*Math.PI/n,xx=x+Math.cos(a)*(.18+.025*Math.sin(i*1.7)),zz=z+Math.sin(a)*.13;
      b.point([xx,y,zz],[.67,.66,.73,1],[xx*.27,zz*.27]);
    }
    for(let i=0;i<n;i++)b.indices.push(center,1+i,1+(i+1)%n);
    const traces=[b];
    for(const [dx,dz,size,yaw] of [[.32,-.18,.095,.5],[.55,-.10,.12,1.2]]){
      const r={x:caveRestShelf.x+dx,z:caveRestShelf.z+dz,scale:[size*1.3,size*.42,size],rotation:[0,yaw,0],shape:"slab",burial:.25};
      const g=rockGeometry.slab,pts=rockWorldVertices(r,h.maxY);
      traces.push({positions:pts.flatMap(p=>[p.x,p.y,p.z]),indices:g.indices,colors:pts.flatMap(()=>[.82,.79,.75,1]),uvs:pts.flatMap(p=>[p.x*.38,p.z*.38])});
    }
    return combine(...traces);
  }
  if(dungeon.mouth){
    const mouth=dungeon.mouth,geo=mouthShapes(mouth);
    mouthShell=mesh("continuous cave mouth rock",geo.shell,outsideStone,entrance);
    bore=mesh("sculpted dark tunnel bore",geo.dark,boreStone,entrance);
    bore.metadata={noShadow:true};
    mouthShade=mesh("soft grounded tunnel shade",geo.shade,shadeStone,entrance);mouthShade.hasVertexAlpha=true;mouthShade.metadata={noShadow:true};
    const {x,y,z}=mouth;
    const roots=rootShape([[[x+.2,y+3.13,z-1.22,.14],[x+.75,y+2.82,z-1.37,.11],[x+1.20,y+2.26,z-1.40,.09],[x+1.39,y+1.62,z-1.48,.05],[x+1.34,y+1.02,z-1.45,.012]],
      [[x-.1,y+3.17,z+.97,.13],[x+.52,y+2.91,z+1.25,.10],[x+1.17,y+2.63,z+1.48,.069],[x+1.34,y+1.98,z+1.47,.012]]]);
    mouthRoots.push(mesh("roots holding the cave mouth",roots,wood,entrance));
    const floor=mesh("textured limestone floor",floorShape(),stone,root,true);floor.metadata={caveFloor:true};floors.push(floor);
    mesh("weathered limestone chips",chips(),stone,root);
    mesh("damp root debris",dampRoots(),wood,root);
    // One tiny recurring drop on the deep seam. Visual only, no water
    // simulation, collision or individual particle lights.
    drip=B.MeshBuilder.CreateSphere("limestone seepage drop",{diameter:1,segments:4},scene);
    drip.material=material("seepage water",[.52,.68,.77]);drip.material.emissiveColor.set(.035,.048,.065);
    drip.parent=root;drip.isPickable=false;drip.scaling.set(.042,.080,.042);drip.setEnabled(false);drip.metadata={noShadow:true};
    const lowerGeos=[continuousRockApron(),floorSeal()];
    // Two continuous side ridges, plus the back and the real exit arch.
    // Physics still uses its original segmented hulls. Rendering no longer
    // exposes the end faces of individual collision segments.
    for(const side of [-1,1]){
      const hulls=dungeon.interior.filter(h=>h.render&&h.face===side),span={face:side,minX:caveOrigin,maxX:caveExitX},rootGeos=[];
      lowerGeos.push(sideWall(span,false));
      for(const h of hulls){
        if(h.x>105.8&&h.x<109.4&&((side>0&&h.x<107.4)||(side<0&&h.x>107.4))){
          const u=h.x,sec=caveSection(u),edge=sec.center+side*sec.width;
          rootGeos.push(rootShape([[[u-.25,sec.y+3.05,edge+side*.12,.12],[u-.06,sec.y+2.49,edge+side*.07,.11],[u+.14,sec.y+1.96,edge+side*.035,.08],[u+.04,sec.y+1.28,edge+side*.035,.045],[u+.20,sec.y+.83,edge+side*.035,.012]]]));
        }
      }
      const upper=mesh("continuous cave ridge "+side,combine(sideWall(span,true),sideRim(span,true),...hulls.map(wallFormations)),stone,root);
      const roots=rootGeos.length?mesh("continuous ridge roots "+side,combine(...rootGeos),wood,root):null;
      walls.push({hulls,upper,amount:0,target:0,roots,side});
    }
    for(const h of dungeon.interior){
      if(!h.render||h.face)continue;
      if(h.traversable){mesh("weathered cave shelf",combine(ledgeGeometry(h),restTrace(h)),stone,root);continue;}
      if(h.id==="cave:threshold-back"){
        const tunnel=exitTunnelShape(),upper=mesh("open limestone exit throat",tunnel.arch,stone,root);
        mesh("exit vestibule continuation",tunnel.floor,stone,root);
        mesh("nearby real woodland vista",caveVista(layout,mouth),exitLight,root);
        walls.push({hulls:[h],upper,amount:0,target:0,roots:null});continue;
      }
      lowerGeos.push(endWall(h,false));
      const upper=mesh("continuous cave back",combine(endWall(h,true),endRim(h,true)),stone,root);
      walls.push({hulls:[h],upper,amount:0,target:0,roots:null});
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
    if(drip){
      dripTime=(dripTime+dt)%3.8;const p=caveDripContact(caveWetSeams[0]),fall=dripTime-.35;
      const y=p.y-4.9*fall*fall,active=fall>=0&&y>p.floor+.035;
      set(drip,active);if(active)drip.position.set(p.x,y,p.z);
    }
    scan-=dt;
    const moved=!previous||Math.hypot(actor.x-previous.x,actor.y-previous.y,actor.z-previous.z,eye.x-previous.ex,eye.z-previous.ez,eye.y-previous.ey)>.035;
    if(scan<=0&&moved){
      scan=.055;previous={x:actor.x,y:actor.y,z:actor.z,ex:eye.x,ez:eye.z,ey:eye.y};
      for(const w of walls)w.target=caveCutawayTarget(w.side?caveSideCoverage(w.hulls,eye,actor):foregroundWallAmount(w.hulls[0],eye,actor),w.target);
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
      mouthBlocked=near&&dungeon.outdoor.some(h=>hullObstructsBody(h,eye,actor)&&Math.hypot(actor.x-h.x,actor.z-h.z)<2.7);
    }
    mouthHold=mouthBlocked?.16:Math.max(0,mouthHold-dt);
    const mouthTarget=mouthHold>0?0:1;
    mouthAlpha=mouthTarget+(mouthAlpha-mouthTarget)*Math.exp(-dt/.12);if(Math.abs(mouthAlpha-mouthTarget)<.01)mouthAlpha=mouthTarget;
    fade(mouthShell,mouthAlpha);for(const m of mouthRoots)fade(m,mouthAlpha);
    // When viewing the cutaway from the bank side, the tunnel is buried;
    // do not reveal an artificial closure from the side/back of the rock.
    const forward=eye.x-x,side=Math.abs(eye.z-z),coverage=clamp((forward-.02)/.45,0,1)*clamp((Math.max(.95,(forward+.75)*1.35)-side+.25)/.6,0,1);
    boreVisible=!!caveCutawayTarget(coverage,boreVisible);const target=boreVisible?1:0;
    boreAlpha=target+(boreAlpha-target)*Math.exp(-dt/.10);if(Math.abs(boreAlpha-target)<.01)boreAlpha=target;
    if(bore){fade(bore,boreAlpha*mouthAlpha);mouthShade.visibility=boreAlpha*mouthAlpha;set(mouthShade,mouthShade.visibility>.015);}

  }
  return {root,entrance,isFloor:m=>floors.includes(m),cutaway,exteriorCutaway,visible(h,y){
    if(!h?.dungeon)return true;if(!h.render)return false;const wall=walls.find(w=>w.hulls.includes(h));
    if(wall)return wall.amount<.58||y<=caveFloor(h.x)+caveCutHeight+.04;
    return !dungeon.outdoor.includes(h)||mouthAlpha>.40;
  },setSpace(id,world){root.setEnabled(world&&id===caveSpace);entrance.setEnabled(world&&id==="forest");if(drip&&!root.isEnabled())drip.setEnabled(false);previous=mouthLast=null;scan=mouthScan=0;}};
}
