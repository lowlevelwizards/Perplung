import {generatedRGBA} from "../environment/procedural-textures.js";
import {createAnimalSkin} from "./skin.js";
import {setGloss} from "../materials.js";
import {clamp,smooth} from "../math.js";
import {butterflyVariants} from "../game/wildlife/butterfly.js";

// Shared tiny hand-designed wing atlas, colored by species and wing face.
// Four tiles per species (front/hind, upper/underside), plus white space for body pigment.
const names=["body","LF","LB","RF","RB"],types=butterflyVariants,tile=96,columns=8,width=tile*columns,height=tile*4,cache=new WeakMap();
const pigments=new Map();
const rgb=hex=>{if(!pigments.has(hex))pigments.set(hex,[parseInt(hex.slice(0,2),16),parseInt(hex.slice(2,4),16),parseInt(hex.slice(4,6),16)]);return pigments.get(hex);};
const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
const style={
  brimstone:{top:["E0EF77","BDD76A"],bottom:["DCE8A1","B6C77D"],rim:"9EBA68",body:[.52,.59,.27],head:[.44,.47,.24]},
  peacock:{top:["ED8B4D","B83B47"],bottom:["A47C60","765758"],rim:"67414E",body:[.48,.35,.29],head:[.40,.28,.27]},
  smallBlue:{top:["9AC7F4","6766B8"],bottom:["F1E3C2","C6B8D0"],rim:"585C9F",body:[.42,.44,.60],head:[.33,.35,.48]},
  speckledWood:{top:["94714F","67503F"],bottom:["CCB08A","987A60"],rim:"57473D",body:[.50,.38,.28],head:[.39,.29,.23]},
  comma:{top:["F6A54C","C86737"],bottom:["BD9D79","795D49"],rim:"795340",body:[.51,.36,.24],head:[.39,.27,.21]},
  hollyBlue:{top:["B8D8F3","849DCF"],bottom:["ECF0E5","BAC7D8"],rim:"53658E",body:[.48,.51,.64],head:[.33,.39,.50]},
  smallWhite:{top:["FFF7DB","E9E8CC"],bottom:["F2EAC0","DCD7AD"],rim:"A6A49A",body:[.68,.67,.54],head:[.48,.48,.40]}
};
const speckledMarks=[[[.30,.36,.11,.09],[.49,.24,.09,.08],[.66,.36,.12,.10],[.81,.20,.08,.06],[.57,.53,.10,.09]],[[.40,.57,.11,.09],[.60,.71,.12,.08],[.68,.53,.10,.08],[.35,.78,.10,.07]]];
const speckledEyes=[[.69,.76],[.48,.82]];
const commaMarks=[[[.32,.34,.12,.08],[.45,.20,.11,.07],[.63,.38,.12,.075],[.79,.29,.08,.09],[.51,.49,.07,.06]],[[.38,.58,.12,.08],[.61,.69,.10,.09],[.77,.58,.07,.07]]];
const hollyMarks=[[[.31,.33],[.49,.22],[.65,.43],[.78,.27]],[[.34,.62],[.53,.70],[.66,.55],[.76,.72]]];
const blueMarks=[[.35,.39],[.53,.60],[.73,.33],[.82,.65]],whiteMarks=[[.56,.35],[.69,.47]];
function paintAtlas(){
  const pixels=new Uint8Array(width*height*4);pixels.fill(255);
  for(let v=0;v<types.length;v++)for(let underside=0;underside<2;underside++)for(let rear=0;rear<2;rear++){
    const id=v*4+underside*2+rear,c=style[types[v]],pair=(underside?c.bottom:c.top).map(rgb);
    for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
      const u=x/(tile-1),q=y/(tile-1),z=q*1.38-.70,points=outline[types[v]][rear];
      let border=Infinity;
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((u-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz),0,1);
        border=Math.min(border,Math.hypot(u-a[0]-dx*t,z-a[1]-dz*t));
      }
      let color=mix(pair[0],pair[1],u*.68+(1-q)*.18);
      if(v===0){
        if(Math.hypot((u-.60)*1.8,(q-.50)*2.4)<.12)color=rgb(underside?"A7B97A":"DCA968");
        // one understated leaf vein, not photographic noise
        if(Math.abs(q-.50-(u-.55)*.12)<.013&&u>.22&&u<.89)color=mix(color,rgb(c.rim),.42);
      }else if(v===1&&!underside){
        const d=Math.hypot((u-(rear?.55:.64))*1.16,(q-(rear?.73:.36))*1.26);
        if(d<.225)color=rgb("594858");
        if(d<.166)color=rgb("EAC172");
        if(d<.115)color=rgb("637DB5");
        if(d<.068)color=rgb("424967");
        if(Math.hypot(u-(rear?.52:.61),q-(rear?.70:.33))<.025)color=rgb("C5D5E4");
      }else if(v===2&&underside){
        for(const [a,b] of blueMarks)if(Math.hypot(u-a,q-b)<.045)color=rgb("6A698A");
      }
      if(v===3){
        // Buttery cream patchwork, with two small eyespots on each hindwing.
        const marks=speckledMarks[rear];
        for(const [a,b,rx,ry] of marks)if(Math.hypot((u-a)/rx,(q-b)/ry)<1)color=rgb(underside?"D7C09E":"F1D5A0");
        if(rear&&!underside)for(const [a,b] of speckledEyes){
          const d=Math.hypot(u-a,q-b);
          if(d<.045)color=rgb("5C4637");
          if(d<.016)color=rgb("F7EAC5");
        }
      }else if(v===4){
        // Rich autumn orange with irregular dark spots, ragged leaf silhouette.
        if(!underside){
          const marks=commaMarks[rear];
          for(const [a,b,rx,ry] of marks)if(Math.hypot((u-a)/rx,(q-b)/ry)<1)color=rgb("654337");
        }else if(rear){
          // The namesake little white comma on the underside.
          const d=Math.hypot((u-.50)*1.2,(q-.63)*1.4),angle=Math.atan2((q-.63)*1.4,(u-.50)*1.2);
          if(d>.043&&d<.088&&angle>-.5&&angle<3.32)color=rgb("F7EEDB");
        }
      }else if(v===5){
        if(underside){
          for(const [a,b] of hollyMarks[rear])if(Math.hypot(u-a,q-b)<.028)color=rgb("647281");
        }else if(!rear&&u>.73&&q<.42)color=mix(color,rgb("4F638D"),smooth((u-.73)/.20)*.75);
      }else if(v===6){
        // Ivory forewings with black tips and two small graphite spots.
        if(!rear&&!underside&&u>.70&&q<.40)color=mix(color,rgb("52565A"),smooth((u-.70)/.16)*smooth((.40-q)/.12));
        if(!rear&&!underside)for(const [a,b] of whiteMarks)if(Math.hypot(u-a,q-b)<.040)color=rgb("777773");
      }
      const rimWidth=v===0?.045:v===1?.080:v===4?.085:v===6?.025:.060;
      if(u>.13&&border<rimWidth)color=mix(color,rgb(c.rim),smooth((rimWidth-border)/(.035))*(underside?.55:.93));
      const index=((Math.floor(id/columns)*tile+y)*width+(id%columns)*tile+x)*4;pixels.set([...color,255],index);
    }
  }
  return pixels;
}
function shared(scene){
  let r=cache.get(scene);if(r)return r;
  const B=BABYLON,mat=setGloss(new B.StandardMaterial("butterfly painted wings",scene),.12);
  const texture=generatedRGBA(paintAtlas(),width,height,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE,true);
  texture.wrapU=texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;mat.diffuseTexture=texture;mat.diffuseColor=B.Color3.White();
  r={mat,geometry:new Map()};cache.set(scene,r);return r;
}
const outline={
  brimstone:[[[0,0],[.22,-.42],[.57,-.65],[.82,-.53],[1.08,-.39],[.87,.02],[.66,.25],[.32,.30]],[[0,0],[.32,-.12],[.67,-.13],[.89,.13],[.82,.43],[.56,.64],[.35,.52],[.13,.28]]],
  peacock:[[[0,0],[.20,-.43],[.45,-.65],[.76,-.64],[.94,-.49],[1,-.22],[.92,.07],[.72,.26],[.42,.31],[.19,.22]],[[0,0],[.34,-.15],[.67,-.10],[.89,.12],[.88,.38],[.72,.57],[.48,.65],[.23,.53],[.10,.27]]],
  smallBlue:[[[0,0],[.19,-.37],[.44,-.58],[.72,-.60],[.92,-.43],[.95,-.16],[.80,.15],[.55,.29],[.26,.23]],[[0,0],[.30,-.14],[.61,-.12],[.80,.04],[.83,.29],[.67,.50],[.41,.56],[.18,.42]]],
  speckledWood:[[[0,0],[.19,-.38],[.42,-.59],[.69,-.61],[.91,-.47],[.97,-.21],[.89,.07],[.64,.24],[.35,.29],[.15,.19]],[[0,0],[.27,-.12],[.56,-.12],[.79,.06],[.85,.30],[.74,.52],[.53,.62],[.30,.56],[.13,.34]]],
  comma:[[[0,0],[.22,-.39],[.46,-.62],[.55,-.55],[.78,-.65],[.91,-.47],[.84,-.39],[1,-.24],[.86,-.12],[.92,.04],[.70,.12],[.67,.26],[.38,.28]],[[0,0],[.28,-.13],[.53,-.15],[.63,-.04],[.84,.02],[.76,.20],[.90,.32],[.72,.38],[.66,.62],[.53,.54],[.35,.61],[.30,.45],[.13,.29]]],
  hollyBlue:[[[0,0],[.20,-.38],[.47,-.60],[.72,-.58],[.92,-.40],[.96,-.13],[.83,.10],[.57,.26],[.30,.24]],[[0,0],[.28,-.12],[.58,-.13],[.78,.04],[.84,.27],[.70,.51],[.43,.57],[.19,.39]]],
  smallWhite:[[[0,0],[.19,-.41],[.47,-.63],[.75,-.66],[1.02,-.47],[.98,-.19],[.84,.12],[.58,.26],[.31,.22]],[[0,0],[.29,-.12],[.58,-.08],[.82,.10],[.82,.38],[.61,.58],[.38,.54],[.17,.32]]]
};
function geometry(variant){
  const B=BABYLON,positions=[],indices=[],colors=[],uvs=[],matricesIndices=[],matricesWeights=[],c=style[variant],white=[.94,.94];
  const v=(x,y,z,bone,color,uv=white)=>{const i=positions.length/3;positions.push(x,y,z);colors.push(...color,1);uvs.push(...uv);matricesIndices.push(bone,0,0,0);matricesWeights.push(1,0,0,0);return i;};
  function bead(cx,cy,cz,rx,ry,rz,color){
    const start=positions.length/3,n=8,rows=[[-1,.15],[-.6,.77],[0,1],[.6,.77],[1,.15]];
    for(const [z,r] of rows)for(let j=0;j<n;j++){
      const a=j*Math.PI*2/n;v(cx+rx*r*Math.sin(a),cy+ry*r*Math.cos(a),cz+rz*z,0,color.map(x=>x*(.90+.10*Math.cos(a))));
    }
    for(let i=0;i<4;i++)for(let j=0;j<n;j++){const a=start+i*n+j,b=start+i*n+(j+1)%n;indices.push(a,b,a+n,b,b+n,a+n);}
    for(let j=1;j<n-1;j++)indices.push(start,start+j+1,start+j,start+4*n,start+4*n+j,start+4*n+j+1);
  }
  bead(0,.14,-.04,.115,.115,.23,c.body);
  bead(0,.15,-.25,.117,.11,.125,c.head);
  bead(0,.11,.20,.068,.075,.24,c.body);
  for(const sign of [-1,1]){
    bead(sign*.082,.18,-.30,.047,.056,.058,[.18,.17,.20]);
    // short curved club-ended antennae, visually coherent rather than wires.
    for(let i=0;i<4;i++)bead(sign*(.045+i*.027),.22+i*.032,-.32-i*.035,.025,.035,.040,c.head);
    bead(sign*.13,.334,-.442,.045,.039,.042,c.head);
  }
  for(let bone=1;bone<=4;bone++){
    const sign=bone<=2?1:-1,rear=(bone-1)%2,points=outline[variant][rear],span=rear?.78:1.04;
    for(let under=0;under<2;under++){
      const id=types.indexOf(variant)*4+under*2+rear,normal=under?-1:1;
      const uv=(x,z)=>[(id%columns*tile+1+clamp(x,0,1)*(tile-3))/width,(Math.floor(id/columns)*tile+1+clamp((z+.70)/1.38,0,1)*(tile-3))/height];
      const mid=v(sign*.44*span,normal*.009+.046,.015,bone,[1,1,1],uv(.44,.015)),base=positions.length/3;
      for(const [x,z] of points)v(sign*x*span,normal*.009+.026*Math.sin(x*Math.PI),z,bone,[1,1,1],uv(x,z));
      // Both faces are uniquely painted. Use outward-facing triangles
      // and allow the underside pigment to read when wings fold upright.
      for(let i=0;i<points.length;i++){
        const a=base+i,b=base+(i+1)%points.length,ax=positions[a*3]-positions[mid*3],az=positions[a*3+2]-positions[mid*3+2],bx=positions[b*3]-positions[mid*3],bz=positions[b*3+2]-positions[mid*3+2];
        if((ax*bz-az*bx)*normal>0)indices.push(mid,a,b);else indices.push(mid,b,a);
      }
    }
  }
  const normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  return {positions,indices,colors,uvs,normals,matricesIndices,matricesWeights};
}
export function butterflyPose(kind,t,seconds){
  const resting=kind==="perch",flight=resting?0:kind==="emerge"?smooth(t):1;
  // Slower, readable wingbeats with occasional coasting and asynchronously
  // moving hindwings. When settled, slowly fan or raise closed wings.
  const phase=seconds*Math.PI*2*(kind==="escape"?5.8:3.7),glide=smooth((Math.sin(seconds*2.1)-.25)/.75),open=resting?smooth((Math.sin(seconds*.84)+.40)/1.4):1;
  const fold=resting?1.42*(1-open):.58+.64*Math.sin(phase)*(1-glide*.82);
  return {fold,flight,fore:fold,hind:resting?fold*.96:fold*.92+.065*Math.sin(phase-.44)*(1-glide*.82),glide};
}
export function createButterfly(scene,variant="brimstone",label="butterfly"){
  const B=BABYLON,r=shared(scene);
  const data=name=>{if(!r.geometry.has(name))r.geometry.set(name,geometry(name));return r.geometry.get(name);};
  const rig=createAnimalSkin(scene,label,names,data(variant),r.mat,[-1.3,-.3,-1],[1.3,1.4,1]);
  function palette(name){const d=new B.VertexData();Object.assign(d,data(name));d.applyToMesh(rig.mesh);}
  function pose(kind,t,motion,seconds,phase=0){
    const p=butterflyPose(kind,t,seconds+phase);
    for(let i=1;i<=4;i++){const s=i<=2?1:-1,rear=(i-1)%2;
      rig.set(names[i],s*.058,rear?.145:.205,rear?.21:-.12,1,1,1,s*(rear?-.05:.03),0,s*(rear?p.hind:p.fore));}
  }
  pose("hover",0,0,0);
  return {mesh:rig.mesh,pose,palette,dispose:rig.dispose};
}
