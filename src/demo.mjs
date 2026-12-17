const fract=x=>x-Math.floor(x), mix=(a,b,t)=>a+(b-a)*t;
function seeded(initial){let k=initial>>>0;return()=>{k=(1664525*k+1013904223)>>>0;return k/4294967296;};}
const mat=(factor,rough=.6,metal=0)=>({factor,rough,metal,image:-1,sampler:{},unlit:false,alpha:'OPAQUE',cut:.5});
function spindle(profile,segments,material){
 const pos=[],normal=[],indices=[];
 for(let h=0;h<profile.length;h++){
  const [y,r]=profile[h],before=profile[Math.max(0,h-1)],after=profile[Math.min(profile.length-1,h+1)];
  const dr=after[1]-before[1],dy=after[0]-before[0],d=Math.hypot(dr,dy)||1;
  for(let a=0;a<segments;a++){
   const t=Math.PI*2*a/segments,x=Math.cos(t),z=Math.sin(t);
   pos.push(x*r,y,z*r);normal.push(x*dy/d,-dr/d,z*dy/d);
   if(h) {
    const i=(h-1)*segments+a,j=(h-1)*segments+(a+1)%segments;
    indices.push(i,i+segments,j,j,i+segments,j+segments);
   }
  }
 }
 return {node:0,topology:'triangles',pos:new Float32Array(pos),normal:new Float32Array(normal),indices:new Uint32Array(indices),material};
}
export function synthetic(){
 // This laboratory swatch is entirely procedural. No character, files or maps are embedded.
 const rnd=seeded(34719),N=18700,uv=new Float32Array(N*8),pos=new Float32Array(N*12),rgb=new Float32Array(N*12),idx=new Uint32Array(N*6);
 for(let i=0;i<N;i++){
  const v=rnd(),theta=Math.PI*2*rnd(),z=rnd(),h=1.24*v-.35;
  const r=.565*Math.pow(Math.max(.0001,1.-(v*1.34-.17)**2),.58);
  const rib=.92+.10*Math.sin(4.2*theta+.85*v)+.04*Math.cos(theta*9.2-v*6),radius=r*rib;
  const taper=.10+.16*rnd()+.19*Math.pow(v,.7),lean=.65+.41*Math.sin(theta*2.1+v*6)*Math.cos(v*3);
  const group=.5+.5*Math.sin(12.5*theta+v*9)*Math.sin(11*v-.4*theta);
  const baseColor=[mix(.26,.61,group),mix(.067,.32,group),mix(.020,.121,group)];
  for(let j=0;j<4;j++){
   const f=j/3,A=theta+(f*f)*(.18+.20*z)+Math.sin(f*6+i)*.010*f;
   const gap=taper*f*(.57+.47*Math.cos(theta*3)*v),vv=radius+gap;
   pos.set([Math.cos(A)*vv-.054*f*v,h+taper*f*lean+Math.sin(5*theta+v*15)*.020*f,Math.sin(A)*vv+.10*f*v],i*12+j*3);
   const bright=.61+.29*z+f*.23;rgb.set([baseColor[0]*bright,baseColor[1]*bright,baseColor[2]*bright],i*12+j*3);
   uv.set([theta/(2*Math.PI),1-v],i*8+j*2);
   if(j<3)idx.set([i*4+j,i*4+j+1],i*6+j*2);
  }
 }
 const track=(name,path,values)=>({name,duration:4,tracks:[{
  nid:0,path,inter:'LINEAR',dims:values[0].length,time:new Float32Array([0,1,2,3,4]),value:new Float32Array(values.flat())
 }]});
 const clips=[
  track('轻摆','rotation',[0,.13,0,-.13,0].map(a=>[0,0,Math.sin(a),Math.cos(a)])),
  track('起伏','translation',[0,.12,0,-.12,0].map(y=>[0,y,0]))
 ];
 return {nodes:[{t:[0,0,0],r:[0,0,0,1],s:[1,1,1],children:[]}],parents:new Int32Array([-1]),order:[0],images:[],skins:[],clips,warnings:[],
  materials:[mat([.096,.117,.132,1],.48,.24),mat([.510,.208,.075,1],.39,.32),mat([.29,.088,.038,1],.63),mat([1,.96,.85,1],.88)],
  primitives:[
    spindle([[-.94,.02],[-.94,.62],[-.90,.70],[-.85,.72],[-.75,.72],[-.70,.69],[-.66,.59],[-.46,.55],[-.37,.51],[-.34,.02]],96,0),
    spindle([[-.72,.687],[-.712,.713],[-.684,.719],[-.661,.672],[-.65,.662]],96,1),
    spindle([[-.44,.45],[-.35,.51],[-.27,.56],[-.11,.57],[.08,.54],[.28,.46],[.49,.34],[.69,.18],[.81,.005]],76,2),
    {node:0,topology:'lines',pos,uv,color:rgb,colorComponents:3,indices:idx,material:3}
  ]
 };
}
