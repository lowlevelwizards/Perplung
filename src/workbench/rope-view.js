import {changedItemIdsSince} from "../game/item-index.js";
import {bulkyRightInHands,canUseHands,leftSlot} from "../game/items.js";
import {hullById} from "../game/spatial.js";
import {ropeRadius,ropeLength,ropeCurve,ropeEndFor,pointOnRope,nearbyRopeAnchors,ropeItems,occupiedAnchor,ropeTravelPlan,ropeFlightPoint,ropeGrip,relaxRope,deployedRopeCurve,liftRopePath,ropeContactAt,swingRopePoint} from "../game/rope.js";
import {ropeBalanceFoot,ropeSpanHand,sampleRopeMotion} from "../game/motor.js";
import { clamp,lerp,smooth } from "../math.js";

// Only installed ropes get render resources. Static spans are rebuilt on
// item revision; moving free ends update in small spatial increments.
export function createRopeView(viewport,character,client,assets){
  const B=BABYLON,{scene}=viewport,material=assets.rope.mesh.material,rows=new Map();
  const amber=new B.StandardMaterial("rope anchor cue",scene);amber.disableLighting=true;amber.emissiveColor=B.Color3.FromHexString("#FFD264");
  const white=new B.StandardMaterial("rope climb cue",scene);white.disableLighting=true;white.emissiveColor=B.Color3.White();
  const cue=B.MeshBuilder.CreateTorus("rope anchor / climb cue",{diameter:.30,thickness:.024,tessellation:20},scene);
  cue.isPickable=false;cue.material=amber;cue.setEnabled(false);
  const ghostMat=new B.StandardMaterial("anchor silhouette",scene);ghostMat.disableLighting=true;ghostMat.emissiveColor=B.Color3.FromHexString("#FFD264");ghostMat.alpha=.37;ghostMat.backFaceCulling=false;
  let ghost=null,ghostId=null,shown=null;
  let enabled=false,list=[],revision=-1,near=[],held=null,cacheKey="",clock=0,optionsCache=[];
  const v=p=>new B.Vector3(p.x,p.y,p.z),dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  function tube(name,points,radius,mat=material){
    const mesh=B.MeshBuilder.CreateTube(name,{path:points.map(v),radius,tessellation:6,cap:B.Mesh.CAP_ALL},scene);
    mesh.material=mat;mesh.isPickable=false;return mesh;
  }
  function knot(a){
    const ring=a.wrap??Array.from({length:32},(_,i)=>{const h=i*Math.PI/16;return {x:a.center.x+Math.cos(h)*(a.rx+.028),y:a.center.y,z:a.center.z+Math.sin(h)*(a.rz+.028)};});
    const start=(a.side*4)%ring.length,loop=[...ring.slice(start),...ring.slice(0,start+1)];
    const tie=tube("rope wrapped onto object",loop,ropeRadius),lump=assets.rope.mesh.clone("rope knot",null,true);
    lump.material=material;lump.position.copyFrom(v(a.point));lump.scaling.setAll(.040);lump.rotation.y=a.side*Math.PI/4;lump.isPickable=false;lump.setEnabled(true);
    return [tie,lump];
  }
  function dispose(row){row.mesh?.dispose();for(const m of row.knots)m.dispose();row.coil?.dispose();}
  function sync(){
    const world=client.world();if(revision===world.itemRevision)return;
    const ids=changedItemIdsSince(world,revision);revision=world.itemRevision;
    if(ids&&!ids.some(id=>rows.has(id)||world.items[id]?.kind==="rope"))return;
    list=ropeItems(world);
    for(const [id,row] of rows)if(!list.some(i=>i.id===id)){dispose(row);rows.delete(id);}
    for(const item of list){
      const r=item.rope,key=JSON.stringify([r.a,r.b]);let row=rows.get(item.id);
      if(!row||row.key!==key){if(row)dispose(row);row={key,knots:[...knot(r.a),...(r.b?knot(r.b):[])],mesh:null,coil:null,last:"",travel:null};rows.set(item.id,row);}
      const route=JSON.stringify([r.end,r.grounded,item.location.type]);if(route!==row.route){row.route=route;row.travel=ropeTravelPlan(item,viewport.colliders);row.last="";row.curve=null;row.guide=r.guide;}
    }
  }
  function endpoint(item){
    const r=item.rope,world=client.world(),loc=item.location;
    if(r.b)return r.b.point;
    if(loc.type==="inventory"){
      if(loc.playerId===client.id){character.root.computeWorldMatrix(true);character.rig.skeleton.computeAbsoluteMatrices();return character.sockets.handL.computeWorldMatrix(true).getTranslation();}
      const remote=viewport.ropeActors?.get(loc.playerId);
      if(remote)return remote.character.sockets.handL.computeWorldMatrix(true).getTranslation();
      const p=world.players[loc.playerId]?.motion?.position;return p?ropeEndFor(p):r.a.point;
    }
    if(r.fall){
      const t=clamp((world.tick-r.fall.releaseTick)/Math.max(1,r.fall.finishTick-r.fall.releaseTick),0,1);
      if(world.tick<r.fall.releaseTick&&loc.playerId===client.id)return character.sockets.handL.computeWorldMatrix(true).getTranslation();
      return ropeFlightPoint(r.fall.frames,t)??r.end;
    }
    return r.end??r.a.point;
  }
  function updateLine(item,row,force=false){
    const r=item.rope,end=endpoint(item);if(!end||!Number.isFinite(end.x+end.y+end.z))return;
    const remote=Array.from(viewport.ropeActors?.values()??[]).find(a=>a.motion.traversal?.ropeId===item.id),actor=remote?.character??character,
      traversal=remote?.motion.traversal??client.motion().traversal,active=traversal?.ropeId===item.id,activeGrip=active&&traversal.plan.type!=="balance",moving=item.location.type==="inventory"||item.location.type==="transfer";
    let pins=null,brace=null;
    if(active&&traversal.swing){row.swing={...traversal.swing};row.swingPlan=traversal.plan;row.swingAge=0;}
    const swing=active?traversal.swing:row.swing,swingPlan=active?traversal.plan:row.swingPlan;
    if(active&&traversal.plan.type==="balance"){
      const m=remote?.motion??client.motion(),c=ropeContactAt(traversal.plan,traversal.progress);
      if(c.air>.01){
        pins=["L","R"].map(side=>ropeBalanceFoot(traversal,m,side)).filter(f=>!f.swing).map(f=>({...f.point,y:f.point.y-ropeRadius*.55}));
      }
    }
    if(activeGrip){
      actor.root.computeWorldMatrix(true);actor.rig.skeleton.computeAbsoluteMatrices();
      // The rope uses the current skinned hand, not an attachment matrix
      // cached by Babylon before the final interpolated root update.
      const socket=side=>B.Vector3.TransformCoordinates(actor.rig.ik.position("hand"+side),actor.root.getWorldMatrix());
      const span=traversal.phase==="span",zip=span&&traversal.plan.type==="zipline",sample=zip?sampleRopeMotion(traversal):null,
        weight=zip?sample.air*sample.mount:0,braceWeight=zip?sample.wall*sample.mount:0,
        twoGrip=zip?smooth((weight+.65*braceWeight-.08)/.55):0,
        // On monkey-bar travel the planted hand owns the visible rope,
        // the reaching hand is free until it reaches its next contact.
        transfer=zip&&twoGrip>.98&&(!traversal.sliding||weight*(1-braceWeight)<.83),
        main=transfer?(ropeSpanHand(traversal,"L",false).swing?"R":"L"):(traversal.gripSide??"L"),second=main==="L"?"R":"L",
        both=zip?twoGrip:span?ropeContactAt(traversal.plan,traversal.progress).air:traversal.phase==="wall"?Math.max(ropeContactAt(traversal.plan,traversal.progress).wall,traversal.edgeWeight??0):traversal.phase==="edge"?traversal.edgeWeight??0:0,
        hand=socket(main),contact=ropeContactAt(traversal.plan,traversal.progress),groundGrip=swingRopePoint(traversal.plan,contact.grip,contact.along,swing),grab=clamp(traversal.elapsed/.24,0,1),primary={x:lerp(groundGrip.x,hand.x,grab),y:lerp(groundGrip.y,hand.y,grab),z:lerp(groundGrip.z,hand.z,grab)};
      pins=[primary];
      if((traversal.phase==="wall"||zip&&braceWeight>.65)&&both>.65){
        const pos=actor.root.position,yaw=actor.root.rotation.y;
        brace={position:{x:pos.x,y:pos.y,z:pos.z},forward:{x:-Math.sin(yaw),z:-Math.cos(yaw)}};
      }
      if(both>.08&&pins&&!(transfer&&ropeSpanHand(traversal,second,false).swing)){
        const other=socket(second),t=clamp(both,0,1);
        // The second grip fades onto the strand as the character turns.
        pins.push({x:lerp(primary.x,other.x,t),y:lerp(primary.y,other.y,t),z:lerp(primary.z,other.z,t)});
      }
      // Keep the last loaded contact for a short relaxation after
      // dismount. It is presentation-only and never keeps a rope in use.
      if(zip)row.gripRelease={pins,pivot:groundGrip,age:0};
    }else if(row.gripRelease){
      if(moving||active){row.gripRelease=null;}
      else{
        const r=row.gripRelease,t=smooth(r.age/.22);
        if(t<1)pins=r.pins.map(p=>({x:lerp(p.x,r.pivot.x,t),y:lerp(p.y,r.pivot.y,t),z:lerp(p.z,r.pivot.z,t)}));
        else row.gripRelease=null;
      }
    }
    const fallProgress=r.fall?clamp((client.world().tick-r.fall.releaseTick)/Math.max(1,r.fall.finishTick-r.fall.releaseTick),0,1):0,
      key=[end.x,end.y,end.z,fallProgress,swing?.angle??0,...(pins??[]).flatMap(p=>[p.x,p.y,p.z])].map(n=>Math.round(n*(moving||activeGrip?160:25))).join(":");
    if(key===row.last&&!force)return;row.last=key;
    const local=item.location.playerId===client.id,guide=local?client.motion().tether?.guide??row.guide??r.guide:row.guide??r.guide;
    let curve;
    // Keep the exact moving hand attached every frame. Recalculate
    // obstacle contacts only when moving meaningfully; between queries
    // the last segment follows the real socket, never a clamped length.
    if(force||!row.curve||!row.routeEnd||Math.hypot(end.x-row.routeEnd.x,end.y-row.routeEnd.y,end.z-row.routeEnd.z)>.075){
      const route=moving?ropeCurve(r.a,end,viewport.colliders,r.b,guide):null;
      curve=moving?relaxRope(route,viewport.colliders,r.a,r.b):deployedRopeCurve(r,viewport.colliders);
      if(curve){row.curve=curve;row.routeEnd={x:end.x,y:end.y,z:end.z};row.guide=curve.guide;}
    }
    if(!curve&&row.curve){
      const points=row.curve.points.slice(0,-1).concat([{x:end.x,y:end.y,z:end.z}]);
      let length=0;for(let i=1;i<points.length;i++)length+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y,points[i].z-points[i-1].z);
      curve={points,length};
    }
    if(!curve){
      // Never detach a held end because a corner solve missed a frame.
      // The next contact refresh replaces this temporary taut segment.
      curve={points:[r.a.point,{x:end.x,y:end.y,z:end.z}],length:Math.hypot(end.x-r.a.point.x,end.y-r.a.point.y,end.z-r.a.point.z)};
    }
    const n=72;
    let length=curve.length,points=curve.points;
    if(swing){
      let along=0;points=points.map((p,i)=>{if(i)along+=Math.hypot(p.x-curve.points[i-1].x,p.y-curve.points[i-1].y,p.z-curve.points[i-1].z);return swingRopePoint(swingPlan,p,along,swing);});
      length=points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-points[i].x,p.y-points[i].y,p.z-points[i].z),0);
    }
    const path=pins?.length?liftRopePath(points,length,pins,n,brace,viewport.colliders).map(v):Array.from({length:n+1},(_,i)=>v(pointOnRope(points,length*i/n)));
    // The deployed curve is already known from the authoritative toss.
    // Ease slack onto the cliff in the final quarter of the actual
    // flight, with the moving free end still exactly attached.
    if(r.fall&&r.path?.length>1&&fallProgress>.72){
      const t=clamp((fallProgress-.72)/.28,0,1),weight=t*t*(3-2*t),paid=r.paid??length;
      for(let i=1;i<n;i++){
        const q=pointOnRope(r.path,paid*i/n),p=path[i];
        p.x=lerp(p.x,q.x,weight);p.z=lerp(p.z,q.z,weight);
        p.y=Math.max(lerp(p.y,q.y,weight),viewport.surfaceAt(p.x,p.z).y+ropeRadius*.45);
      }
    }
    path[n].copyFrom(v(swing?points.at(-1):end));row.presentedPath=path;
    if(length<.025){row.mesh?.setEnabled(false);return;}
    row.mesh=B.MeshBuilder.CreateTube("deployed rope "+item.id,{path,radius:ropeRadius,tessellation:7,cap:B.Mesh.CAP_ALL,updatable:true,...(row.mesh?{instance:row.mesh}:{})},scene);
    row.mesh.material=material;row.mesh.isPickable=false;row.mesh.setEnabled(enabled);
    if(!row.baseUV)row.baseUV=Array.from(row.mesh.getVerticesData(B.VertexBuffer.UVKind));
    if(row.uvLength===undefined||Math.abs(row.uvLength-length)>.3){const uv=row.baseUV.slice();for(let i=1;i<uv.length;i+=2)uv[i]*=Math.max(1,length*6);row.mesh.updateVerticesData(B.VertexBuffer.UVKind,uv);row.uvLength=length;}
    if(!r.b&&item.location.type==="rope"){
      if(!row.coil){row.coil=assets.rope.mesh.clone("dangling rope end",null,true);row.coil.isPickable=false;}
      row.coil.position.copyFrom(v(r.end));row.coil.scaling.setAll(.055);row.coil.setEnabled(enabled);
    }else if(row.coil){row.coil.dispose();row.coil=null;}
  }
  function available(anchor,item){
    const r=item?.rope;
    return !!item&&!occupiedAnchor(client.world(),anchor.id,item.id)&&(!r||r.a.id!==anchor.id&&(()=>{const c=ropeCurve(r.a,anchor.point,viewport.colliders,anchor,client.motion().tether?.guide??r.guide);return c&&c.length<=ropeLength;})());
  }
  function candidates(){
    const p=client.motion().position,world=client.world(),out=[];
    if(held&&!bulkyRightInHands(world,client.player()))for(const a of near)if(available(a,held))out.push({action:"attach",anchor:a,point:a.point,id:held.id,stand:a.stand,ready:true});
    for(const item of list){
      if(item.location.type==="transfer"||Object.values(world.players).some(p=>p.motion?.traversal?.ropeId===item.id))continue;
      const r=item.rope,row=rows.get(item.id);
      for(const a of [r.a,r.b].filter(Boolean))if(!bulkyRightInHands(world,client.player())&&(!client.player().slots[leftSlot]||client.player().slots[leftSlot]===item.id)&&(item.location.type!=="inventory"||item.location.playerId===client.id)&&dist(p,a.stand)<4.3&&Math.abs(p.y-a.stand.y)<1.4)
        out.push({action:"untie",anchor:a,point:a.point,id:item.id,stand:a.stand,ready:true});
      if(!held&&canUseHands(world,client.player(),2)&&row?.travel){
        const grip=ropeGrip(row.travel,p,viewport.colliders);
        if(grip)out.push({action:"mount",id:item.id,progress:grip.progress,point:grip.stand,stand:grip.stand,ready:false,line:true});
      }
      if(!held&&canUseHands(world,client.player(),2)&&row?.travel)for(const end of ["a","b"]){
        const stand=row.travel[end];if(dist(p,stand)>4.0||Math.abs(p.y-stand.y)>1.3)continue;
        const marker={x:stand.x,y:stand.y+.38,z:stand.z};
        // Keep the climb cue distinct from the dropped coil and the knot.
        const other=row.travel[end==="a"?"b":"a"],d=dist(stand,other)||1;
        marker.x+=(other.x-stand.x)/d*.35;marker.z+=(other.z-stand.z)/d*.35;
        out.push({action:"mount",id:item.id,end,point:marker,stand,ready:false});
      }
    }
    return out;
  }
  function showGhost(c){
    if(!c?.anchor){ghost?.setEnabled(false);return;}
    if(ghostId!==c.anchor.id){
      ghost?.dispose();ghost=null;ghostId=c.anchor.id;
      const h=hullById(viewport.colliders,ghostId),surface=h?.surface;
      if(surface?.indices.length){
        const positions=surface.points.flatMap(p=>[p.x,p.y,p.z]),indices=surface.indices,normals=[];
        B.VertexData.ComputeNormals(positions,indices,normals);
        // The ghost is drawn outside the same authored object, not a
        // floating icon or an approximate ring around its footprint.
        for(let i=0;i<positions.length;i++)positions[i]+=normals[i]*.018;
        ghost=new B.Mesh("rope anchor ghost "+ghostId,scene);
        const data=new B.VertexData();data.positions=positions;data.indices=indices;data.normals=normals;data.applyToMesh(ghost);
        ghost.material=ghostMat;ghost.isPickable=false;
      }
    }
    ghost?.setEnabled(true);
  }
  function hit(x,y,hold){
    if(!enabled)return null;sync();const {project}=viewport.projection();
    let best=null,score=Infinity;
    if(hold&&shown?.anchor&&ghost?.isEnabled()){
      const rect=viewport.engine.getRenderingCanvas().getBoundingClientRect(),ray=scene.createPickingRay(x-rect.left,y-rect.top,B.Matrix.Identity(),viewport.camera);
      if(ghost.intersects(ray,false)?.hit)return shown;
    }
    if(!hold){
      const traversal=client.motion().traversal;
      if(traversal?.kind==="rope"){
        const path=rows.get(traversal.ropeId)?.presentedPath;
        if(path){
          for(let i=1;i<path.length;i++){
            const a=project(path[i-1]),b=project(path[i]),dx=b.x-a.x,dy=b.y-a.y,
              t=clamp(((x-a.x)*dx+(y-a.y)*dy)/Math.max(.001,dx*dx+dy*dy),0,1);
            if(a.z>=0&&a.z<=1&&b.z>=0&&b.z<=1&&Math.hypot(x-a.x-dx*t,y-a.y-dy*t)<32)return {action:"release",id:traversal.ropeId};
          }
        }
        return null;
      }
      const actor=client.motion().position;
      for(const item of list){
        const row=rows.get(item.id),plan=row?.travel;
        if(!plan||!canUseHands(client.world(),client.player(),2)||!row.mesh?.isEnabled())continue;
        // Touch the rope itself: evaluate projected cable segments, then
        // let the authority choose the nearest physically reachable grip.
        let along=0;
        for(let i=1;i<plan.rope.length;i++){
          const a=plan.rope[i-1],b=plan.rope[i],pa=project(v(a)),pb=project(v(b)),dx=pb.x-pa.x,dy=pb.y-pa.y,
            length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),
            t=clamp(((x-pa.x)*dx+(y-pa.y)*dy)/Math.max(.001,dx*dx+dy*dy),0,1),
            d=Math.hypot(x-pa.x-dx*t,y-pa.y-dy*t);
          if(pa.z>=0&&pa.z<=1&&pb.z>=0&&pb.z<=1&&d<34&&d<score){
            const wanted=(along+t*length)/plan.ropeLength*plan.length,grip=ropeGrip(plan,actor,viewport.colliders,wanted)??ropeGrip(plan,actor,viewport.colliders,wanted,3.8);
            if(grip){score=d;best={action:"mount",id:item.id,progress:grip.progress,point:grip.stand,stand:grip.stand,line:true};}
          }
          along+=length;
        }
      }
      if(best)return best;
    }
    for(const c of optionsCache){
      if(hold?c.action==="mount":c.action!=="mount"||c.line)continue;
      const p=project(v(c.point)),d=Math.hypot(p.x-x,p.y-y);
      if(p.z>=0&&p.z<=1&&d<(hold?37:30)&&d<score){score=d;best=c;}
    }
    return best;
  }
  return {
    setActive(on){enabled=on;cue.setEnabled(false);ghost?.setEnabled(false);for(const r of rows.values()){r.mesh?.setEnabled(on);r.coil?.setEnabled(on);for(const m of r.knots)m.setEnabled(on);}},
    present(){
      if(!enabled)return;
      const remoteGrips=new Set(Array.from(viewport.ropeActors?.values()??[]).map(a=>a.motion.traversal?.ropeId).filter(Boolean));
      for(const item of list)if(item.location.type==="inventory"||item.location.type==="transfer"||client.motion().traversal?.ropeId===item.id||remoteGrips.has(item.id)||rows.get(item.id)?.swing||rows.get(item.id)?.gripRelease)updateLine(item,rows.get(item.id));
    },
    hit,update(dt,item){
      if(!enabled)return;sync();held=item?.kind==="rope"?item:null;clock+=dt;
      const p=client.motion().position;
      // A released loose tail springs back rather than snapping to its
      // resting path in one frame. Idle rope meshes stay untouched.
      for(const item of list){
        const row=rows.get(item.id);if(!row||Object.values(client.world().players).some(p=>p.motion?.traversal?.ropeId===item.id))continue;
        if(row.gripRelease)row.gripRelease.age+=dt;
        if(!row.swing)continue;
        row.swingAge=(row.swingAge??0)+dt;
        row.swing.speed+=(-24*row.swing.angle-8*row.swing.speed)*dt;
        row.swing.angle+=row.swing.speed*dt;
        if(row.swingAge>.65||Math.abs(row.swing.angle)+Math.abs(row.swing.speed)<.015){row.swing=null;row.swingPlan=null;updateLine(item,row,true);}
      }
      if(clock>=.08){
        clock=0;const key=[Math.round(p.x*5),Math.round(p.y*5),Math.round(p.z*5),held?.id,revision].join(":");
        if(key!==cacheKey){cacheKey=key;
          const seen=new Set();near=held?nearbyRopeAnchors(viewport.colliders,p,4.5).filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true;}).slice(0,10):[];
        }
        for(const item of list)if(item.location.type!=="inventory"&&item.location.type!=="transfer"&&!Object.values(client.world().players).some(p=>p.motion?.traversal?.ropeId===item.id))updateLine(item,rows.get(item.id));
        optionsCache=candidates();
      }

      for(const item of list){
        const row=rows.get(item.id);if(!row?.mesh)continue;
        const nearGrip=optionsCache.some(c=>c.action==="mount"&&c.id===item.id&&dist(p,c.stand)<1.55);
        row.mesh.renderOutline=nearGrip&&canUseHands(client.world(),client.player(),2);
        if(row.mesh.renderOutline){row.mesh.outlineColor=B.Color3.White();row.mesh.outlineWidth=.009;}
      }
      const options=optionsCache.filter(c=>dist(p,c.stand)<1.45).sort((a,b)=>Number(b.action==="attach")-Number(a.action==="attach")||dist(p,a.stand)-dist(p,b.stand));
      const c=options.find(x=>x.anchor)??options[0];shown=c;showGhost(c);if(!c||c.line||c.anchor&&ghost?.isEnabled()){cue.setEnabled(false);return;}
      cue.material=c.ready?amber:white;cue.position.copyFrom(v(c.point));cue.rotation.x=Math.PI/2;cue.setEnabled(true);
    }
  };
}
