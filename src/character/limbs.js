// Bind-space cross sections along the same skeletal chains used by animation.
// A station is a fraction of a named segment, plus an authored shape offset.
// Fitted garments use the skin profile's weights at their own stations.
const one = name => [[name,1]];
const mix = (a,b,t=.5) => [[a,1-t],[b,t]];

function profile(rings, axis) {
  const along = p => p.reduce((n,v,i)=>n+v*axis[i],0);
  function weightsAt(center) {
    const d=along(center);
    if(d<=along(rings[0][0])) return rings[0][3];
    for(let i=1;i<rings.length;i++){
      const a=rings[i-1],b=rings[i],end=along(b[0]);
      if(d>end) continue;
      const start=along(a[0]),t=(d-start)/(end-start);
      const weights=new Map();
      for(const [ring,f] of [[a,1-t],[b,t]]) for(const [bone,w] of ring[3])
        weights.set(bone,(weights.get(bone)||0)+w*f);
      // The current rig uses at most two influences per vertex.
      const result=[...weights].filter(([,w])=>w>1e-8)
        .sort((a,b)=>b[1]-a[1]).slice(0,2);
      const sum=result.reduce((n,[,w])=>n+w,0);
      return result.map(([bone,w])=>[bone,w/sum]);
    }
    return rings[rings.length-1][3];
  }
  const fit=(center,ru,rv)=>[center,ru,rv,weightsAt(center)];
  // Retain the authored garment silhouette while giving its surface the same
  // bend rings as the body. Do not bridge a joint with a single long quad.
  function fitted(ringsToFit) {
    const result=[ringsToFit[0]];
    for(let i=1;i<ringsToFit.length;i++){
      const a=ringsToFit[i-1],b=ringsToFit[i],start=along(a[0]),end=along(b[0]);
      for(const [center] of rings){
        const d=along(center);
        if(d<=start+1e-8||d>=end-1e-8) continue;
        const t=(d-start)/(end-start);
        result.push(fit(a[0].map((n,k)=>n+(b[0][k]-n)*t),
          a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t));
      }
      result.push(b);
    }
    return result;
  }
  return {rings,fit,fitted};
}

export function createLimbProfiles(bind,side) {
  const sign=side==="L"?1:-1;
  const shoulder="shoulder"+side,elbow="elbow"+side,wrist="wrist"+side,hand="hand"+side;
  const hip="hip"+side,knee="knee"+side,ankle="ankle"+side,foot="foot"+side;
  const point=name=>bind[name][1];
  const at=(a,b,t=0,offset=[0,0,0])=>point(a).map((n,i)=>n+(point(b)[i]-n)*t+offset[i]);
  const upper=t=>at(shoulder,elbow,t);
  const fore=t=>at(elbow,wrist,t);
  const palm=(t,z=0)=>at(wrist,hand,t,[0,0,z]);
  const shin=t=>at(ankle,knee,t);
  const thigh=t=>at(knee,hip,t);
  const sole=(dy,dz)=>at(foot,foot,0,[0,dy,dz]);
  const bootAt=(dy,dz)=>at(ankle,ankle,0,[0,dy,dz]);
  const ring=(center,ru,rv,w)=>[center,ru,rv,w];

  const arm=profile([
    ring(at(shoulder,elbow,-.10/.195,[0,-.02,0]),.074,.074,mix("chest",shoulder,.15)),
    ring(upper(-.025/.195),.078,.077,mix("chest",shoulder,.65)),
    ring(upper(.045/.195),.073,.070,one(shoulder)),
    ring(upper(1-.025/.195),.053,.054,mix(shoulder,elbow,.2)),
    ring(fore(0),.052,.052,mix(shoulder,elbow)),
    ring(fore(.035/.18),.049,.048,one(elbow)),
    ring(fore(1-.025/.18),.043,.043,one(elbow)),
    ring(palm(0),.039,.040,mix(elbow,wrist)),
    ring(palm(1,-.005),.052,.047,one(hand)),
    ring(palm(1+.033/.065,-.005),.043,.038,one(hand)),
    ring(palm(1+.049/.065,-.005),.022,.025,one(hand))
  ],[sign,0,0]);

  const leg=profile([
    ring(sole(-.027,.005),.060,.107,one(foot)),
    ring(bootAt(-.018,-.022),.076,.105,mix(foot,ankle)),
    ring(shin(.033/.15),.068,.068,one(ankle)),
    ring(shin(1-.035/.15),.074,.073,one(knee)),
    ring(thigh(0),.081,.075,mix(hip,knee)),
    ring(thigh(.045/.205),.092,.087,one(hip)),
    ring(thigh(1-.025/.205),.103,.101,one(hip)),
    ring(thigh(1+.02/.205),.088,.088,mix("pelvis",hip,.55))
  ],[0,1,0]);

  const sleeve=[
    ring(at(shoulder,elbow,-.135/.195,[0,-.019,0]),.076,.085,one("chest")),
    ...[[.087,.088],[.091,.092],[.085,.085]].map(([u,v],i)=>arm.fit(arm.rings[i][0],u,v)),
    arm.fit(upper(.085/.195),.081,.082),
    arm.fit(upper(.10/.195),.079,.081)
  ];
  const trouser=[
    leg.fit(shin(.015/.15),.076,.08),
    leg.fit(shin(.105/.15),.088,.087),
    leg.fit(thigh(0),.095,.09),
    leg.fit(thigh(.095/.205),.112,.108),
    leg.fit(thigh(1+.03/.205),.113,.127)
  ];
  const shoe=[
    leg.fit(sole(-.045,-.006),.086,.137),
    leg.fit(sole(-.018,-.008),.096,.148),
    leg.fit(bootAt(-.015,-.041),.094,.132),
    leg.fit(shin(.03/.15),.081,.088),
    leg.fit(shin(.065/.15),.091,.092),
    leg.fit(shin(.085/.15),.091,.092)
  ];
  return {sign,arm:arm.rings,leg:leg.rings,sleeve,trouser:leg.fitted(trouser),shoe};
}
