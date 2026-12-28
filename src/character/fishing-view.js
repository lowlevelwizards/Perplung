import {bobberAt,fishingPhase,fishingHabitat,biteStrength} from "../game/fishing.js";
import {rodTip,rodLength} from "../objects/fishing.js";
import {setGripScale,gripRotation} from "./held.js";
import {clamp,smooth,lerp} from "../math.js";

// The world owns the cast and catch. A local or remote character samples
// the same timestamped action, with one float, one line and one caught fish.
export function createFishingPresenter(viewport,character,assets,surfaceEffects,{ambient=false}={}){
  const B=BABYLON,V=B.Vector3,Q=B.Quaternion,{scene}=viewport,{root,rig,sockets}=character;
  let bobber=null,line=null,fish=null,fishId=null,actionId=null,lastEvent="",previousRod=null,ambientAge=0,carryFloat=null,castOrigin=null,reelOrigin=null,floatTilt=0;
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
      const flexStart=.12*rodLength,flexLength=rodTip[0]-flexStart,t=clamp((b.p[i]-flexStart)/flexLength,0,1),slope=2*amount*t/flexLength;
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
    previousRod=null;carryFloat=null;castOrigin=null;reelOrigin=null;lastSag=-1;
  }
  function ensure(){
    if(!bobber){bobber=assets.bobber.mesh.clone("fishing float",null,true);bobber.isPickable=false;bobber.scaling.setAll(.8);}
    if(!line){line=B.MeshBuilder.CreateLines("fishing line",{points,updatable:true},scene);line.color=new B.Color3(.86,.79,.63);line.isPickable=false;line.alwaysSelectAsActiveMesh=true;}
    bobber.setEnabled(true);line.setEnabled(true);
  }
  function poseRod(mesh,item,a,tick){
    const phase=fishingPhase(a,tick),{ik,bones,skeleton}=rig,power=a.power??.5,
      wind=clamp((tick-a.startTick)/Math.max(1,a.releaseTick-a.startTick),0,1),
      flight=clamp((tick-a.releaseTick)/Math.max(1,a.castEnd-a.releaseTick),0,1),
      reel=a.reelStart==null?0:clamp((tick-a.reelStart)/Math.max(1,a.finishTick-a.reelStart),0,1),
      load=smooth(wind/.70),snap=smooth((wind-.70)/.30),
      lift=smooth(reel/.25)*(1-smooth((reel-.62)/.38)),
      tension=biteStrength(a,tick),
      hooked=phase==="reel"&&!!a.catch;
    // Longer reaches draw the arm and rod farther back; the short forward
    // snap is followed by a settling arc instead of an instantaneous stop.
    let pitch=.37,reach=0,raise=0,bend=0;
    if(phase==="cast"){
      if(tick<a.releaseTick){
        pitch=lerp(lerp(.76,lerp(1.72,2.25,power),load),.13,snap);
        reach=lerp(-.105*load,.115,snap);raise=.105*load-.065*snap;
        bend=lerp(.09*load,-lerp(.10,.23,power),snap);
      }else{
        const settle=smooth(flight/.55),ring=Math.sin(flight*16)*Math.exp(-flight*6)*(1-flight);
        pitch=lerp(.13,.37,settle)+.14*ring;reach=.115*(1-settle);raise=.04*(1-settle);
        bend=-lerp(.10,.23,power)*(1-settle)+.07*ring;
      }
    }else if(tension>0){
      pitch-=tension*(.12+.035*Math.sin(tick*.28));bend=-tension*(.28+.045*Math.sin(tick*.32));reach=.04*tension;
    }else if(phase==="reel"){
      const hookBend=hooked?(.28+.09*Math.sin(reel*18)*(1-reel)):0;
      pitch=lerp(hooked?.25:.37,.76,smooth((reel-.62)/.38))+lift*(hooked?1.05:.48);
      raise=.13*lift;reach=-.10*lift;
      bend=-(hooked?hookBend+.09*lift:.07*lift)*(1-smooth((reel-.65)/.35));
    }
    const forward=new V(.22*Math.cos(pitch),Math.sin(pitch),-.976*Math.cos(pitch)).normalize(),rightGrip=new V(-.20,.66+raise,-.17-reach),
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
    const appliedBend=bendRod(mesh,bend),localTip=V.FromArray(rodTip);localTip.y+=appliedBend;
    const tip=V.TransformCoordinates(localTip,mesh.getWorldMatrix()),
      inv=world.clone().invert(),contact=V.TransformCoordinates(V.TransformCoordinates(new V(-.43*rodLength,.025,.03),mesh.getWorldMatrix()),inv),
      shoulder=ik.position("shoulderL"),wrist=contact.add(shoulder.subtract(contact).normalize().scale(.075));
    const brace=phase==="cast"?smooth(wind/.26):phase==="reel"?1-smooth((reel-.76)/.24):1;
    ik.blendHand("L",wrist,brace,new V(.65,-.55,.15));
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
      if(actionId!==null){const prior=reelOrigin?.clone();clear();carryFloat=prior;}ensure();
      const tip=V.TransformCoordinates(V.FromArray(rodTip),rod.computeWorldMatrix(true)),target=tip.add(new V(0,-.19,0));
      if(!carryFloat||V.Distance(carryFloat,target)>.6)carryFloat=target;else V.LerpToRef(carryFloat,target,1-Math.exp(-dt/.085),carryFloat);
      const delta=carryFloat.subtract(tip);if(delta.length()>.23)carryFloat.copyFrom(tip.add(delta.normalize().scale(.23)));
      floatTilt=lerp(floatTilt,clamp((carryFloat.y-bobber.position.y)*2.6,-.35,.35),1-Math.exp(-dt/.08));
      bobber.position.copyFrom(carryFloat);bobber.rotation.z=Math.PI/2+floatTilt;showLine(tip,carryFloat,.012);return;
    }
    const key=a.rodId+":"+a.startTick;
    if(actionId!==key){const prior=carryFloat?.clone();clear();carryFloat=prior;actionId=key;ensure();}
    if(previousRod!==rod){previousRod=rod;rod.metadata={...rod.metadata,fishingItem:item};}
    const tip=poseRod(rod,item,a,tick),phase=fishingPhase(a,tick),float=v(bobberAt(a,tick));
    if(phase==="cast"){
      if(tick<a.releaseTick){
        const target=tip.add(new V(0,-.19,0));
        if(!carryFloat||V.Distance(carryFloat,target)>.8)carryFloat=target;
        else V.LerpToRef(carryFloat,target,1-Math.exp(-dt/.07),carryFloat);
        const d=carryFloat.subtract(tip);if(d.length()>.24)carryFloat.copyFrom(tip.add(d.normalize().scale(.24)));
        float.copyFrom(carryFloat);if(castOrigin)castOrigin.copyFrom(carryFloat);else castOrigin=carryFloat.clone();
      }else{
        // Launch from the last real float position. A late-joining viewer
        // samples the same trajectory using the current rod tip as fallback.
        castOrigin??=tip.add(new V(0,-.19,0));
        const t=clamp((tick-a.releaseTick)/(a.castEnd-a.releaseTick),0,1),dest=v(bobberAt(a,a.castEnd));
        V.LerpToRef(castOrigin,dest,t,float);float.y+=lerp(.32,1.18,a.power??.5)*4*t*(1-t);
      }
    }else if(phase==="reel"){
      const t=clamp((tick-a.reelStart)/(a.finishTick-a.reelStart),0,1),u=smooth(t);
      const dest=tip.add(new V(0,-.19,0));
      V.LerpToRef(v(a.reelFrom),dest,u,float);float.y+=.32*Math.sin(Math.PI*u);
      if(reelOrigin)reelOrigin.copyFrom(float);else reelOrigin=float.clone();
      if(a.catch){
        if(fishId!==a.catch.id){fish?.dispose();fishId=a.catch.id;fish=assets[a.catch.kind].mesh.clone("hooked "+a.catch.kind,null,true);fish.setEnabled(true);fish.isPickable=false;fish.scaling.set(...a.catch.scale);}
        const dest=new V(a.catch.landing.x,a.catch.landing.surfaceY+.07,a.catch.landing.z);
        V.LerpToRef(v(a.reelFrom),dest,u,fish.position);fish.position.y+=.66*Math.sin(Math.PI*u);
        fish.rotation.set(lerp(.3,Math.PI/2,smooth(u))+.18*Math.sin(tick*.48)*(1-u),a.catch.yaw+.35*Math.sin(tick*.39)*(1-u),.16*Math.sin(tick*.52)*(1-u));
      }
    }
    const traveling=phase==="cast"||phase==="reel";
    const targetTilt=biteStrength(a,tick)>.001?lerp(.075*Math.sin(tick*.08),.38*Math.sin(tick*.24),biteStrength(a,tick)):traveling?clamp((float.y-bobber.position.y)*3,-.5,.5):.075*Math.sin(tick*.08);
    floatTilt=lerp(floatTilt,targetTilt,1-Math.exp(-dt/.065));
    bobber.position.copyFrom(float);bobber.rotation.z=Math.PI/2+floatTilt;
    const sag=phase==="bite"||phase==="reel"?.028:phase==="cast"?.04:.12+.035*(a.power??.5);
    showLine(tip,float,sag);
    if(tick>=a.castEnd&&lastEvent===""){ripple(v(a.cast),.55);lastEvent="splash";}
    if(phase==="bite"&&lastEvent!=="bite"){ripple(float,.9);lastEvent="bite";}
  }
  return {update,clear,dispose(){clear();bobber?.dispose();line?.dispose();}};
}
