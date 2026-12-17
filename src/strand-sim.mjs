// Source LINES only. One damped angular bend per open chain, reconstructed on the current pose.
// Original points and indices are never mutated. No collision, remesh or per-frame resource creation.
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
function trace(eline){
 const n=eline.pos.length/3,edges=eline.indices;
 const deg=new Uint32Array(n),one=new Int32Array(n).fill(-1),two=new Int32Array(n).fill(-1),order=new Int32Array(n).fill(0x7fffffff);
 function touch(x,y,j){const c=deg[x]++;if(c===0)one[x]=y;else if(c===1)two[x]=y;if(j<order[x])order[x]=j;}
 for(let i=0;i<edges.length;i+=2){const a=edges[i],b=edges[i+1];if(a>=n||b>=n||a===b)continue;touch(a,b,i);touch(b,a,i+1);}
 const seen=new Uint8Array(n),flat=new Int32Array(n),starts=[],ends=[];
 let used=0;
 for(let i=0;i<n;i++){
  if(deg[i]!==1||seen[i])continue;
  const old=used;let x=i,prior=-1,valid=true,other=i;
  while(x>=0){
   if(deg[x]>2||seen[x]){valid=false;break;}
   seen[x]=1;flat[used++]=x;other=x;
   const p=one[x]===prior?two[x]:one[x];
   prior=x;x=p;
  }
  if(!valid||used-old<2||deg[other]!==1){used=old;continue;}
  if(order[other]<order[i])for(let a=old,b=used-1;a<b;a++,b--){const t=flat[a];flat[a]=flat[b];flat[b]=t;}
  starts.push(old);ends.push(used);
 }
 const linked=deg.reduce((z,k)=>z+(k>0?1:0),0);
 return {np:n,n:starts.length,seq:flat.subarray(0,used),starts:Int32Array.from(starts),ends:Int32Array.from(ends),skipped:linked-used,state:new Float32Array(6*starts.length),out:new Float32Array(eline.pos.length)};
}
function disabled(why,points=0,skipped=0){
 return {count:0,points,skipped,reason:why,step:posed=>({posed,active:false,maxTipOffset:0,rootError:0,segmentError:0})};
}
export function createStrandSimulation(posed,{maxPoints=250000}={}){
 let points=0;const units=[];
 for(let i=0;i<posed.length;i++){if(posed[i].topology!=='lines')continue;points+=posed[i].pos.length/3;}
 if(!points)return disabled('no-lines');
 if(points>maxPoints)return disabled('budget',points);
 let total=0,skipped=0;
 for(let i=0;i<posed.length;i++){
  if(posed[i].topology!=='lines')continue;
  const g=trace(posed[i]);total+=g.n;skipped+=g.skipped;
  if(!g.n)continue; g.i=i;g.restAtStart=posed[i].pos.slice();g.item={...posed[i],pos:g.out};units.push(g);
 }
 if(!total)return disabled('unsupported-topology',points,skipped);
 const out=posed.slice();
 function step(now,elapsed,{gravity=.85,brush=null,diagnostics=false}={}){
  const dt=clamp(Number.isFinite(elapsed)?elapsed:0,0,.08),G=clamp(Number.isFinite(gravity)?gravity:.85,0,2);
  const gY=-G*.48,K=9,E=Math.exp(-K*dt);
  let active=false,maxTipOffset=0,rootError=0,segmentError=0,rootPoseTravel=0;
  for(let i=0;i<now.length;i++)out[i]=now[i];
  for(const g of units){
   const s=now[g.i].pos,p=g.out,x=g.seq,ss=g.state,st=g.starts,en=g.ends;
   p.set(s);out[g.i]=g.item;
   for(let j=0;j<g.n;j++){
    const a=st[j],b=en[j],k=6*j,end=3*x[b-1];let dx=0,dy=gY,dz=0;
    if(brush&&brush.radius>0){
     const o=brush.origin,r=brush.right,u=brush.up,w=brush.force;
     const x0=s[end]-o[0],y0=s[end+1]-o[1],z0=s[end+2]-o[2];
     const rx=x0*r[0]+y0*r[1]+z0*r[2],ry=x0*u[0]+y0*u[1]+z0*u[2];
     const t=Math.max(0,1-(rx*rx+ry*ry)/(brush.radius*brush.radius));
     dx=w[0]*t*t;dy+=w[1]*t*t;dz=w[2]*t*t;
    }
    const n2=dx*dx+dy*dy+dz*dz;
    if(n2>.92*.92){const q=.92/Math.sqrt(n2);dx*=q;dy*=q;dz*=q;}
    for(let ax=0;ax<3;ax++){
     const goal=ax===0?dx:ax===1?dy:dz;
     const z=ss[k+ax]-goal,v=ss[k+ax+3],c=v+K*z;
     ss[k+ax]=goal+(z+c*dt)*E;ss[k+ax+3]=(v-K*c*dt)*E;
     if(Math.abs(ss[k+ax]-goal)>.0004||Math.abs(ss[k+ax+3])>.002)active=true;
    }
    const hx=ss[k],hy=ss[k+1],hz=ss[k+2];
    const nlast=b-a-1;let last=3*x[a];
    for(let i=a+1;i<b;i++){
     const here=3*x[i],ax=s[here]-s[last],ay=s[here+1]-s[last+1],az=s[here+2]-s[last+2];
     const d2=ax*ax+ay*ay+az*az;
     if(d2<=1.e-16){
      p[here]=p[last];p[here+1]=p[last+1];p[here+2]=p[last+2];last=here;continue;
     }
     const d=Math.sqrt(d2),w=((i-a)/nlast)*d;
     const X=ax+hx*w,Y=ay+hy*w,Z=az+hz*w;
     const inv=d/Math.sqrt(Math.max(1e-20,X*X+Y*Y+Z*Z));
     p[here]=p[last]+X*inv;p[here+1]=p[last+1]+Y*inv;p[here+2]=p[last+2]+Z*inv;
     if(diagnostics){
      const dl=Math.hypot(p[here]-p[last],p[here+1]-p[last+1],p[here+2]-p[last+2]);
      segmentError=Math.max(segmentError,Math.abs(dl-d));
     }
     last=here;
    }
    const qx=p[end]-s[end],qy=p[end+1]-s[end+1],qz=p[end+2]-s[end+2];
    maxTipOffset=Math.max(maxTipOffset,qx*qx+qy*qy+qz*qz);
    if(diagnostics){const root=x[a]*3;rootError=Math.max(rootError,Math.hypot(p[root]-s[root],p[root+1]-s[root+1],p[root+2]-s[root+2]));const r=g.restAtStart;rootPoseTravel=Math.max(rootPoseTravel,Math.hypot(s[root]-r[root],s[root+1]-r[root+1],s[root+2]-r[root+2]));}
   }
  }
  return {posed:out,active,maxTipOffset:Math.sqrt(maxTipOffset),rootError,segmentError,rootPoseTravel};
 }
 return {count:total,points,skipped,reason:null,step};
}
// Convert interactive pointer movement to the current oblique view plane in model units.
export function viewBrush({x,y,dx,dy,width,height,strength=1},state,bounds){
 if(!(width>0&&height>0))return null;
 const angle=state.angle||0,tilt=state.tilt||0,a=width/height;
 const yr=bounds.radius*(a>=1?1.11:1.11/a)/Math.max(.1,state.zoom||1);
 const ca=Math.cos(angle),sa=Math.sin(angle),cp=Math.cos(tilt),sp=Math.sin(tilt);
 const right=[ca,0,sa],up=[sa*sp,cp,-ca*sp];
 const xx=(2*x/width-1)*yr*a,yy=(1-2*y/height)*yr;
 const m=Math.hypot(dx,dy);
 if(m<.2||!Number.isFinite(strength)||strength<=0)return null;
 const force=Math.min(.90,Math.min(.83,m/34)*clamp(strength,0,2)),forceX=dx/m*force,forceY=-dy/m*force;
 return {origin:bounds.center.map((v,i)=>v+right[i]*xx+up[i]*yy),right,up,radius:yr*.32,force:right.map((v,i)=>v*forceX+up[i]*forceY)};
}
