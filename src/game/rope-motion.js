// Cable traversal and its contact samples. The ordinary ground approach
// delegates to the same motor explicitly, with aerial assistance disabled.
import {pointOnRope,ropeGrip,ropeContactAt,suspendedRope,swingRopePoint} from "./rope.js";
import {v,sub,scale,length,distance,dot,mix,settleFeet} from "./motor-state.js";
import {beginAir} from "./vertical-motion.js";
import {sweepContact,bodyRadius} from "./collision.js";
import {surfaceAt,groundSurface,terrainNormal,steepTerrain} from "../environment/terrain.js";
import {clamp,lerp,smooth,angleDelta} from "../math.js";

// One cable traversal owner. Upward climbing and downward rappelling
// share the same contact path but differ in pace and body/hand posture.
export function beginRopeTraversal(m,id,plan,end,obstacles,airCatch=false){
  const grip=airCatch?{progress:end,stand:ropeContactAt(plan,end).position}:typeof end==="number"?ropeGrip(plan,m.position,obstacles,end):null;
  const from=grip?.stand??(end==="b"?plan.b:plan.a);
  if(!airCatch&&(typeof end==="number"&&!grip||distance(m.position,from)>.96||Math.abs(m.position.y-from.y)>.58||sweepContact(obstacles,m.position,from,bodyRadius-.06)))return false;
  const progress=grip?.progress??(end==="b"?plan.length:0),uphill=plan.a.y>=plan.b.y?-1:1,
    entry=progress>plan.length*.5?-1:1;
  const contact=ropeContactAt(plan,progress),phase=suspendedRope(plan)?"span":contact.wall<.25?"ground":"wall",
    right=v(Math.cos(m.yaw),-Math.sin(m.yaw)),side=dot(right,sub(contact.grip,m.position))>=0?"L":"R";
  m.traversal={kind:"rope",id:++m.traversalSerial,ropeId:id,elapsed:0,progress,plan,mount:{...m.position},mountYaw:m.yaw,mountFeet:{L:{...m.feet.L,point:{...m.feet.L.point}},R:{...m.feet.R,point:{...m.feet.R.point}}},entry,travel:0,velocity:0,rappel:plan.type==="climb"&&entry!==uphill?1:0,uphill,phase,gripSide:side,wasWall:phase==="wall"};
  if(suspendedRope(plan)&&plan.type!=="balance"){
    const t=ropeTangent(m.traversal),perp=v(-t.z,t.x);
    m.traversal.spanSide=dot(perp,sub(m.position,contact.grip))>=0?1:-1;
  }
  if(plan.type==="hanging"){
    const t=ropeTangent(m.traversal);
    m.traversal.swing={x:-t.z,z:t.x,angle:0,speed:0};
  }
  m.step=null;m.supportId=phase==="ground"?"ground":null;m.walking=false;m.velocityY=0;m.lastSpeed=0;m.lastVelocity=v();m.lastFlight=0;m.idleTime=0;
  if(airCatch){m.traversal.airCatch=true;m.traversal.direction=-uphill;m.traversal.velocity=plan.type==="zipline"?-uphill*.85:0;m.traversal.sliding=plan.type==="zipline";}
  if(phase==="ground")settleFeet(m,obstacles);
  return true;
}
export function ropeTangent(a){
  const {plan,progress}=a,before=pointOnRope(plan.points,Math.max(0,progress-.24)),after=pointOnRope(plan.points,Math.min(plan.length,progress+.24));
  let dx=after.x-before.x,dz=after.z-before.z;
  if(Math.hypot(dx,dz)<.045){dx=plan.b.x-plan.a.x;dz=plan.b.z-plan.a.z;}
  if(Math.hypot(dx,dz)<.001){dx=1;dz=0;}
  const length=Math.hypot(dx,dz);return {x:dx/length,z:dz/length,y:after.y-before.y};
}
export function ropeVerticalDrive(a,up,strength){
  const t=ropeTangent(a),sign=(a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1))*Math.sign(up);
  return {x:t.x*strength*sign,z:t.z*strength*sign};
}
export function sampleRopeMotion(a){
  const {plan,progress}=a,contact=ropeContactAt(plan,progress),p=contact.position,t=ropeTangent(a),uphill=a.uphill??(plan.a.y>=plan.b.y?-1:1);
  let heading=scale(t,(a.direction??a.entry)<0?-1:1);
  if(suspendedRope(plan)){
    const mount=smooth(a.elapsed/(a.airCatch?.42:.32)),balance=plan.type==="balance",hang=plan.type==="hanging",
      // Weight increases and drops continuously across bank contacts.
      weight=contact.air??0,grip=swingRopePoint(plan,contact.grip,contact.along,a.swing),
      d={x:grip.x-contact.grip.x,y:grip.y-contact.grip.y,z:grip.z-contact.grip.z},
      sag=balance?balanceRopeSag(a,weight):0,side=a.spanSide??1,
      outward=v(-t.z*side,t.x*side);
    const zip=plan.type==="zipline",
      rx=p.x+d.x+(balance?0:outward.x*(zip?.27:.34)*weight),
      rz=p.z+d.z+(balance?0:outward.z*(zip?.27:.34)*weight),
      floor=zip?surfaceAt(rx,rz).y:p.y,
      normal=zip?terrainNormal(rx,rz):[0,1,0],
      // Feet meet the actual cliff before the torso. Steep, nearby ground
      // is support, not a second airborne traversal or a snap to the bank.
      wall=zip?smooth((.86-normal[1])/.42)*(1-smooth((p.y-floor-.16)/.58)):0;
    if(!balance){
      const face=scale(outward,-1),blend=mix(heading,face,weight*(zip?.56:1));
      heading=length(blend)>.05?scale(blend,1/length(blend)):face;
      if(wall>.001){const h=Math.hypot(normal[0],normal[2])||1,toward=v(-normal[0]/h,-normal[2]/h),f=mix(heading,toward,wall*.88);if(length(f)>.05)heading=scale(f,1/length(f));}
    }
    const ry=zip?Math.max(floor,p.y+d.y+sag):p.y+d.y+sag,
      yaw=Math.atan2(-heading.x,-heading.z);
    return {position:{x:lerp(a.mount.x,rx,mount),y:lerp(a.mount.y,ry,mount),z:lerp(a.mount.z,rz,mount)},
      yaw:a.mountYaw+angleDelta(a.mountYaw,yaw)*mount,heading,mount,wall,air:weight,normal,
      grip:{...grip,y:grip.y+sag},rappel:0,suspended:true,hang};
  }
  if(plan.type==="climb"){
    const [nx,ny,nz]=contact.normal,wall=a.phase==="wall"?Math.max(.68,contact.wall):contact.wall;
    if(wall>.02){
      const h=length(v(-nx,-nz));if(h>.01){
        // Both climb and rappel face the wall. During the flat approach
        // face the direction of travel, with a gradual turn on contact.
        const toward=v(-nx/h,-nz/h),c=mix(scale(t,uphill),toward,.84),blend=a.phase==="wall"?c:mix(heading,c,wall);
        heading=scale(blend,1/Math.max(.001,length(blend)));
      }
    }else if(a.phase==="wall")heading=scale(t,uphill);
  }
  const yaw=Math.atan2(-heading.x,-heading.z),mount=smooth(a.elapsed/.32);
  const normal=contact.normal,nh=Math.hypot(normal[0],normal[2])||1,
    lean=.12*contact.wall,leanX=normal[0]/nh*lean,leanZ=normal[2]/nh*lean;
  const rx=p.x+leanX,rz=p.z+leanZ;
  // A two-ended span may hang well above the underlying cliff. The
  // character should walk the wall, not suspend its root from the chord.
  // Place the sole origin relative to the actual reachable uphill face.
  const braceY=plan.type==="climb"&&contact.wall>.015
    ?Math.max(surfaceAt(rx,rz).y,surfaceAt(rx+heading.x*.40,rz+heading.z*.40).y-.18):p.y,
    y=lerp(p.y,braceY,smooth(contact.wall/.72));
  const position={x:lerp(a.mount.x,rx,mount),y:lerp(a.mount.y,y,mount),z:lerp(a.mount.z,rz,mount)};
  if(a.wallMount){const blend=smooth((a.wallElapsed??0)/.42);position.x=lerp(a.wallMount.x,position.x,blend);position.y=lerp(a.wallMount.y,position.y,blend);position.z=lerp(a.wallMount.z,position.z,blend);}
  return {position,yaw:a.mountYaw+angleDelta(a.mountYaw,yaw)*mount,heading,mount,rappel:a.rappel??0,wall:contact.wall,normal:contact.normal,grip:contact.grip};
}
const balanceRopeSag=(a,weight)=>-(.085+.018*Math.sin(a.travel*20)*clamp(Math.abs(a.velocity??0),0,1))*weight;
// Each foot walks along the actual cable instead of stepping in midair.
export function ropeBalanceFoot(a,m,side){
  const cycle=a.progress/.32+(side==="L"?0:.5),f=cycle-Math.floor(cycle),
    swing=f>.60,u=swing?(f-.60)/.40:0,offset=(.30-f+(swing?smooth(u):0))*.32,
    c=ropeContactAt(a.plan,clamp(a.progress+offset,0,a.plan.length)),weight=c.air??0,
    lift=swing?Math.sin(Math.PI*u)*.08*clamp(Math.abs(a.velocity??0)/.6,0,1):0,
    sign=side==="L"?1:-1,t=ropeTangent(a),w=lerp(.09,.018,weight);
  return {point:{x:c.position.x-t.z*w*sign,y:c.position.y+balanceRopeSag(a,weight),z:c.position.z+t.x*w*sign},
    yaw:m.yaw,lift,pitch:0,normal:[0,1,0],supportId:"ground",swing};
}
// A shared distance cycle for the carried span: one fixed grip remains
// while the other reaches the next point on the same cable. Sliding
// holds both hands; no free-hand animation changes the rope progression.
export function ropeSpanHand(a,side,sliding=a.sliding){
  const direction=a.direction??a.entry??1,sign=side==="L"?1:-1,
    stride=.46,cycle=a.progress/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=!sliding&&f>.60,
    u=swing?(f-.60)/.40:0,
    offset=sliding?sign*.13:(.30-f+(swing?smooth(u):0))*stride;
  const c=ropeContactAt(a.plan,clamp(a.progress+offset,0,a.plan.length));
  return {point:c.grip,swing,lift:swing?Math.sin(Math.PI*u)*.07:0,direction};
}
// The shore approach is an alternating stride on real terrain. On a
// steep bank the same feet reach forward onto the face and push away.
export function ropeSpanFoot(a,m,side,ground=surfaceAt){
  const stride=.37,sign=side==="L"?1:-1,cycle=a.progress/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=f>.60,u=swing?(f-.60)/.40:0,
    progress=clamp(a.progress+(.30-f+(swing?smooth(u):0))*stride,0,a.plan.length),
    ref=sampleRopeMotion({...a,progress}),depth=.22*ref.wall,
    x=ref.position.x-ref.heading.z*.115*sign+ref.heading.x*depth,
    z=ref.position.z+ref.heading.x*.115*sign+ref.heading.z*depth,
    y=ground(x,z).y,normal=terrainNormal(x,z),
    lift=swing?Math.sin(Math.PI*u)*.09*clamp(Math.abs(a.velocity??0)/.7,0,1):0;
  return {point:{x:x+normal[0]*lift,y:y+normal[1]*lift,z:z+normal[2]*lift},yaw:m.yaw,normal,lift:0,pitch:0,ankleOnNormal:ref.wall>.35,supportId:"ground"};
}
// A distance-driven two-foot cycle on the real cliff, rather than a
// fresh best-contact search around the moving actor. Each stance interval
// has one fixed progress anchor; only the swinging foot advances to the
// next anchor. Reversing the rope direction reverses the same cycle.
export function ropeWallFoot(a,m,side,pace=1,ground=surfaceAt){
  const uphill=a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1),stride=.42,
    sign=side==="L"?1:-1,cycle=a.progress*uphill/stride+(side==="L"?0:.5),
    f=cycle-Math.floor(cycle),swing=f>.60,u=swing?(f-.60)/.40:0,
    offset=(.30-f+(swing?smooth(u):0))*stride*uphill,
    progress=clamp(a.progress+offset,0,a.plan.length),
    reference=sampleRopeMotion({...a,progress}),
    lateral=.135*sign,depth=.39;
  const x=reference.position.x+reference.heading.x*depth-reference.heading.z*lateral,
    z=reference.position.z+reference.heading.z*depth+reference.heading.x*lateral,
    y=ground(x,z).y,normal=terrainNormal(x,z);
  // The contact stays on terrain until toe-off. Push the swinging boot
  // away from the face for a readable knee bend before it plants again.
  const lift=swing?Math.sin(Math.PI*u)*.115*clamp(pace,0,1):0;
  return {point:{x:x+normal[0]*lift,y:y+normal[1]*lift,z:z+normal[2]*lift},
    yaw:m.yaw,normal,lift:0,pitch:0,ankleOnNormal:true,supportId:"ground",
    swing,progress};
}
// Project a normal planted stride onto the adjacent portion of the cable.
// The actor is not slid along a rail: ordinary locomotion owns feet, yaw,
// acceleration and world collision on both flat approaches.
function projectRopeWalk(plan,position,progress){
  let along=0,best=progress,score=Infinity;
  for(let i=1;i<plan.points.length;i++){
    const p=plan.points[i-1],q=plan.points[i],segment=Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z);
    if(along+segment>=progress-1.1&&along<=progress+1.1){
      const dx=q.x-p.x,dz=q.z-p.z,t=clamp(((position.x-p.x)*dx+(position.z-p.z)*dz)/Math.max(.00001,dx*dx+dz*dz),0,1),
        gap=Math.hypot(position.x-p.x-dx*t,position.z-p.z-dz*t),candidate=along+segment*t;
      if(gap<score){score=gap;best=candidate;}
    }
    along+=segment;
  }
  return best;
}
function chooseGroundRopeHand(m,a,sign){
  const t=ropeTangent(a),c=ropeContactAt(a.plan,a.progress),dir=scale(t,sign),right=v(-dir.z,dir.x),
    lateral=dot(right,sub(c.grip,m.position));
  if(Math.abs(lateral)>.045)a.gripSide=lateral>=0?"L":"R";
  a.groundGripSign=sign;
}
function ropeGroundStep(m,a,dt,drive,faceOnly,settings,obstacles,groundAdvance){
  // Reuse the ground motor verbatim, disabling automatic jump/mantle here
  // because the rope transition owns the edge. Preserve the step plan
  // for the ordinary walking presenter and multiplayer snapshots.
  m.traversal=null;m.pace=Math.min(m.pace,.56);
  groundAdvance(m,dt,drive,faceOnly,null,settings,null,obstacles,m.lastJumpId??0,false,false,false);
  if(m.traversal){m.traversal=null;m.supportId="ground";m.step=null;m.velocityY=0;settleFeet(m,obstacles);}
  m.traversal=a;
}
// A rope span has one signed distance motor. Gravity applies only on
// a freely suspended sloped span; a reverse input changes to climbing.
export function releaseRope(m,a,direction,strength,settings){
  const t=ropeTangent(a),speed=a.velocity??0,sw=a.swing,c=ropeContactAt(a.plan,a.progress);
  const next=ropeContactAt(a.plan,clamp(a.progress+Math.sign(speed)*.12,0,a.plan.length)).position;
  let vx=t.x*speed,vz=t.z*speed,vy=(next.y-c.position.y)*Math.abs(speed)/.12;
  if(sw&&a.plan.pivot){
    const p=swingRopePoint(a.plan,c.grip,c.along,sw),
      q=swingRopePoint(a.plan,c.grip,c.along,{...sw,angle:sw.angle+sw.speed*.01});
    vx+=(q.x-p.x)*100;vz+=(q.z-p.z)*100;vy+=(q.y-p.y)*100;
  }
  // Use measured root velocity when available (it already contains
  // both cable travel and pendulum velocity). No double-counting.
  if(a.releaseVelocity&&a.elapsed>.34){({x:vx,y:vy,z:vz}=a.releaseVelocity);}
  const speedLimit=Math.max(1,Math.hypot(vx,vz)/5.5);vx/=speedLimit;vz/=speedLimit;
  if(a.phase==="wall"){
    // A release on a cliff must leave the surface rather than run into it.
    const [nx,,nz]=c.normal,h=Math.hypot(nx,nz);
    if(h>.1){vx=nx/h*Math.max(.65,Math.abs(vx));vz=nz/h*Math.max(.65,Math.abs(vz));}
  }
  m.lastVelocity=v(vx,vz);m.supportId="rope";m.jumpBuffer=0;
  beginAir(m,direction,strength,settings,false);
  m.traversal.releasedRopeId=a.ropeId;
  m.velocityY=clamp(vy+.85,-3.2,3.0);
  return true;
}
function advanceSuspended(m,a,dt,direction,strength,settings,view,obstacles){
  const plan=a.plan,t=ropeTangent(a),input=dot(t,direction),contact=ropeContactAt(plan,a.progress),
    uphill=a.uphill,hang=plan.type==="hanging",balance=plan.type==="balance",
    moving=Math.abs(input)>.10&&a.elapsed>.18,sign=Math.sign(input),down=moving&&sign!==uphill,oldProgress=a.progress;
  if(moving)a.direction=sign;
  // Slow the slide before either bank: the same signed motor moves
  // through the foot-braced climb instead of rocketing up the wall.
  const ahead=ropeContactAt(plan,clamp(a.progress+(a.direction??a.entry)*.65,0,plan.length)),
    open=Math.min(contact.air??0,ahead.air??0),
    slideSpeed=lerp(.72,3.8,smooth((open-.15)/.75)),
    speed=balance?1.12:hang?.75:down||a.sliding?slideSpeed:.90;
  if(!hang&&!balance&&(down||a.sliding&&!(moving&&!down))&&(contact.air>.22||a.sliding)){
    a.sliding=true;
    const before=ropeContactAt(plan,Math.max(0,a.progress-.25)).grip,
      after=ropeContactAt(plan,Math.min(plan.length,a.progress+.25)).grip,
      grade=(after.y-before.y)/Math.max(.01,Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)),
      accel=Math.max(.2,grade*uphill*4.5);
    a.velocity= -uphill*lerp(Math.abs(a.velocity??0),clamp(Math.abs(a.velocity??0)+accel*dt,.45,speed),1-Math.exp(-dt/(speed<Math.abs(a.velocity??0)?.075:.018)));
    a.direction=-uphill;
  }else{
    a.sliding=false;
    a.velocity=lerp(a.velocity??0,moving?input*speed:0,1-Math.exp(-dt/(moving?.16:.11)));
  }
  if(Math.abs(a.velocity)<.014)a.velocity=0;
  if(a.elapsed>(a.airCatch?.32:.24))a.progress=clamp(a.progress+a.velocity*dt,0,plan.length);
  if(hang&&a.swing&&plan.pivot){
    const c=ropeContactAt(plan,a.progress),sw=a.swing,rad=Math.max(.45,Math.hypot(c.grip.x-plan.pivot.x,c.grip.y-plan.pivot.y,c.grip.z-plan.pivot.z)),
      drive=direction.x*(sw.driveX??sw.x)+direction.z*(sw.driveZ??sw.z),
      nextSpeed=clamp(sw.speed+(-9.81/rad*Math.sin(sw.angle)+drive*2.8-sw.speed*.27)*dt,-2.9,2.9),
      angle=clamp(sw.angle+nextSpeed*dt,sw.driveX!==undefined?0:-1.14,1.14);
    if(c.along>plan.pivotS+.25&&c.air>.35){
      const old={...sw};sw.angle=angle;sw.speed=nextSpeed;
      const p=sampleRopeMotion(a).position;
      const hit=sweepContact(obstacles,m.position,p,bodyRadius-.04,h=>h.maxY>Math.min(m.position.y,p.y)+.08&&h.minY<Math.max(m.position.y,p.y)+1.20);
      if(hit||p.y<groundSurface(obstacles,p.x,p.z).y-.02){sw.angle=old.angle;sw.speed=-old.speed*.28;}
      if(Math.abs(angle)>=1.14||sw.driveX!==undefined&&angle<=0&&sw.speed<0)sw.speed*=-.3;
    }else{sw.angle*=Math.exp(-dt*8);sw.speed*=Math.exp(-dt*8);}
  }
  a.travel+=Math.abs(a.progress-oldProgress);
  const sample=sampleRopeMotion(a),prior=m.position;
  if(!balance&&contact.air>.30&&sweepContact(obstacles,prior,sample.position,bodyRadius-.045,h=>h.maxY>Math.min(prior.y,sample.position.y)+.10&&h.minY<Math.max(prior.y,sample.position.y)+1.45)){
    a.progress=oldProgress;a.velocity=0;a.sliding=false;view?.traverse?.(dt,m,a,obstacles);return true;
  }
  m.position=sample.position;m.yaw+=angleDelta(m.yaw,sample.yaw)*(1-Math.exp(-dt/.12));
  a.releaseVelocity={x:(m.position.x-prior.x)/Math.max(.001,dt),y:(m.position.y-prior.y)/Math.max(.001,dt),z:(m.position.z-prior.z)/Math.max(.001,dt)};
  m.lastVelocity=v(a.releaseVelocity.x,a.releaseVelocity.z);
  view?.traverse?.(dt,m,a,obstacles);
  const reached=a.elapsed>.32&&(a.progress<=.00001&&input<-.10||a.progress>=plan.length-.00001&&(input>.10||a.sliding&&uphill<0)||a.progress<=.00001&&a.sliding&&uphill>0);
  if(reached){
    // Retain the final hand contact through a brief planted exit instead
    // of switching to a relaxed rig on the exact endpoint frame.
    if(!balance&&!hang){a.exitElapsed=(a.exitElapsed??0)+dt;if(a.exitElapsed<.24){a.velocity=0;return true;}}
    if(plan.dangling&&a.progress>=plan.length-.001&&m.position.y>groundSurface(obstacles,m.position.x,m.position.z).y+.20){releaseRope(m,a,direction,strength,settings);return true;}
    m.traversal=null;m.supportId="ground";m.position.y=groundSurface(obstacles,m.position.x,m.position.z).y;m.velocityY=0;
    settleFeet(m,obstacles);m.lastSpeed=Math.min(1.5,Math.abs(a.velocity));m.lastVelocity=scale(t,a.velocity<0?-m.lastSpeed:m.lastSpeed);
    m.walking=m.lastSpeed>.20;m.pace=Math.min(m.pace,.56);m.idleTime=0;
  }else a.exitElapsed=0;
  return true;
}
function trySwingFromCliff(m,a,direction,contact){
  if(!a.plan.freeEnd||a.plan.type!=="climb"||a.phase!=="wall"||contact.wall<.62)return false;
  const t=ropeTangent(a),cross=direction.x*(-t.z)+direction.z*t.x;
  if(Math.abs(cross)<.73||Math.abs(dot(t,direction))>.30)return false;
  const {plan}=a;
  // Find the last supported cable point at the lip ABOVE the climber.
  // The free tail is allowed to lift off the surface; a tied lower end
  // may never enter this mode. Select an actual point on the rope.
  let pivot=null,pivotS=0,along=0;
  for(let i=0;i<plan.rope.length;i++){
    const p=plan.rope[i];if(i)along+=Math.hypot(p.x-plan.rope[i-1].x,p.y-plan.rope[i-1].y,p.z-plan.rope[i-1].z);
    if(along>=contact.along-.35)break;
    if(p.y-contact.grip.y>1.0&&terrainNormal(p.x,p.z)[1]>.76&&p.y-surfaceAt(p.x,p.z).y<.30){pivot=p;pivotS=along;}
  }
  if(!pivot)return false;
  const n=contact.normal,h=Math.hypot(n[0],n[2]);if(h<.1)return false;
  const air=plan.grips.map((g,i)=>smooth((pivot.y-g.y-.25)/.85)*smooth((i/(plan.grips.length-1)*plan.ropeLength-pivotS)/.65));
  // Convert the free tail only. Ground/wall approach remains the
  // existing route, so climbing back to the lip remains possible.
  const points=plan.points.map((p,i)=>({...p,y:lerp(p.y,Math.max(surfaceAt(p.x,p.z).y,plan.grips[i].y-1.02),air[i])}));
  let total=0;for(let i=1;i<points.length;i++)total+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y,points[i].z-points[i-1].z);
  // Map arc fraction to the same cable segment on the suspended root path.
  const wanted=contact.along/plan.ropeLength*(points.length-1);let progress=0;
  for(let i=1;i<points.length&&i<=Math.ceil(wanted);i++)progress+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y,points[i].z-points[i-1].z)*clamp(wanted-i+1,0,1);
  a.plan={...plan,type:"hanging",points,air,pivot,pivotS,length:total,dangling:true};
  a.progress=progress;a.phase="span";a.mount={...m.position};a.mountYaw=m.yaw;a.elapsed=0;a.velocity=0;
  a.spanSide=dot(v(-t.z,t.x),sub(m.position,contact.grip))>=0?1:-1;
  // Swing outward from the face. Left/right pump this plane, up/down
  // changes the length using the same signed cable distance.
  a.swing={x:n[0]/h,z:n[2]/h,angle:0,speed:.42,driveX:-t.z*Math.sign(cross),driveZ:t.x*Math.sign(cross)};
  return true;
}
export function advanceRope(m,a,dt,direction,strength,settings,view,obstacles,groundAdvance){
  a.elapsed+=dt;
  if(suspendedRope(a.plan))return advanceSuspended(m,a,dt,direction,strength,settings,view,obstacles);
  const tangent=ropeTangent(a),input=dot(tangent,direction),climbing=a.plan.type==="climb",
    uphill=a.uphill??(a.plan.a.y>=a.plan.b.y?-1:1),moving=Math.abs(input)>.10&&a.elapsed>.18,
    downward=moving&&Math.sign(input)!==uphill,sign=moving?Math.sign(input):(a.direction??a.entry),
    contact=ropeContactAt(a.plan,a.progress);
  if(trySwingFromCliff(m,a,direction,contact)){view?.traverse?.(dt,m,a,obstacles);return true;}
  if(moving)a.direction=sign;
  if(climbing&&moving)a.rappel=lerp(a.rappel??0,downward?1:0,1-Math.exp(-dt/.19));
  a.phase??=a.plan.type!=="balance"&&contact.wall<.20?"ground":"wall";
  if(a.phase==="ground"){
    if(moving&&a.groundGripSign!==sign)chooseGroundRopeHand(m,a,sign);
    const ahead=ropeContactAt(a.plan,clamp(a.progress+sign*.51,0,a.plan.length));
    // Stop on the safe bank and turn towards the cliff BEFORE stepping
    // over the edge. Both hands engage during this planted pivot.
    if(climbing&&moving&&(ahead.wall>.24||contact.wall>.14)){
      a.phase="edge";a.edgeElapsed=0;a.edgeDirection=sign;a.edgeWeight=0;
    }else{
      const goal=ropeContactAt(a.plan,clamp(a.progress+sign*.40,0,a.plan.length)).position,
        toward=sub(goal,m.position),len=length(toward),
        steer=len>.035?scale(toward,Math.min(.58,Math.abs(input))/len):scale(tangent,sign*Math.min(.58,Math.abs(input)));
      const old=m.position,prior=a.progress;
      ropeGroundStep(m,a,dt,moving?steer:v(),false,settings,obstacles,groundAdvance);
      a.progress=projectRopeWalk(a.plan,m.position,a.progress);
      a.travel+=distance(old,m.position);a.velocity=(a.progress-prior)/Math.max(dt,.001);
      if(moving&&(a.progress<=.12&&sign<0||a.progress>=a.plan.length-.12&&sign>0)){
        const endpoint=sign<0?a.plan.a:a.plan.b;
        if(distance(m.position,endpoint)<.34){m.traversal=null;m.supportId="ground";return true;}
      }
      view?.traverse?.(dt,m,a,obstacles);return true;
    }
  }
  if(a.phase==="edge"){
    a.edgeElapsed+=dt;
    if(moving&&sign!==a.edgeDirection){
      a.phase="ground";a.edgeWeight=0;view?.traverse?.(dt,m,a,obstacles);return true;
    }
    const target=ropeContactAt(a.plan,clamp(a.progress+a.edgeDirection*.65,0,a.plan.length)),
      n=target.normal,h=Math.hypot(n[0],n[2]),facing=h>.12?v(-n[0]/h,-n[2]/h):scale(tangent,uphill),
      yaw=Math.atan2(-facing.x,-facing.z);
    a.edgeWeight=smooth(a.edgeElapsed/.46);a.velocity=0;
    ropeGroundStep(m,a,dt,scale(facing,.36),true,settings,obstacles,groundAdvance);
    a.progress=projectRopeWalk(a.plan,m.position,a.progress);
    if(a.edgeElapsed>.42&&Math.abs(angleDelta(m.yaw,yaw))<.16&&!m.step&&moving){
      a.phase="wall";a.wallMount={...m.position};a.wallElapsed=0;a.wasWall=false;
      m.step=null;m.supportId=null;m.walking=false;a.edgeWeight=1;
    }
    view?.traverse?.(dt,m,a,obstacles);return true;
  }
  a.wallElapsed=(a.wallElapsed??0)+dt;
  const wall=climbing?contact.wall:0;
  if(wall>.42)a.wasWall=true;
  // Walk naturally out of the climb: feet take over while the lower hand
  // remains on the strand. Do not make the player mime climbing on grass.
  if(a.plan.type!=="balance"&&a.wasWall&&wall<.10&&moving&&ropeContactAt(a.plan,clamp(a.progress+sign*.25,0,a.plan.length)).wall<.12&&
      Math.abs(m.position.y-groundSurface(obstacles,m.position.x,m.position.z).y)<.25&&!steepTerrain(m.position.x,m.position.z)&&!steepTerrain(m.position.x+tangent.x*sign*.12,m.position.z+tangent.z*sign*.12)){
    a.phase="ground";a.edgeWeight=0;delete a.wallMount;chooseGroundRopeHand(m,a,sign);m.supportId="ground";m.position.y=groundSurface(obstacles,m.position.x,m.position.z).y;
    m.step=null;m.walking=false;m.lastSpeed=0;m.lastVelocity=v();settleFeet(m,obstacles);
    view?.traverse?.(dt,m,a,obstacles);return true;
  }
  const speed=climbing?lerp(1.18,downward?1.25:.82,wall):a.plan.type==="balance"?1.35:1.65,
    desired=moving?input*speed:0,tau=moving?.12:.065;
  a.velocity=lerp(a.velocity??0,desired,1-Math.exp(-dt/tau));
  if(Math.abs(a.velocity)<.014)a.velocity=0;
  if(a.elapsed>.24){
    const next=clamp(a.progress+a.velocity*dt,0,a.plan.length);
    a.travel+=Math.abs(next-a.progress);a.progress=next;
  }
  const sample=sampleRopeMotion(a);m.position=sample.position;m.yaw+=angleDelta(m.yaw,sample.yaw)*(1-Math.exp(-dt/.065));
  view?.traverse?.(dt,m,a,obstacles);
  if(a.elapsed>.32&&(a.progress<=.00001&&input<-.10||a.progress>=a.plan.length-.00001&&input>.10)){
    if(a.progress>=a.plan.length-.00001&&a.plan.dangling&&m.position.y>groundSurface(obstacles,m.position.x,m.position.z).y+.20){
      m.lastVelocity=scale(tangent,.55);beginAir(m,direction,strength,settings,false);return true;
    }
    m.traversal=null;m.supportId="ground";m.position.y=groundSurface(obstacles,m.position.x,m.position.z).y;m.velocityY=0;settleFeet(m,obstacles);
    m.lastSpeed=m.lastFlight=m.lastTurn=0;m.lastVelocity=v();m.walking=false;m.pace=0;m.idleTime=0;
  }
  return true;
}
