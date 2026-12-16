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

