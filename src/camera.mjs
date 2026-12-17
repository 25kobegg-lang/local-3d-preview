// Positions and Euler angles in the inspector use Blender world coordinates.
// glTF's standard Y-up export maps Blender (X, Y, Z) to (X, Z, -Y).
const toWorld=([x,y,z])=>[x,z,-y];
const toBlender=([x,y,z])=>[x,-z,y];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const radians=Math.PI/180;

export function validateCamera(c){
 if(!['ORTHO','PERSP'].includes(c.type)||!['AUTO','HORIZONTAL','VERTICAL'].includes(c.fit))return '请选择相机类型和适配轴。';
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

// WebGPU clip volume: x/y in [-1, 1], z in [0, 1]. Use for CPU diagnostics.
export function projectPoint(p,point){
 const v=point.map((x,i)=>x-p.position[i]),d=-dot(v,p.back),w=p.perspective?d:1;
 return [(dot(v,p.right)/w-p.shift[0])/p.halfX,(dot(v,p.up)/w-p.shift[1])/p.halfY,
  (d-p.near)*p.depthFactor/w];
}

export function fromOrbit(state,bounds,aspect){
 const {angle,tilt,zoom}=state,{center,radius}=bounds;
 const back=[-Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),Math.cos(angle)*Math.cos(tilt)];
 const scale=2.22*radius*Math.max(aspect,1/aspect)/zoom;
 // Start at an equivalent perspective distance if the user switches lens type.
 const distance=Math.max(2*radius,scale*50/36);
 return {type:'ORTHO',position:toBlender(center.map((v,i)=>v+distance*back[i])),
  rotation:[90-tilt/radians,0,-angle/radians],lens:50,fit:'AUTO',sensorWidth:36,sensorHeight:24,
  scale,shiftX:0,shiftY:0,near:Math.min(.1,Math.max(1e-6,radius*.01)),
  far:Math.max(100,distance+radius*10)};
}
