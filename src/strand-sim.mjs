import {projection} from './camera.mjs';

// Source LINES only. One damped angular bend per open chain, reconstructed on the current pose.
// Original points and indices are never mutated. No collision, remesh or per-frame resource creation.
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));

// Only channels on a line object or its skin ancestry can drive that hair.
// Keep authored STEP keys and non-matching loop ends as cuts, not acceleration.
export function createMotionTimeline(model,index){
 const c=model?.clips[index],affected=new Set();
 if(!c)return {animated:false,cut:()=>false};
 function include(n){
  for(;n>=0&&!affected.has(n);n=model.parents[n])affected.add(n);
 }
 for(const p of model.primitives){
  if(p.topology!=='lines')continue;
  if(p.skin===undefined)include(p.node);
  else for(const bone of model.skins[p.skin].joints)include(bone);
 }
 const tracks=c.tracks.filter(t=>affected.has(t.nid)&&t.time.length>1),steps=tracks.filter(t=>t.inter==='STEP');
 function equal(t,i,j){
  if(i===j)return true;
  const {value,dims,inter,path}=t,k=inter==='CUBICSPLINE'?dims:0,stride=k?3*dims:dims;
  const a=i*stride+k,b=j*stride+k;
  let sign=1;
  if(path==='rotation'){
   let dot=0,na=0,nb=0;for(let x=0;x<dims;x++){dot+=value[a+x]*value[b+x];na+=value[a+x]**2;nb+=value[b+x]**2;}
   if(na>0&&nb>0)return Math.abs(dot)/Math.sqrt(na*nb)>1-1e-9;
   sign=dot<0?-1:1;
  }
  for(let x=0;x<dims;x++){
   const p=value[a+x],q=sign*value[b+x];
   if(Math.abs(p-q)>1e-7*Math.max(1,Math.abs(p),Math.abs(q)))return false;
  }
  return true;
 }
 function at(times,u){
  let lo=0,hi=times.length;
  while(hi-lo>1){const mid=(hi+lo)>>1;if(times[mid]<=u)lo=mid;else hi=mid;}
  return lo;
 }
 const open=tracks.some(t=>!equal(t,0,t.time.length-1));
 const jump=(t,a,b)=>!equal(t,at(t.time,a),at(t.time,b));
 return {animated:tracks.length>0,cut(a,b,wrapped){
  if(wrapped)return open||steps.some(t=>jump(t,a,c.duration)||jump(t,0,b));
  return steps.some(t=>jump(t,a,b));
 }};
}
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
 const invLength=new Float32Array(starts.length),p=eline.pos;
 for(let j=0;j<starts.length;j++){
  let length=0;
  for(let k=starts[j]+1;k<ends[j];k++){
   const a=3*flat[k-1],b=3*flat[k];
   length+=Math.hypot(p[b]-p[a],p[b+1]-p[a+1],p[b+2]-p[a+2]);
  }
  invLength[j]=1/Math.max(1e-6,length);
 }
 return {n:starts.length,seq:flat.subarray(0,used),starts:Int32Array.from(starts),ends:Int32Array.from(ends),skipped:linked-used,
  state:new Float32Array(6*starts.length),history:new Float32Array(9*starts.length),invLength,
  moving:false,seeded:false,out:new Float32Array(eline.pos.length)};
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
 function step(now,elapsed,{gravity=.85,brush=null,diagnostics=false,motionDt=0,motionStrength=1,resetMotion=false}={}){
  const dt=clamp(Number.isFinite(elapsed)?elapsed:0,0,.08),G=clamp(Number.isFinite(gravity)?gravity:.85,0,2);
  const gY=-G*.48,K=9,E=Math.exp(-K*dt);
  const Kmotion=12,decay=Math.exp(-Kmotion*dt),motionScale=Number.isFinite(motionStrength)?clamp(motionStrength,0,2):1;
  const velocityScale=motionDt>1e-6&&motionDt<=.08&&!resetMotion?(.64*motionScale/motionDt):0;
  let active=false,maxTipOffset=0,rootError=0,segmentError=0,rootPoseTravel=0,motionBend=0;
  for(let i=0;i<now.length;i++)out[i]=now[i];
  for(const g of units){
   const s=now[g.i].pos,p=g.out,x=g.seq,ss=g.state,st=g.starts,en=g.ends;
   p.set(s);out[g.i]=g.item;
   const history=g.history,drive=!!velocityScale&&g.seeded;
   const clearMotion=resetMotion||motionScale===0,settleMotion=!clearMotion&&(g.moving||drive);
   let motionActive=false;
   for(let j=0;j<g.n;j++){
    const a=st[j],b=en[j],k=6*j,end=3*x[b-1],root=3*x[a],h=9*j;let dx=0,dy=gY,dz=0;
    let hx=0,hy=0,hz=0;
    if(clearMotion&&g.moving)history.fill(0,h+3,h+9);
    else if(settleMotion){
     // The posed tip is the anchor of a light, critically damped world-space
     // spring. Its velocity includes translation AND rotation about the root.
     // Integrate exactly for constant anchor velocity during this frame.
     const vScale=drive?velocityScale*g.invLength[j]:0;
     let vx=(s[end]-history[h])*vScale,vy=(s[end+1]-history[h+1])*vScale,vz=(s[end+2]-history[h+2])*vScale;
     const speed2=vx*vx+vy*vy+vz*vz;
     if(speed2>25){const q=5/Math.sqrt(speed2);vx*=q;vy*=q;vz*=q;}
     for(let ax=0;ax<3;ax++){
      const v=ax===0?vx:ax===1?vy:vz,eq=-2*v/Kmotion;
      const z=history[h+ax+3]-eq,w=history[h+ax+6]-v,c=w+Kmotion*z;
      history[h+ax+3]=eq+(z+c*dt)*decay;
      history[h+ax+6]=v+(w-Kmotion*c*dt)*decay;
      if(Math.abs(history[h+ax+3])>1e-4||Math.abs(history[h+ax+6])>.001)motionActive=true;
     }
     hx=history[h+3];hy=history[h+4];hz=history[h+5];
     // Hair bends, not stretches along the strand axis.
     const nx=s[end]-s[root],ny=s[end+1]-s[root+1],nz=s[end+2]-s[root+2],n2=nx*nx+ny*ny+nz*nz;
     if(n2>1e-16){const d=(hx*nx+hy*ny+hz*nz)/n2;hx-=d*nx;hy-=d*ny;hz-=d*nz;}
     motionBend=Math.max(motionBend,hx*hx+hy*hy+hz*hz);
    }
    history[h]=s[end];history[h+1]=s[end+1];history[h+2]=s[end+2];
    if(brush&&brush.radius>0){
     const o=brush.origin,r=brush.right,u=brush.up,w=brush.force;
     const x0=s[end]-o[0],y0=s[end+1]-o[1],z0=s[end+2]-o[2];
     let rx=x0*r[0]+y0*r[1]+z0*r[2],ry=x0*u[0]+y0*u[1]+z0*u[2];
     const cam=brush.camera;
     if(cam){
      const d=-(x0*cam.back[0]+y0*cam.back[1]+z0*cam.back[2]);
      if(d<cam.near||d>cam.far)rx=Infinity;
      else if(cam.perspective){rx/=d;ry/=d;}
      rx-=brush.xx;ry-=brush.yy;
     }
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
    hx+=ss[k];hy+=ss[k+1];hz+=ss[k+2];
    const bend2=hx*hx+hy*hy+hz*hz;
    if(bend2>.95*.95){const q=.95/Math.sqrt(bend2);hx*=q;hy*=q;hz*=q;}
    const nlast=b-a-1;let last=root;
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
    if(diagnostics){rootError=Math.max(rootError,Math.hypot(p[root]-s[root],p[root+1]-s[root+1],p[root+2]-s[root+2]));const r=g.restAtStart;rootPoseTravel=Math.max(rootPoseTravel,Math.hypot(s[root]-r[root],s[root+1]-r[root+1],s[root+2]-r[root+2]));}
   }
   g.seeded=true;g.moving=motionActive;active||=motionActive;
   if(settleMotion&&!motionActive){
    for(let j=0;j<history.length;j+=9)history.fill(0,j+3,j+9);
   }
  }
  return {posed:out,active,maxTipOffset:Math.sqrt(maxTipOffset),rootError,segmentError,rootPoseTravel,motionBend:Math.sqrt(motionBend)};
 }
 return {count:total,points,skipped,reason:null,step};
}
// Convert interactive pointer movement to the current oblique view plane in model units.
export function viewBrush({x,y,dx,dy,width,height,strength=1},state,bounds){
 if(!(width>0&&height>0))return null;
 const angle=state.angle||0,tilt=state.tilt||0,a=width/height;
 const camera=state.camera?projection(state.camera,a):null;
 const yr=camera?.halfY??bounds.radius*(a>=1?1.11:1.11/a)/Math.max(.1,state.zoom||1);
 const ca=Math.cos(angle),sa=Math.sin(angle),cp=Math.cos(tilt),sp=Math.sin(tilt);
 const right=camera?.right??[ca,0,sa],up=camera?.up??[sa*sp,cp,-ca*sp];
 const xx=(2*x/width-1)*yr*a+(camera?.shift[0]??0),yy=(1-2*y/height)*yr+(camera?.shift[1]??0);
 const m=Math.hypot(dx,dy);
 if(m<.2||!Number.isFinite(strength)||strength<=0)return null;
 const force=Math.min(.90,Math.min(.83,m/34)*clamp(strength,0,2)),forceX=dx/m*force,forceY=-dy/m*force;
 const origin=camera?.position??bounds.center.map((v,i)=>v+right[i]*xx+up[i]*yy);
 return {origin,right,up,camera,xx,yy,radius:yr*.32,force:right.map((v,i)=>v*forceX+up[i]*forceY)};
}
