// Positions and Euler angles in the inspector use Blender world coordinates.
// glTF's standard Y-up export maps Blender (X, Y, Z) to (X, Z, -Y).
const toWorld=([x,y,z])=>[x,z,-y];
const toBlender=([x,y,z])=>[x,-z,y];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const radians=Math.PI/180;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const finite=(x,fallback)=>Number.isFinite(x)?x:fallback;
const validAspect=a=>Number.isFinite(a)&&a>=.05&&a<=20;

export function frameAspect(ratio,width,height){
 if(ratio==='0')return 0;
 if(ratio!=='CUSTOM')[width,height]=ratio.split('/').map(Number);
 if(![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=16384))return NaN;
 const a=width/height;
 return validAspect(a)?a:NaN;
}

export function validateCamera(c){
 if(!['ORTHO','PERSP'].includes(c.type)||!['AUTO','HORIZONTAL','VERTICAL'].includes(c.fit))return '请选择相机类型和适配轴。';
 if(c.aspect!==undefined&&c.aspect!==0&&!validAspect(c.aspect))return '画幅宽、高须为 1 至 16384 的整数，宽高比在 1:20 至 20:1 之间。';
 if(![c.position,c.rotation].every(v=>v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8)))return '位置与旋转需要填写有效数字。';
 if(![c.lens,c.sensorWidth,c.sensorHeight,c.scale,c.near,c.far].every(x=>Number.isFinite(x)&&x>0&&x<=1e9))return '焦距、传感器、正交尺寸、裁切距离都应大于零。';
 if(![c.shiftX,c.shiftY].every(x=>Number.isFinite(x)&&Math.abs(x)<=100))return '镜头偏移需在 −100 到 100 之间。';
 if(Math.fround(c.near)>=Math.fround(c.far))return '远裁切必须大于近裁切。';
 if(Math.min(c.lens,c.sensorWidth,c.sensorHeight,c.scale,c.near)<1e-6)return '最小可用参数为 0.000001。';
 return '';
}

// Square pixels. Blender AUTO chooses the fitting axis from frame dimensions,
// but the *physical* sensor dimension is width unless VERTICAL was explicit.
export function projection(c,aspect){
 const [x,y,z]=c.rotation.map(a=>a*radians);
 const cx=Math.cos(x),sx=Math.sin(x),cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z);
 // Columns of Rz * Ry * Rx. The camera looks along local -Z, with +Y up.
 const right=toWorld([cz*cy,sz*cy,-sy]);
 const up=toWorld([cz*sy*sx-sz*cx,sz*sy*sx+cz*cx,cy*sx]);
 const back=toWorld([cz*sy*cx+sz*sx,sz*sy*cx-cz*sx,cy*cx]);
 const sensor=c.fit==='VERTICAL'?c.sensorHeight:c.sensorWidth;
 const horizontal=c.fit==='HORIZONTAL'||(c.fit==='AUTO'&&aspect>=1);
 const perspective=c.type==='PERSP',half=.5*(perspective?sensor/c.lens:c.scale);
 const halfY=horizontal?half/aspect:half,halfX=halfY*aspect;
 const {near,far}=c;
 return {position:toWorld(c.position),right,up,back,perspective,halfX,halfY,
  shift:[c.shiftX*2*half,c.shiftY*2*half],near,far,
  depthFactor:(perspective?far:1)/(far-near)};
}

// CPU diagnostics use canonical near=0/far=1; the GPU stores reversed float Z.
export function projectPoint(p,point){
 const v=point.map((x,i)=>x-p.position[i]),d=-dot(v,p.back),w=p.perspective?d:1;
 return [(dot(v,p.right)/w-p.shift[0])/p.halfX,(dot(v,p.up)/w-p.shift[1])/p.halfY,
  (d-p.near)*p.depthFactor/w];
}

// Shared by drawing, panning, brushing, and orbit-to-camera capture.
export function orbitView(state,bounds,aspect){
 const angle=finite(state.angle,0),tilt=finite(state.tilt,0);
 const ca=Math.cos(angle),sa=Math.sin(angle),ct=Math.cos(tilt),st=Math.sin(tilt);
 const position=bounds.center.map((x,i)=>x+(state.pan?.[i]??0));
 const halfY=bounds.radius*1.11/Math.min(1,aspect)/Math.max(.1,finite(state.zoom,1));
 return {position,right:[ca,0,sa],up:[sa*st,ct,-ca*st],back:[-sa*ct,st,ca*ct],halfX:halfY*aspect,halfY};
}
export function wheelZoom(zoom,delta,mode=0,cssHeight=1){
 const pixels=delta*(mode===1?16:mode===2?cssHeight:1);
 return clamp(zoom*Math.exp(-clamp(finite(pixels,0),-800,800)*.001),.18,8);
}
function viewTranslation(frame,dx,dy,cssHeight){
 const gain=cssHeight>0?2*frame.halfY/cssHeight:0;
 return frame.right.map((x,i)=>(x*dx-frame.up[i]*dy)*gain);
}
export function panOrbit(state,bounds,aspect,dx,dy,cssHeight){
 return viewTranslation(orbitView(state,bounds,aspect),dx,dy,cssHeight)
  .map((x,i)=>(state.pan?.[i]??0)-x);
}
export function moveCameraInView(camera,stage,bounds,aspect,dx,dy,cssHeight){
 const delta=viewTranslation(orbitView(stage,bounds,aspect),dx,dy,cssHeight);
 return {...camera,position:toBlender(toWorld(camera.position).map((x,i)=>x+delta[i]))};
}

export function fromOrbit(state,bounds,aspect){
 const {angle,tilt}=state,{radius}=bounds;
 const {position,back,halfX,halfY}=orbitView(state,bounds,aspect);
 const scale=2*Math.max(halfX,halfY);
 // Start at an equivalent perspective distance if the user switches lens type.
 const distance=Math.max(2*radius,scale*50/36);
 return {type:'ORTHO',position:toBlender(position.map((v,i)=>v+distance*back[i])),
  rotation:[90-tilt/radians,0,-angle/radians],lens:50,fit:'AUTO',sensorWidth:36,sensorHeight:24,
  scale,shiftX:0,shiftY:0,near:Math.min(.1,Math.max(1e-6,radius*.01)),
  far:Math.max(100,distance+radius*10)};
}

export function editorBounds(camera,bounds){
 const {center,radius}=bounds,offset=toWorld(camera.position).map((x,i)=>x-center[i]),distance=Math.hypot(...offset);
 if(distance<=radius)return {center:[...center],radius:radius*1.2};
 const reach=(distance-radius)/2;
 return {center:center.map((v,i)=>v+offset[i]*reach/distance),radius:(radius+reach)*1.2};
}

// A short, correctly proportioned composition guide, not a far-plane marker.
export function cameraGuide(camera,aspect,radius){
 const p=projection(camera,aspect),depth=clamp(radius*.88,p.near,p.far);
 function corners(d){
  const w=p.perspective?d:1;
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>p.position.map((o,i)=>
   o-p.back[i]*d+p.right[i]*(x*p.halfX+p.shift[0])*w+p.up[i]*(y*p.halfY+p.shift[1])*w));
 }
 const end=corners(depth),start=p.perspective?Array(4).fill(p.position):corners(0);
 return [[...end,end[0]],...end.map((point,i)=>[start[i],point]),...(p.perspective?[]:[[...start,start[0]]])];
}

export function fovPair(c,aspect){
 const p=projection({...c,type:'PERSP'},aspect);
 return {horizontal:2*Math.atan(p.halfX)/radians,vertical:2*Math.atan(p.halfY)/radians};
}
export function lensForFov(c,aspect,axis,degrees){
 if(!Number.isFinite(degrees)||degrees<=0||degrees>=180)return NaN;
 const p=projection({...c,type:'PERSP',lens:1},aspect);
 return (axis==='V'?p.halfY:p.halfX)/Math.tan(.5*degrees*radians);
}
// Screen-sized brush with the same angular/orthographic footprint as viewBrush.
export const brushRadiusPx=height=>height*.16;
export const chooseGesture=(button,shift,ctrl,tool,canBrush)=>button===1?
 (shift?'pan':ctrl?'zoom':'orbit'):button===0?(tool==='brush'?(canBrush?'brush':null):tool):null;
export const initialOrbit=()=>({angle:.26,tilt:.12,zoom:1,pan:[0,0,0]});
export const presets={front:[0,0],side:[-Math.PI/2,0],top:[0,Math.PI/2],left:[-Math.PI/4,0],right:[Math.PI/4,0]};
export function freeCamera(s,b,a){
 if(!s.perspective)return null;
 const c=fromOrbit(s,b,a),v=orbitView(s,b,a);
 // Match target-plane framing, even on zoom. Only one physical 50mm camera.
 const dist=Math.max(c.near*2,c.scale*c.lens/c.sensorWidth);
 return {...c,type:'PERSP',position:toBlender(v.position.map((x,i)=>x+dist*v.back[i]))};
}
export function editTransform(c,frame,dx,dy,height,mode,axis='SCREEN',anchor=null){
 if(!(height>0))return c;
 const w=toWorld(c.position),eyeRay=w.map((x,i)=>x-frame.position[i]);
 const depth=frame.perspective?Math.max(frame.near,-dot(eyeRay,frame.back)):1;
 const gain=2*frame.halfY*depth/height;
 if(mode==='move'){
  const v=frame.right.map((x,i)=>(dx*x-dy*frame.up[i])*gain);
  if(axis==='SCREEN')return {...c,position:toBlender(w.map((x,i)=>x+v[i]))};
  const i='XYZ'.indexOf(axis);if(i<0)return c;
  const a=toWorld([+(i===0),+(i===1),+(i===2)]),ax=dot(a,frame.right),ay=-dot(a,frame.up);
  const len=ax*ax+ay*ay,dist=gain*(len>.035?(dx*ax+dy*ay)/len:dx-dy);
  const p=[...c.position];p[i]+=dist;return {...c,position:p};
 }
 // Rotate about a world axis or the viewport's viewing axis; compose
 // orientation matrices instead of adding unrelated Euler components.
 const basis=projection(c,1),v=axis==='SCREEN'?frame.back:toWorld('XYZ'.split('').map(k=>+(k===axis)));
 const rad=(anchor??(dx-dy)*.009),cs=Math.cos(rad),sn=Math.sin(rad);
 const rot=x=>{const k=dot(x,v)*(1-cs);return x.map((o,i)=>o*cs+v[i]*k+(v[(i+1)%3]*x[(i+2)%3]-v[(i+2)%3]*x[(i+1)%3])*sn)};
 const [r,u,bk]=[basis.right,basis.up,basis.back].map(x=>toBlender(rot(x)));
 const ry=Math.asin(clamp(-r[2],-1,1)),cy=Math.cos(ry);
 const rx=Math.abs(cy)>1e-7?Math.atan2(u[2],bk[2]):0;
 const rz=Math.abs(cy)>1e-7?Math.atan2(r[1],r[0]):Math.atan2(-u[0],u[1]);
 return {...c,rotation:[rx/radians,ry/radians,rz/radians]};
}
export function guideXY(frame,q,width,height){
 const v=q.map((n,i)=>n-frame.position[i]),d=-dot(v,frame.back);
 if(frame.near!==undefined&&(d<frame.near||d>frame.far))return null;
 const w=frame.perspective?d:1,s=frame.shift??[0,0];
 return [(1+(dot(v,frame.right)/w-s[0])/frame.halfX)*width/2,(1-(dot(v,frame.up)/w-s[1])/frame.halfY)*height/2];
}
