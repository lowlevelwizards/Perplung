import {generatedRGBA} from "../environment/procedural-textures.js";
import {setGloss} from "../materials.js";
import {clamp,lerp,smooth} from "../math.js";
import {createAnimalSkin} from "./skin.js";

// The approved toy-like silhouette: slim bean torso, large head and rump,
// soft paddle ears, oversized hind feet. All detail is paint on one skin.
const palettes={
  chestnut:{base:"#B97140",top:"#D59B58",shade:"#92553D",cream:"#E7C994",inner:"#CB826F"},
  gray:{base:"#928377",top:"#B6A48C",shade:"#6B6470",cream:"#DFD0B6",inner:"#C18B86"},
  sandy:{base:"#C39C63",top:"#E1BC80",shade:"#A27A62",cream:"#F0D9AF",inner:"#D79983"}
};
const names=["body","head","tail","earL","earR",...["L","R"].flatMap(s=>["front","forearm","frontFoot","thigh","shin","rearFoot"].map(n=>n+s))];
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
const mix=(a,b,t)=>a.map((v,i)=>Math.round(lerp(v,b[i],clamp(t,0,1))));
const tile=(i,u,v)=>[(i%4*128+1.5+u*125)/512,(Math.floor(i/4)*128+1.5+v*125)/512];
const materials=new WeakMap();
export function rabbitEyeFrame(seconds,phase=0,kind="rest"){
  const t=((seconds+phase*1.8)%4.8+4.8)%4.8;
  const row=t>4.54?Math.round((1-clamp(Math.abs(t-4.67)/.13,0,1))*3):0;
  const gaze=["bound","hop","return","alert","curious"].includes(kind)?1:[1,0,1,2,1][Math.floor((seconds+phase*2.7)/2.4)%5];
  return row*3+(gaze??1);
}
function texture(scene,variant){
  const B=BABYLON,p=palettes[variant]??palettes.chestnut,base=rgb(p.base),top=rgb(p.top),shade=rgb(p.shade),cream=rgb(p.cream),inner=rgb(p.inner),data=new Uint8Array(512*512*4);
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const cell=Math.floor(y/128)*4+Math.floor(x/128),u=clamp((x%128-.5)/125,0,1),v=clamp((y%128-.5)/125,0,1),h=Math.sin(u*Math.PI*2);
    let c=mix(base,h>0?top:shade,Math.abs(h)*.57);
    if(cell<12){
      const row=Math.floor(cell/3),gaze=cell%3;
      const muzzle=(1-smooth((v-.30)/.23))*(1-smooth((h-.16)/.24));
      c=mix(c,cream,muzzle);
      const nose=(1-smooth((v-.035)/.05))*smooth((h+.38)/.45);
      c=mix(c,[211,126,118],nose);
      const eyeCenter=u<.25||u>.75?.077:.423,delta=Math.min(Math.abs(u-eyeCenter),1-Math.abs(u-eyeCenter));
      const xx=(v-(.42+(gaze-1)*.033))/.095,yy=delta/.041,opening=[1,.60,.28,.12][row];
      const ellipse=Math.hypot(xx,yy/opening),eye=1-smooth((ellipse-.83)/.16);
      // Flat painted dark pigment, never an eye glint or separate eyeball.
      c=mix(c,[39,29,27],eye);
    }else if(cell===12){
      c=mix(c,cream,1-smooth((h+.18)/.22));
    }else if(cell===13){
      const innerMask=smooth((h-.28)/.30)*smooth((v-.13)/.17)*(1-smooth((v-.83)/.12));
      c=mix(c,mix(inner,[233,166,147],.23),innerMask*.97);
      if(variant==="gray")c=mix(c,shade,smooth((v-.76)/.20)*.60);
    }else if(cell===14)c=mix(c,cream,1-smooth((v-.42)/.24));
    else c=mix(cream,shade,Math.max(0,-h)*.17);
    const i=(y*512+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=255;
  }
  const tex=generatedRGBA(data,512,512,scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;return tex;
}
function getMaterial(scene,variant){
  let cache=materials.get(scene);if(!cache){cache=new Map();materials.set(scene,cache);}
  if(!cache.has(variant)){
    const B=BABYLON,m=setGloss(new B.StandardMaterial("rabbit coat "+variant,scene),0);
    m.diffuseColor=B.Color3.White();m.diffuseTexture=texture(scene,variant);cache.set(variant,m);
  }
  return cache.get(variant);
}
let template=null;
function modelData(){
  if(template)return template;
  const B=BABYLON,positions=[],indices=[],uvs=[],colors=[],matricesIndices=[],matricesWeights=[],seams=[],eyeVertices=[];
  function vert(x,y,z,uv,bone){
    positions.push(x,y,z);uvs.push(...uv);colors.push(1,1,1,1);matricesIndices.push(names.indexOf(bone),0,0,0);matricesWeights.push(1,0,0,0);
  }
  function loft(rings,bone,n,cell,coatOnly=false){
    const start=positions.length/3,stride=n+1;
    for(let i=0;i<rings.length;i++){
      const [z,cx,cy,rx,ry]=rings[i],v=i/(rings.length-1);
      for(let j=0;j<=n;j++){
        const u=j/n,a=u*Math.PI*2;if(cell===0)eyeVertices.push([positions.length/3,u,v]);
        vert(cx+rx*Math.cos(a),cy+ry*Math.sin(a),z,tile(cell,coatOnly?Math.abs(Math.sin(a))*.23+.015:u,v),bone);
      }
      seams.push([start+i*stride,start+i*stride+n]);
      if(i)for(let j=0;j<n;j++){const a=start+(i-1)*stride+j,b=a+1,c=b+stride,d=a+stride;indices.push(a,c,b,a,d,c);}
    }
    const end=start+(rings.length-1)*stride;
    for(let j=1;j<n-1;j++)indices.push(start,start+j,start+j+1,end,end+j+1,end+j);
  }
  function bead(center,extents,bone,cell,n=8,coatOnly=false){
    const [x,y,z]=center,[rx,ry,rz]=extents;
    loft([[-1,.045],[-.68,.72],[0,1],[.68,.72],[1,.045]].map(([t,r])=>[z+t*rz,x,y,rx*r,ry*r]),bone,n,cell,coatOnly);
  }
  // Longitudinal body sections give a slimmer chest, larger back and a
  // short broad muzzle, rather than spherical primitives for everything.
  loft([[-.43,0,.04,.075,.10],[-.36,0,.04,.19,.22],[-.16,0,.01,.237,.256],
    [.08,0,.015,.265,.31],[.29,0,-.009,.255,.28],[.43,0,-.06,.17,.18],[.49,0,-.06,.03,.045]],"body",16,12);
  loft([[-.315,0,-.075,.042,.042],[-.267,0,-.058,.145,.116],[-.18,0,-.035,.218,.184],
    [-.04,0,0,.252,.228],[.11,0,.014,.247,.234],[.245,0,.008,.165,.174],[.29,0,0,.035,.045]],"head",18,0);
  bead([0,0,0],[.134,.139,.137],"tail",15,9);
  for(const s of ["L","R"]){
    // Ears are broad paddles; local +Z along the ear, +Y on the pink face.
    loft([[0,0,0,.055,.043],[.10,0,0,.114,.054],[.23,0,0,.140,.057],[.39,0,.01,.126,.052],[.47,0,.01,.081,.036],[.50,0,.01,.025,.017],[.51,0,.01,.009,.009]],"ear"+s,14,13);
    bead([0,0,0],[.109,.095,.53],"front"+s,12,10,true);
    bead([0,0,0],[.093,.087,.55],"forearm"+s,12,10,true);
    bead([0,0,-.026],[.102,.070,.153],"frontFoot"+s,14,12);
    bead([0,0,0],[.191,.193,.59],"thigh"+s,12,14,true);
    bead([0,0,0],[.120,.115,.55],"shin"+s,12,10,true);
    bead([0,0,-.085],[.132,.068,.235],"rearFoot"+s,14,12);
  }
  const normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  for(const [a,b] of seams){
    const v=[0,1,2].map(i=>normals[a*3+i]+normals[b*3+i]),d=Math.hypot(...v)||1;
    for(const j of [a,b])for(let i=0;i<3;i++)normals[j*3+i]=v[i]/d;
  }
  template={positions,indices,uvs,colors,normals,matricesIndices,matricesWeights,eyeVertices};return template;
}
const rest={body:[0,.318,.045],head:[0,.552,-.325],shoulder:[.17,.29,-.27],elbow:[.182,.127,-.31],wrist:[.18,.070,-.39],hip:[.205,.355,.23],knee:[.265,.205,.07],ankle:[.245,.077,.35],rear:[.25,.069,.23]};
const extend={body:[0,.315,.045],head:[0,.485,-.456],shoulder:[.16,.32,-.31],elbow:[.16,.245,-.48],wrist:[.16,.15,-.64],hip:[.19,.33,.28],knee:[.20,.19,.54],ankle:[.18,.13,.77],rear:[.18,.12,.94]};
const land={...rest,body:[0,.325,.06],head:[0,.50,-.39],shoulder:[.17,.33,-.29],elbow:[.18,.17,-.42],wrist:[.18,.066,-.52],hip:[.20,.36,.24],knee:[.23,.28,-.01],ankle:[.22,.16,.09],rear:[.22,.14,.02]};
const upright={...rest,body:[0,.545,.205],head:[0,.975,-.055],shoulder:[.16,.742,.020],elbow:[.17,.64,-.055],wrist:[.16,.60,-.155],hip:[.20,.34,.29],knee:[.265,.21,.09],ankle:[.245,.077,.35],rear:[.25,.069,.23]};
const graze={...rest,body:[0,.33,.065],head:[0,.31,-.45],shoulder:[.17,.29,-.29],elbow:[.18,.145,-.36],wrist:[.18,.066,-.44]};
const sniff={...rest,body:[0,.33,.045],head:[0,.43,-.43],shoulder:[.17,.29,-.29],elbow:[.18,.145,-.36],wrist:[.18,.070,-.39]};
const blend=(a,b,t)=>Object.fromEntries(Object.keys(rest).map(k=>[k,a[k].map((v,i)=>lerp(v,b[k][i],t))]));
const envelope=t=>smooth(t/.19)*(1-smooth((t-.80)/.20));
export function rabbitPose(kind,t,motion=0,seconds=0){
  t=clamp(t,0,1);let parts=rest,squash=0,stretch=0,bodyPitch=0,headPitch=0,headYaw=0,headRoll=0,bodyRoll=0,ears=0,alert=0,groom=0;
  const breathe=Math.sin(seconds*3.2),curiosity=Math.sin(seconds*1.54)+.28*Math.sin(seconds*3.1);
  if(["hop","bound","return"].includes(kind)){
    const fast=kind==="bound";
    if(t<.16){squash=Math.sin(t/.16*Math.PI)*.09;parts=blend(rest,extend,smooth((t-.07)/.09)*.25);}
    else if(t<.40){stretch=smooth((t-.16)/.24);parts=blend(rest,extend,stretch);ears=stretch;}
    else if(t<.75){stretch=1-smooth((t-.40)/.35);parts=blend(extend,land,1-stretch);ears=.9-.4*(1-stretch);}
    else{parts=blend(land,rest,smooth((t-.75)/.25));squash=Math.sin((t-.75)/.25*Math.PI)*.085;ears=(1-smooth((t-.75)/.25))*.5;}
    bodyPitch=.10*Math.sin(motion*Math.PI*2);headPitch=.10*stretch;
    if(fast)ears*=1.15;
  }else if(kind==="alert"||kind==="groom"||kind==="survey"){
    // Alert is a held stance, not another up-down cycle on each clock reset.
    // Positive pitch raises the front of the local -Z facing body.
    alert=kind==="alert"?1:envelope(t)*(kind==="survey"?1:.88);
    parts=blend(rest,upright,alert);bodyPitch=1.13*alert;headPitch=.10*alert;
    groom=kind==="groom"?alert:0;
    const looking=kind==="alert",tilt=Math.tanh(Math.sin(seconds*.83)*3);
    headYaw=curiosity*(looking?.035:.18)*alert*(1-groom);
    headRoll=(looking?.29*tilt:.085*Math.sin(seconds*2.2))*alert;
  }else if(kind==="curious"){
    parts=blend(rest,sniff,.24);headPitch=.09+.035*Math.sin(seconds*3.7);
    headYaw=.045*curiosity;headRoll=.32*Math.tanh(Math.sin(seconds*.83)*3);ears=-.10;
  }else if(kind==="graze"||kind==="sniff"){
    const g=kind==="graze"?(.93+.07*Math.sin(seconds*1.9)):envelope(t);
    parts=blend(rest,kind==="graze"?graze:sniff,g);headPitch=-(kind==="graze"?.47:.24)*g;
    headYaw=curiosity*(kind==="sniff"?.32:.20)*g;headRoll=.05*Math.sin(seconds*3.7)*g;
    headPitch+=.046*Math.sin(seconds*10.5)*g;ears=.12*g;
  }else {
    parts=blend(rest,sniff,.15+.15*Math.sin(seconds*1.7));
    headYaw=curiosity*.24;headPitch=.045*Math.sin(seconds*3.7);headRoll=.045*Math.sin(seconds*2.3);
  }
  if(!["hop","bound","return"].includes(kind)){
    // Small independent breathing and nose/weight shifts; paws stay planted.
    if(parts===rest)parts=blend(rest,rest,0);
    parts.body[1]+=.013*breathe;parts.head[1]+=.014*breathe+.012*Math.sin(seconds*6.8);
    parts.head[0]+=.026*curiosity;parts.head[2]+=.016*Math.sin(seconds*5.4);
    squash+=.018*breathe;bodyRoll=.034*Math.sin(seconds*1.9);
  }
  return {parts,squash,stretch,bodyPitch,headPitch,headYaw,headRoll,bodyRoll,ears,alert,groom};
}
export function rabbitTailAnchor(p){
  // The tail follows the same body transform as the rump. Its local anchor
  // is just behind the broad rear ring and slightly above the centerline.
  const {parts:g,squash,stretch,bodyPitch,bodyRoll}=p;
  const y=.025*(1-squash-.10*stretch),z=.452*(1+.15*stretch),c=Math.cos(bodyPitch),s=Math.sin(bodyPitch);
  const py=y*c-z*s,pz=y*s+z*c;
  return [g.body[0]-py*Math.sin(bodyRoll),Math.max(.139,g.body[1]+py*Math.cos(bodyRoll)),g.body[2]+pz];
}
export function createRabbit(scene,variant="chestnut",label="rabbit"){
  const B=BABYLON,{eyeVertices,...geometry}=modelData();
  const rig=createAnimalSkin(scene,label,names,geometry,getMaterial(scene,variant),[-.46,-.08,-.86],[.46,1.66,1.20]),{mesh:m,set,segment}=rig;
  const uvs=new Float32Array(geometry.uvs);m.setVerticesData(B.VertexBuffer.UVKind,uvs,true);
  let eyeFrame=-1;
  function eyes(seconds,phase,kind){
    const frame=rabbitEyeFrame(seconds,phase,kind);if(frame===eyeFrame)return;eyeFrame=frame;
    for(const [i,u,v] of eyeVertices){const uv=tile(frame,u,v);uvs[i*2]=uv[0];uvs[i*2+1]=uv[1];}
    m.updateVerticesData(B.VertexBuffer.UVKind,uvs);
  }
  const phaseSeed=[...label].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))|0,17)>>>0;
  const earSize=1+((phaseSeed%13)-6)*.008;
  let previous=null,lastKind=null,lastSeconds=-Infinity,transitionAt=-Infinity,transitionFrom=null;
  function pose(kind,t,motion,seconds,phase=0){
    let p=rabbitPose(kind,t,motion,seconds+phase);
    if(lastKind!==kind||seconds<lastSeconds){transitionFrom=previous;transitionAt=seconds;lastKind=kind;}
    const duration=kind==="bound"||kind==="hop"||kind==="return"?.095:.24;
    if(transitionFrom&&seconds-transitionAt<duration){
      const u=smooth((seconds-transitionAt)/duration),from=transitionFrom;
      p={...p,parts:blend(from.parts,p.parts,u)};
      for(const k of ["squash","stretch","bodyPitch","headPitch","headYaw","headRoll","bodyRoll","ears","alert","groom"])p[k]=lerp(from[k],p[k],u);
    }
    previous=p;lastSeconds=seconds;
    const {parts:g,squash,stretch,bodyPitch,headPitch,headYaw,headRoll,bodyRoll,ears,alert,groom}=p;
    set("body",...g.body,1+squash*.5,1-squash-.10*stretch,1+.15*stretch,0,bodyPitch,bodyRoll);
    const head=[g.head[0],g.head[1]-.06*groom,g.head[2]-.010*Math.sin(seconds*11)*alert],pitch=headPitch-.14*groom;
    set("head",...head,1,1+squash*.1,1,headYaw,pitch,headRoll);
    set("tail",...rabbitTailAnchor(p),1,1,1,0,.16*Math.sin(seconds*5+phase)*stretch,bodyRoll);
    eyes(seconds,phase,kind);
    for(const [side,sign] of [["L",1],["R",-1]]){
      // Ears inherit the head transform, with independent small turns and
      // springy lag rather than floating at fixed world-space coordinates.
      const twitch=Math.pow(Math.max(0,Math.sin(seconds*1.65+sign*1.9+phase)),10)*.19;
      const lx=sign*.137,ly=.196,lz=.03,xr=lx*Math.cos(headRoll)-ly*Math.sin(headRoll),yr=lx*Math.sin(headRoll)+ly*Math.cos(headRoll);
      const ey=yr*Math.cos(pitch)-lz*Math.sin(pitch),ez=yr*Math.sin(pitch)+lz*Math.cos(pitch);
      const ex=xr*Math.cos(headYaw)+ez*Math.sin(headYaw),z=-xr*Math.sin(headYaw)+ez*Math.cos(headYaw);
      set("ear"+side,head[0]+ex,head[1]+ey,head[2]+z,1,1,earSize+(sign===1?.02:-.015),headYaw+sign*.28+twitch+.075*Math.sin(seconds*2+sign*2),-1.27+ears*.98+.10*Math.sin(seconds*4+sign)*stretch+pitch,sign*(.20+alert*.06)+headRoll);
      const w=[...g.wrist],e=[...g.elbow];if(groom){w[1]+=(.18+.035*Math.sin(seconds*7+sign*1.1))*groom;w[2]-=.12*groom;e[1]+=.09*groom;}
      segment("front"+side,g.shoulder,e,sign);segment("forearm"+side,e,w,sign);
      segment("thigh"+side,g.hip,g.knee,sign);segment("shin"+side,g.knee,g.ankle,sign);
      set("frontFoot"+side,sign*w[0],w[1],w[2],1,1,1,-sign*.07,-.40*alert-.12*stretch);
      set("rearFoot"+side,sign*g.rear[0],g.rear[1],g.rear[2],1,1,1,-sign*.12,-.25*stretch);
    }
  }
  pose("rest",0,0,0);
  return {...rig,pose,palette(name){m.material=getMaterial(scene,name);}};
}
