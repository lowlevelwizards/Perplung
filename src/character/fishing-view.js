import {bobberAt,fishingPhase,fishingHabitat} from "../game/fishing.js";
import {rodTip} from "../objects/fishing.js";
import {setGripScale,gripRotation} from "./held.js";
import {clamp,smooth,lerp} from "../math.js";
import {tickRate} from "../game/day-clock.js";

// The world owns the cast and catch. A local or remote character samples
// the same timestamped action, with one float, one line and one caught fish.
export function createFishingPresenter(viewport,character,assets,surfaceEffects,{ambient=false}={}){
  const B=BABYLON,V=B.Vector3,Q=B.Quaternion,{scene}=viewport,{root,rig,sockets}=character;
  let bobber=null,line=null,fish=null,fishId=null,actionId=null,lastEvent="",previousRod=null,ambientAge=0,carryFloat=null;
  const points=Array.from({length:8},()=>new V()),v=p=>new V(p.x,p.y,p.z),lastTip=new V(),lastFloat=new V();
  let lastSag=-1;
  const bends=new WeakMap();
  // Only a held rod gets a private dynamic buffer. The shared world mesh
  // stays immutable; no per-frame geometry allocations or extra draw calls.
  function bendRod(mesh,amount){
    let b=bends.get(mesh);
    if(!b&&Math.abs(amount)<.004)return 0;
    const position=B.VertexBuffer.PositionKind,normal=B.VertexBuffer.NormalKind;
    if(!b){
      mesh.makeGeometryUnique();
      const p=Float32Array.from(mesh.getVerticesData(position)),n=Float32Array.from(mesh.getVerticesData(normal));
      b={p,n,positions:p.slice(),normals:n.slice(),amount:0};bends.set(mesh,b);
      mesh.setVerticesData(position,b.positions,true);mesh.setVerticesData(normal,b.normals,true);
    }
    if(Math.abs(amount-b.amount)<.004&&amount!==0)return b.amount;
    if(amount===b.amount)return amount;
    b.amount=amount;
    for(let i=0;i<b.p.length;i+=3){
      const t=clamp((b.p[i]-.12)/.82,0,1),slope=2*amount*t/.82;
      b.positions[i+1]=b.p[i+1]+amount*t*t;
      const x=b.n[i]-slope*b.n[i+1],y=b.n[i+1],z=b.n[i+2],l=Math.hypot(x,y,z)||1;
      b.normals[i]=x/l;b.normals[i+1]=y/l;b.normals[i+2]=z/l;
    }
    mesh.updateVerticesData(position,b.positions,false);mesh.updateVerticesData(normal,b.normals,false);
    return amount;
  }
  function clear(){
    bobber?.setEnabled(false);line?.setEnabled(false);fish?.dispose();fish=null;fishId=null;lastEvent="";actionId=null;
    if(previousRod&&!previousRod.isDisposed()){
      bendRod(previousRod,0);const item=previousRod.metadata?.fishingItem;if(item){previousRod.rotationQuaternion=gripRotation(B,"rod","R");setGripScale(B,previousRod,item);}
    }
    previousRod=null;carryFloat=null;lastSag=-1;
  }
  function ensure(){
    if(!bobber){bobber=assets.bobber.mesh.clone("fishing float",null,true);bobber.isPickable=false;bobber.scaling.setAll(.8);}
    if(!line){line=B.MeshBuilder.CreateLines("fishing line",{points,updatable:true},scene);line.color=new B.Color3(.86,.79,.63);line.isPickable=false;line.alwaysSelectAsActiveMesh=true;}
    bobber.setEnabled(true);line.setEnabled(true);
  }
  function poseRod(mesh,item,a,tick){
    const phase=fishingPhase(a,tick),{ik,bones,skeleton}=rig,
      t=clamp((tick-a.startTick)/Math.max(1,a.castEnd-a.startTick),0,1),
      reel=a.reelStart==null?0:clamp((tick-a.reelStart)/Math.max(1,a.finishTick-a.reelStart),0,1),
      pull=phase==="reel"?Math.sin(Math.PI*reel):0;
    // The wrist and line lead a brief windup and cast; left hand braces
    // the shaft rather than mirroring an unrelated throwing gesture.
    let pitch=.33;
    if(phase==="cast"){pitch=t<.23?lerp(.33,1.65,smooth(t/.23)):lerp(1.65,.33,smooth((t-.23)/.30));}
    else if(phase==="nibble")pitch+=.024*Math.sin(tick*.30);
    else if(phase==="bite")pitch-=.12+.033*Math.sin(tick*.5);
    else if(phase==="reel")pitch+=.80*pull;
    const forward=new V(.22*Math.cos(pitch),Math.sin(pitch),-.976*Math.cos(pitch)).normalize(),rightGrip=new V(-.15,.70+.06*pull,-.18+.055*Math.max(0,Math.sin(pitch))),
      wristX=new V(.52,.28,.80).normalize(),wz=V.Cross(wristX,V.Up()).normalize(),wy=V.Cross(wz,wristX).normalize(),wq=Q.RotationQuaternionFromAxis(wristX,wy,wz),shift=new V(-.077,-.024,0);
    shift.rotateByQuaternionToRef(wq,shift);
    root.computeWorldMatrix(true);character.meshes[0].computeWorldMatrix(true);skeleton.computeAbsoluteMatrices();
    ik.solve("handR",rightGrip.subtract(shift),null,new V(-.65,-.55,.35));bones.wristR.setRotationQuaternion(wq,B.Space.WORLD);
    skeleton.computeAbsoluteMatrices();skeleton.prepare(true);sockets.handR.computeWorldMatrix(true);
    const parent=sockets.handR.getWorldMatrix(),worldQ=new Q(),parentQ=new Q(),world=root.getWorldMatrix();
    world.decompose(undefined,worldQ);parent.decompose(undefined,parentQ);
    const az=new V(.976,0,.22).normalize(),ay=V.Cross(az,forward).normalize();
    mesh.rotationQuaternion=parentQ.conjugate().multiply(worldQ.multiply(Q.RotationQuaternionFromAxis(forward,ay,az)));
    setGripScale(B,mesh,item,1);mesh.computeWorldMatrix(true);
    const bend=bendRod(mesh,phase==="cast"?-.11*Math.sin(Math.PI*t):phase==="bite"?-.13-.035*Math.sin(tick*.45):phase==="nibble"?-.025*Math.sin(tick*.3):phase==="reel"?-.12*pull:0),
      localTip=V.FromArray(rodTip);localTip.y+=bend;
    const tip=V.TransformCoordinates(localTip,mesh.getWorldMatrix()),
      inv=world.clone().invert(),contact=V.TransformCoordinates(V.TransformCoordinates(new V(-.43,.025,.03),mesh.getWorldMatrix()),inv),
      shoulder=ik.position("shoulderL"),wrist=contact.add(shoulder.subtract(contact).normalize().scale(.075));
    ik.solve("handL",wrist,null,new V(.65,-.55,.15));
    skeleton.computeAbsoluteMatrices();skeleton.prepare(true);mesh.computeWorldMatrix(true);
    return tip;
  }
  function ripple(p,strength=.45){surfaceEffects?.waterImpact(p.x,p.z,strength);viewport.waterEntryRipple?.(p.x,p.z,strength);}
  function showLine(tip,float,sag){
    if(lastSag===sag&&V.DistanceSquared(tip,lastTip)<1e-8&&V.DistanceSquared(float,lastFloat)<1e-8)return;
    lastTip.copyFrom(tip);lastFloat.copyFrom(float);lastSag=sag;
    for(let i=0;i<points.length;i++){const t=i/(points.length-1);V.LerpToRef(tip,float,t,points[i]);points[i].y-=sag*4*t*(1-t);}
    B.MeshBuilder.CreateLines("fishing line",{points,instance:line});
  }
  function update(a,tick,dt,visible,rod,item){
    if(!visible||!rod||!item){
      if(actionId!==null||carryFloat)clear();
      if(visible&&ambient){ambientAge+=dt;if(ambientAge>6.5){ambientAge=0;const p=root.position;
        for(let n=0;n<12;n++){const r=1.5+n*.35,angle=tick*.005+n*2.399963,q={x:p.x+Math.cos(angle)*r,z:p.z+Math.sin(angle)*r};if(fishingHabitat(q)){viewport.waterEntryRipple?.(q.x,q.z,.46);break;}}
      }}return;
    }
    if(!a){
      if(actionId!==null)clear();ensure();
      const tip=V.TransformCoordinates(V.FromArray(rodTip),rod.computeWorldMatrix(true)),target=tip.add(new V(0,-.19,0));
      if(!carryFloat||V.Distance(carryFloat,target)>.6)carryFloat=target;else V.LerpToRef(carryFloat,target,1-Math.exp(-dt/.085),carryFloat);
      const delta=carryFloat.subtract(tip);if(delta.length()>.23)carryFloat.copyFrom(tip.add(delta.normalize().scale(.23)));
      bobber.position.copyFrom(carryFloat);bobber.rotation.z=Math.PI/2;showLine(tip,carryFloat,.012);return;
    }
    const key=a.rodId+":"+a.startTick;
    if(actionId!==key){clear();actionId=key;ensure();}
    previousRod=rod;rod.metadata={...rod.metadata,fishingItem:item};
    const tip=poseRod(rod,item,a,tick),phase=fishingPhase(a,tick),float=v(bobberAt(a,tick));
    if(phase==="cast"){
      const t=clamp((tick-a.startTick)/(a.castEnd-a.startTick),0,1),u=smooth((t-.28)/.72);
      V.LerpToRef(tip,v(a.cast),u,float);float.y+=.65*Math.sin(Math.PI*u);
    }else if(phase==="reel"){
      const t=clamp((tick-a.reelStart)/(a.finishTick-a.reelStart),0,1),u=smooth(t);
      V.LerpToRef(v(a.reelFrom),tip,u,float);float.y+=.18*Math.sin(Math.PI*u);
      if(a.catch){
        if(fishId!==a.catch.id){fish?.dispose();fishId=a.catch.id;fish=assets[a.catch.kind].mesh.clone("hooked "+a.catch.kind,null,true);fish.setEnabled(true);fish.isPickable=false;fish.scaling.set(...a.catch.scale);}
        const dest=new V(a.catch.landing.x,a.catch.landing.surfaceY+.07,a.catch.landing.z);
        V.LerpToRef(v(a.reelFrom),dest,u,fish.position);fish.position.y+=.66*Math.sin(Math.PI*u);
        fish.rotation.set(lerp(.3,Math.PI/2,smooth(u))+.18*Math.sin(tick*.48)*(1-u),a.catch.yaw+.35*Math.sin(tick*.39)*(1-u),.16*Math.sin(tick*.52)*(1-u));
      }
    }
    bobber.position.copyFrom(float);bobber.rotation.z=Math.PI/2+(phase==="bite"?.24*Math.sin(tick*.33):.04*Math.sin(tick*.14));
    const sag=phase==="bite"||phase==="reel"?.035:phase==="cast"?.08:.16;
    showLine(tip,float,sag);
    const event=phase==="wait"?"splash":phase==="nibble"?"nibble":phase==="bite"?"bite":"";
    if(event&&event!==lastEvent){ripple(float,event==="bite"?.85:event==="nibble"?.38:.55);lastEvent=event;}
  }
  return {update,clear,dispose(){clear();bobber?.dispose();line?.dispose();}};
}
