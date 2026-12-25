// Highest real mesh surface at a proposed XZ point, never the inside of
// a hollow or the underside of a prop. Reject steep triangles so a plant
// can actually sit on the crown rather than hanging off a side.
export function createCrownSampler({points,indices}){
  // Prepare projected triangle bounds and normals once for all placement
  // and nearby-pigment probes on this immutable prop.
  const faces=[];
  for(let i=0;i<indices.length;i+=3){
    const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]];
    const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-a.x,vz=c.z-a.z,det=ux*vz-uz*vx;
    if(Math.abs(det)<1e-9)continue;
    const uy=b.y-a.y,vy=c.y-a.y;
    const nx=uy*vz-uz*vy,ny=-det,nz=ux*vy-uy*vx,length=Math.hypot(nx,ny,nz),sign=Math.sign(ny);
    const slope=Math.abs(ny)/length;
    faces.push({a,ux,uy,uz,vx,vy,vz,det,slope,normal:[nx*sign/length,slope,nz*sign/length],
      minX:Math.min(a.x,b.x,c.x),maxX:Math.max(a.x,b.x,c.x),
      minZ:Math.min(a.z,b.z,c.z),maxZ:Math.max(a.z,b.z,c.z)});
  }
  return (x,z,minSlope=.68)=>{
    let best=null,y=-Infinity;
    for(const f of faces){
      if(x<f.minX-1e-9||x>f.maxX+1e-9||z<f.minZ-1e-9||z>f.maxZ+1e-9)continue;
      const {a,ux,uy,uz,vx,vy,vz,det}=f;
      const dx=x-a.x,dz=z-a.z,u=(dx*vz-dz*vx)/det,v=(ux*dz-uz*dx)/det;
      if(u<0||v<0||u+v>1)continue;
      const height=a.y+u*uy+v*vy;
      if(height>y){y=height;best=f;}
    }
    return best?.slope>=minSlope?{x,y,z,slope:best.slope,normal:best.normal}:null;
  };
}
