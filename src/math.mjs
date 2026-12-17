export const I=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
export function unit(v,fallback=[0,0,1]){const n=Math.hypot(...v);return n>1e-10?v.map(x=>x/n):fallback.slice();}
export function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
export function trs(t,q,s){
 const [x,y,z,w]=unit(q,[0,0,0,1]),[a,b,c]=s;
 return new Float32Array([
 (1-2*y*y-2*z*z)*a,(2*x*y+2*z*w)*a,(2*x*z-2*y*w)*a,0,
 (2*x*y-2*z*w)*b,(1-2*x*x-2*z*z)*b,(2*y*z+2*x*w)*b,0,
 (2*x*z+2*y*w)*c,(2*y*z-2*x*w)*c,(1-2*x*x-2*y*y)*c,0,
 t[0],t[1],t[2],1]);
}
export function slerp(first,last,u){
 let a=unit(first,[0,0,0,1]),b=unit(last,[0,0,0,1]);let c=a.reduce((v,x,i)=>v+x*b[i],0);
 if(c<0){c=-c;b=b.map(x=>-x);}
 if(c>.9995)return unit(a.map((x,i)=>x*(1-u)+b[i]*u),[0,0,0,1]);
 c=Math.min(1,Math.max(-1,c));const t=Math.acos(c),d=Math.sin(t);
 return a.map((x,i)=>(Math.sin((1-u)*t)*x+Math.sin(u*t)*b[i])/d);
}
export function normalMatrix(m){
 const x=m[0],y=m[1],z=m[2],a=m[4],b=m[5],c=m[6],d=m[8],e=m[9],f=m[10];
 const u=b*f-c*e,v=c*d-a*f,w=a*e-b*d,det=x*u+y*v+z*w;
 return Math.abs(det)<1e-12?[1,0,0,0,1,0,0,0,1]:[u,v,w,e*z-f*y,f*x-d*z,d*y-e*x,y*c-z*b,z*a-x*c,x*b-y*a].map(k=>k/det);
}
export function bounds(items){
 const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];let n=0;
 for(const {pos} of items)for(let i=0;i<pos.length;i+=3){n++;for(let k=0;k<3;k++){low[k]=Math.min(low[k],pos[i+k]);high[k]=Math.max(high[k],pos[i+k]);}}
 if(!n)return {center:[0,0,0],span:[1,1,1],radius:1};
 const span=high.map((x,i)=>x-low[i]);return {center:high.map((x,i)=>(x+low[i])*.5),span,radius:Math.max(.00001,Math.hypot(...span)*.5)};
}

// An animated limb or a strand can move the bounding box without moving the
// body. Keep the first frame's centre by default; only track on explicit opt-in.
export function framePose(view,posed,anchor=null,follow=false){
 if(anchor&&!follow){view.center=anchor;return anchor;}
 let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity;
 for(const {pos} of posed){
  const stride=3*Math.max(1,Math.floor(pos.length/(3*4096)));
  for(let i=0;i<pos.length;i+=stride){
   const x=pos[i],y=pos[i+1],z=pos[i+2];
   if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))continue;
   x0=Math.min(x0,x);x1=Math.max(x1,x);
   y0=Math.min(y0,y);y1=Math.max(y1,y);
   z0=Math.min(z0,z);z1=Math.max(z1,z);
  }
 }
 if(!Number.isFinite(x0))return anchor??view.center.slice();
 const middle=[(x0+x1)*.5,(y0+y1)*.5,(z0+z1)*.5];
 if(!anchor)anchor=middle;
 const extent=Math.hypot(x1-x0,y1-y0,z1-z0)*.5;
 const slack=Math.max(0,Math.min(.14*view.radius,1.06*view.radius-extent));
 const dist=Math.hypot(middle[0]-anchor[0],middle[1]-anchor[1],middle[2]-anchor[2]);
 const scale=dist>slack?(dist-slack)/dist:0;
 view.center=anchor.map((value,i)=>value+(middle[i]-value)*scale);
 return anchor;
}
