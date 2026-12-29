import {generatedRGBA} from "../environment/procedural-textures.js";
import {createAnimalSkin} from "./skin.js";
import {setGloss} from "../materials.js";
import {clamp,lerp,smooth} from "../math.js";

// One skinned silhouette, two wing segments, painted plumage and matte
// eyes. Species vary only the pigment and a few intentional proportions.
const colors={
  robin:{base:"#B77B4A",top:"#D7A46B",shade:"#915B48",bib:"#F07836",belly:"#E8C999",wing:"#A16A42",beak:"#504239",feet:"#72503B"},
  blueTit:{base:"#6F9668",top:"#8FAD75",shade:"#426C69",bib:"#ECC440",belly:"#F3D76B",wing:"#318CA5",beak:"#464D49",feet:"#726559"},
  blackbird:{base:"#504C57",top:"#756E79",shade:"#3C3845",bib:"#49464F",belly:"#45424B",wing:"#504C58",beak:"#F2A73F",feet:"#75574A"}
};
const names=["body","head","beak","jaw","tail",...["L","R"].flatMap(s=>["wing","tip","leg","foot"].map(n=>n+s))];
const RGB=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mix=(a,b,t)=>a.map((v,i)=>Math.round(lerp(v,b[i],clamp(t,0,1))));
const tile=(i,u,v)=>[(i%2*128+1.5+u*125)/256,(Math.floor(i/2)*128+1.5+v*125)/512];
const cache=new WeakMap();
function coatTexture(scene,variant){
  const B=BABYLON,p=Object.fromEntries(Object.entries(colors[variant]??colors.robin).map(([k,v])=>[k,RGB(v)])),data=new Uint8Array(256*512*4);
  for(let y=0;y<512;y++)for(let x=0;x<256;x++){
    const i=Math.floor(y/128)*2+Math.floor(x/128),u=clamp((x%128-.5)/125,0,1),v=clamp((y%128-.5)/125,0,1),h=Math.sin(u*Math.PI*2);
    let c=mix(p.base,h>0?p.top:p.shade,Math.abs(h)*.56);
    if(i<4){
      // Eye stays painted into the face; four blink frames, no eye mesh.
      if(variant==="robin")c=mix(c,p.bib,(1-smooth((v-.46)/.18))*smooth((h+.70)/.24)*(1-smooth((h-.70)/.30)));
      else if(variant==="blueTit"){
        c=mix([227,227,209],[49,119,148],smooth((h-.36)/.22));
        const stripe=(1-smooth((Math.abs(h-.30)-.08)/.055))*(1-smooth((v-.82)/.12));
        c=mix(c,[44,66,75],Math.max(stripe,1-smooth((h+.50)/.16)));
      }
      const side=u<.25||u>.75?.077:.423,delta=Math.min(Math.abs(u-side),1-Math.abs(u-side));
      const eye=i===3?Math.hypot((v-.37-.012*Math.cos(delta/.044*Math.PI))/.009,delta/.041):Math.hypot((v-.37)/.077,delta/(.041*[1,.65,.30][i]));
      if(variant==="blackbird"&&i===0)c=mix(c,[220,156,65],1-smooth((eye-1.05)/.18));
      c=mix(c,[35,29,27],1-smooth((eye-.82)/.18));
    }else if(i===4){
      const belly=1-smooth((h+.17)/.30),front=1-smooth((v-(variant==="robin"?.30:.54))/.25);
      c=mix(c,p.belly,belly);
      c=mix(c,p.bib,front*(.80+.20*belly)*(variant==="robin"?smooth((h+.50)/.35):1));
    }else if(i===5){
      c=mix(p.wing,h>0?p.top:p.shade,Math.abs(h)*.25);
      const mark=Math.sin((v+.10*Math.cos(u*Math.PI*2))*Math.PI*5),lines=smooth((mark-.88)/.10)*.22;
      c=mix(c,p.shade,lines);
    }else if(i===6)c=mix(p.beak,p.top,Math.max(0,h)*.22);
    else c=mix(p.feet,p.shade,Math.max(0,-h)*.20);
    const off=(y*256+x)*4;data[off]=c[0];data[off+1]=c[1];data[off+2]=c[2];data[off+3]=255;
  }
  const t=generatedRGBA(data,256,512,scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);t.wrapU=t.wrapV=B.Texture.CLAMP_ADDRESSMODE;return t;
}
function material(scene,variant){
  let m=cache.get(scene);if(!m){m=new Map();cache.set(scene,m);}
  if(!m.has(variant)){
    const B=BABYLON,mat=setGloss(new B.StandardMaterial("bird coat "+variant,scene),0);mat.diffuseColor=B.Color3.White();mat.diffuseTexture=coatTexture(scene,variant);m.set(variant,mat);
  }
  return m.get(variant);
}
let template;
function geometry(){
  if(template)return template;
  const B=BABYLON,positions=[],indices=[],uvs=[],colors=[],matricesIndices=[],matricesWeights=[],seams=[],eyeVertices=[];
  function vert(x,y,z,u,v,bone,cell){
    const i=positions.length/3;if(cell===0)eyeVertices.push([i,u,v]);
    positions.push(x,y,z);uvs.push(...tile(cell,u,v));colors.push(1,1,1,1);matricesIndices.push(names.indexOf(bone),0,0,0);matricesWeights.push(1,0,0,0);return i;
  }
  function loft(rings,bone,n,cell){
    const base=positions.length/3,stride=n+1;
    for(let i=0;i<rings.length;i++){
      const [z,x,y,rx,ry]=rings[i];
      for(let j=0;j<=n;j++){const u=j/n,a=u*Math.PI*2;vert(x+rx*Math.cos(a),y+ry*Math.sin(a),z,u,i/(rings.length-1),bone,cell);}
      seams.push([base+i*stride,base+i*stride+n]);
      if(i)for(let j=0;j<n;j++){const a=base+(i-1)*stride+j,b=a+1,c=b+stride,d=a+stride;indices.push(a,c,b,a,d,c);}
    }
    const end=base+(rings.length-1)*stride;for(let i=1;i<n-1;i++)indices.push(base,base+i,base+i+1,end,end+i+1,end+i);
  }
  function bead([x,y,z],[rx,ry,rz],bone,cell,n=8){
    loft([[-1,.03],[-.65,.75],[0,1],[.65,.75],[1,.03]].map(([t,r])=>[z+t*rz,x,y,rx*r,ry*r]),bone,n,cell);
  }
  loft([[-.40,0,.05,.045,.08],[-.355,0,.04,.13,.18],[-.27,0,.025,.236,.287],[-.16,0,.01,.29,.33],[.06,0,0,.31,.35],[.21,0,-.02,.28,.306],[.34,0,-.035,.194,.215],[.43,0,-.035,.082,.106],[.47,0,-.035,.025,.035]],"body",16,4);
  loft([[-.255,0,-.015,.026,.04],[-.225,0,-.01,.102,.119],[-.16,0,-.005,.187,.19],[-.07,0,0,.232,.235],[.07,0,.018,.239,.24],[.16,0,.015,.202,.213],[.23,0,.006,.122,.137],[.27,0,0,.026,.035]],"head",16,0);
  loft([[-.185,0,0,.009,.007],[-.11,0,.012,.057,.04],[-.015,0,0,.086,.066],[.035,0,0,.047,.038]],"beak",7,6);
  loft([[-.179,0,0,.009,.007],[-.07,0,0,.063,.024],[.023,0,0,.075,.025]],"jaw",7,6);
  // Tapered paddle with a subtly split tail edge. One feather mass.
  loft([[0,0,0,.08,.03],[.15,0,0,.14,.048],[.34,0,0,.18,.048],[.43,0,0,.157,.031],[.47,0,0,.078,.014]],"tail",12,5);
  for(const s of ["L","R"]){
    loft([[0,0,0,.085,.044],[.10,0,0,.178,.057],[.22,0,0,.231,.060],[.35,0,0,.213,.052],[.44,0,0,.151,.035],[.49,0,0,.065,.018]],"wing"+s,12,5);
    // Broad overlapping outer feather section, folding beneath the first
    // paddle and spreading with its own delayed wingbeat.
    loft([[0,0,0,.11,.038],[.12,.025,0,.20,.045],[.27,.045,0,.216,.039],[.39,.04,0,.189,.029],[.48,.025,0,.126,.018],[.52,.015,0,.059,.010]],"tip"+s,12,5);
    bead([0,0,0],[.047,.049,.5],"leg"+s,7,8);
    bead([0,0,-.025],[.071,.038,.099],"foot"+s,7,8);
    for(const j of [-1,0,1])bead([j*.043,-.002,-.076-Math.abs(j)*-.016],[.025,.024,.061],"foot"+s,7,6);
  }
  const normals=[];B.VertexData.ComputeNormals(positions,indices,normals);
  for(const [a,b] of seams){const v=[0,1,2].map(i=>normals[a*3+i]+normals[b*3+i]),d=Math.hypot(...v)||1;for(const j of [a,b])for(let i=0;i<3;i++)normals[j*3+i]=v[i]/d;}
  template={positions,indices,uvs,colors,normals,matricesIndices,matricesWeights,eyeVertices};return template;
}
const envelope=t=>smooth(t/.18)*(1-smooth((t-.80)/.20));
export function birdPose(kind,t,motion=0,seconds=0,variant="robin"){
  t=clamp(t,0,1);
  let spread=0,flap=0,lift=0,crouch=0,bodyPitch=.06,headPitch=0,headYaw=0,headRoll=0,tail=.17,jaw=0,tuck=0,puff=0,stretchSide=0,shake=0;
  const scan=Math.sin(seconds*1.25)+.26*Math.sin(seconds*3.6),breath=.012*Math.sin(seconds*4.2);
  if(["flight","flee","startled","takeoff","land"].includes(kind)){
    const f=kind==="takeoff"?smooth(t/.30):kind==="land"?1-smooth((t-.60)/.40):envelope(t);
    spread=f;const power=(kind==="flee"||kind==="startled")?.92:1-.70*smooth((t-.32)/.13)*(1-smooth((t-.61)/.14));
    flap=Math.sin(seconds*Math.PI*2*((kind==="flee"||kind==="startled")?6.2:5.3))*power*f;
    crouch=.10*Math.sin(Math.PI*clamp(t/.10,0,1))+.06*Math.sin(Math.PI*smooth((t-.90)/.10));
    tuck=kind==="land"?1-smooth((t-.57)/.29):kind==="takeoff"?smooth((t-.12)/.30):smooth((t-.12)/.14)*(1-smooth((t-.76)/.17));tail=.13+.34*smooth((t-.68)/.20)*(1-smooth((t-.91)/.09));
    bodyPitch=.22*Math.sin(t*Math.PI)+.22*smooth((t-.68)/.16)*(1-smooth((t-.92)/.08));
  }else if(kind==="hop"){
    crouch=.06*Math.sin(Math.PI*clamp(t/.16,0,1))+.065*Math.sin(Math.PI*clamp((t-.84)/.16,0,1));tuck=.48*Math.sin(Math.PI*motion);tail=.17+.23*Math.sin(motion*Math.PI);bodyPitch=.10+.08*Math.sin(motion*Math.PI*2);
  }else if(kind==="peck"){
    const pulse=Math.pow(Math.max(0,Math.sin(seconds*6.8)),3)*envelope(t);crouch=.09*pulse;bodyPitch=-.56*pulse;headPitch=-.46*pulse;lift=-.19*pulse;tail=.17-.28*pulse;
  }else if(kind==="roost"){
    // A drowsy little puff, chest down and head resting on the shoulder.
    puff=.17;crouch=.16;bodyPitch=.12;headYaw=.76;headPitch=-.27;headRoll=.13;lift=-.10;tail=.12;
  }else if(kind==="wake"){
    const p=envelope(t);puff=.12*(1-t);crouch=.08*(1-t);headPitch=.20*p;
    spread=.62*p;stretchSide=.42;tail=.16+.23*p;lift=.04*p;
  }else if(kind==="foodInspect"){
    const p=envelope(t),turn=smooth(t/.32)-2*smooth((t-.56)/.23);
    headRoll=.34*p*turn;headPitch=-.24*p;lift=-.05*p;tail=.22;
  }else if(kind==="foodEat"){
    const bite=smooth((t-.18)/.29)*(1-smooth((t-.57)/.25)),chew=smooth((t-.57)/.18)*(1-smooth((t-.91)/.09));
    crouch=.11*bite;bodyPitch=-.63*bite;headPitch=-.53*bite+.15*chew;lift=-.22*bite;
    jaw=.29*smooth((t-.27)/.18)*(1-smooth((t-.51)/.09))+.07*Math.sin(t*Math.PI*14)**2*chew;tail=.20-.22*bite;
  }else if(kind==="foodSatisfied"){
    const p=envelope(t);puff=.08*p;headPitch=.17*p;headRoll=.19*p*Math.sin(t*Math.PI*2);
    lift=.035*p;tail=.17+.15*Math.sin(t*Math.PI*3)**2*p;jaw=.19*Math.sin(t*Math.PI*5)**2*p;
  }else if(kind==="rummage"){
    // Peck, grasp, then flip a leaf to one side. Two deliberate cycles
    // rather than a frantic sinusoidal bob.
    const u=(t*2)%1,p=smooth(u/.20)*(1-smooth((u-.42)/.24)),flick=smooth((u-.35)/.19)*(1-smooth((u-.73)/.20)),side=t<.5?-1:1;
    crouch=.105*p;bodyPitch=-.62*p;headPitch=-.70*p+.20*flick;
    lift=-.22*p;headYaw=side*.75*flick;headRoll=side*.19*flick;jaw=.25*flick;tail=.20-.33*p+.17*flick;
  }else if(kind==="ruffle"){
    const p=envelope(t),sh=Math.sin(t*Math.PI*17)*p;
    puff=.21*p;shake=.10*sh;spread=.12*p;flap=.22*sh;crouch=.03*p;headYaw=.08*sh;headRoll=.1*sh;tail=.17+.12*sh;
  }else if(kind==="stretch"){
    const p=envelope(t);
    stretchSide=(Math.sin((seconds-t*2.45)*.7)>0?1:-1);spread=.74*p;headRoll=-stretchSide*.18*p;headPitch=.17*p;tail=.20+.36*p;bodyPitch=.12*p;crouch=.04*p;
  }else if(kind==="hang"){
    const p=envelope(t);headYaw=.28*scan;headRoll=.20*Math.tanh(Math.sin(t*Math.PI*4)*3);headPitch=.17*p;tail=.17+.12*p;crouch=.04*p;
  }else if(kind==="preen"){
    const p=envelope(t),turn=1-2*smooth((t-.58)/.16);headYaw=1.4*p*turn;headPitch=-.66*p;headRoll=.27*p*turn;lift=-.14*p;spread=.13*p;tail=.22+.10*Math.sin(seconds*4)*p;
  }else if(kind==="call"||kind==="reply"){
    const p=Math.pow(Math.max(0,Math.sin(t*Math.PI*5)),2)*envelope(t);jaw=.32*p;headPitch=.22*p;lift=.035*p;tail=.17+.12*p;
  }else if(kind==="curious"||kind==="alert"||kind==="alarm"){
    // Anticipate then hold an intentional cock of the head, with a
    // small independent second look. Never swing the entire body.
    const p=envelope(t),look=smooth((t-.16)/.16)-2*smooth((t-.57)/.17);
    headYaw=(variant==="robin"?.59:.39)*p*look;
    headRoll=(variant==="robin"?.40:.27)*p*look;headPitch=.15*p+.04*Math.sin(seconds*3);
    if(kind==="alarm"){headPitch=.24*p;lift=.06*p;tail=.28;headYaw*=.7;}
    else if(kind==="alert"){headRoll*=.75;tail=.23;}
  }else{
    headYaw=.23*scan;headRoll=(kind==="alert"?.24:.10)*Math.tanh(Math.sin(seconds*1.13)*3);
    headPitch=.065*Math.sin(seconds*4.5);tail=.17+.13*Math.pow(Math.max(0,Math.sin(seconds*2.2)),6);
  }
  return {spread,flap,lift,crouch,bodyPitch,headPitch,headYaw,headRoll,tail,jaw,tuck,breath,puff,stretchSide,shake};
}
export function createBird(scene,variant="robin",label="bird"){
  const B=BABYLON,{eyeVertices,...geo}=geometry(),rig=createAnimalSkin(scene,label,names,geo,material(scene,variant),[-1.35,-.08,-.75],[1.35,1.22,1.2]),{mesh:m,set,segment}=rig;
  const uvs=new Float32Array(geo.uvs);m.setVerticesData(B.VertexBuffer.UVKind,uvs,true);
  let lastBlink=-1,coat=variant,last=null,previous=null,changedAt=-Infinity,oldKind=null,oldTime=-Infinity;
  const v=new B.Vector3(),rot=new B.Quaternion(),q=new B.Vector3();
  function offset(center,x,y,z,yaw,pitch,roll){
    B.Quaternion.RotationYawPitchRollToRef(yaw,pitch,roll,rot);v.set(x,y,z);v.rotateByQuaternionToRef(rot,q);
    return [center[0]+q.x,center[1]+q.y,center[2]+q.z];
  }
  function pose(kind,t,motion,seconds,phase=0){
    let p=birdPose(kind,t,motion,seconds+phase,coat);
    if(oldKind!==kind||seconds<oldTime){previous=last;changedAt=seconds;oldKind=kind;}
    if(previous&&seconds-changedAt<.105){const u=smooth((seconds-changedAt)/.105);for(const k in p)p[k]=lerp(previous[k],p[k],u);}
    last=p;oldTime=seconds;
    const {spread,flap,lift,crouch,bodyPitch,headPitch,headYaw,headRoll,tail,jaw,tuck,breath,puff,stretchSide,shake}=p;
    const long=coat==="blackbird"?1.13:coat==="blueTit"?.93:1,headScale=coat==="blackbird"?1.02:1.12;
    const body=[0,.475-crouch+breath,.035],head=offset(body,0,.262+lift,-.214*long,0,bodyPitch,0),hp=headPitch+bodyPitch*.50;
    set("body",...body,1+puff,1+breath*.6+puff*.45,long*(1+puff*.50),shake,bodyPitch,shake*.55);
    set("head",...head,headScale,headScale,headScale,headYaw,hp,headRoll);
    const beak=offset(head,0,-.015,-.229*headScale,headYaw,hp,headRoll);
    set("beak",...beak,1,1,coat==="blackbird"?1.2:1,headYaw,hp,headRoll);
    const lower=offset(head,0,-.023,-.219*headScale,headYaw,hp,headRoll);
    set("jaw",...lower,1,1,coat==="blackbird"?1.2:1,headYaw,hp-jaw,headRoll);
    set("tail",...offset(body,0,-.075,.40*long,0,bodyPitch,0),1+.35*spread,1,coat==="blackbird"?1.32:coat==="blueTit"?.78:.86,0,bodyPitch+tail);
    const blinkTime=((seconds+phase*1.9)%4.6+4.6)%4.6,blink=kind==="roost"?3:blinkTime>4.34?Math.round((1-clamp(Math.abs(blinkTime-4.47)/.13,0,1))*3):0;
    if(blink!==lastBlink){lastBlink=blink;for(const [i,u,v] of eyeVertices){const uv=tile(blink,u,v);uvs[i*2]=uv[0];uvs[i*2+1]=uv[1];}m.updateVerticesData(B.VertexBuffer.UVKind,uvs);}
    for(const [s,sign] of [["L",1],["R",-1]]){
      const wingSpread=spread*(1-Math.abs(stretchSide)*.45+stretchSide*sign*.45);
      const shoulder=offset(body,sign*lerp(.295,.242,wingSpread)*(1+puff*.6),.095,-.120*long,0,bodyPitch,0);
      const wy=sign*lerp(-.13,Math.PI/2,wingSpread),wp=lerp(.23,-flap*.94,wingSpread)+bodyPitch*(1-wingSpread),wr=sign*lerp(1.42,.05,wingSpread),wingZ=lerp(.85,1,wingSpread);
      set("wing"+s,...shoulder,1,1,wingZ,wy,wp,wr);
      const joint=offset(shoulder,0,0,lerp(.28,.37,wingSpread)*wingZ,wy,wp,wr),ty=wy-sign*lerp(.16,.15,wingSpread),tp=wp+lerp(.16,0,wingSpread)-flap*.22*wingSpread;
      joint[1]-=.035*(1-wingSpread);
      set("tip"+s,...joint,1,1,lerp(.48,1,wingSpread),ty,tp,wr);
      const hip=[.107,.28-crouch,.055],ankle=[.112,.039+.20*tuck,-.015+.19*tuck],foot=[sign*.112,.036+.22*tuck,-.04+.21*tuck];
      segment("leg"+s,hip,ankle,sign);set("foot"+s,...foot,1,1,1,-sign*.12,-.58*tuck);
    }
  }
  pose("rest",0,0,0);
  return {...rig,pose,palette(name){coat=name;m.material=material(scene,name);}};
}
