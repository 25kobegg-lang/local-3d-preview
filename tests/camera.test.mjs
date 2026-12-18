import test from 'node:test';
import assert from 'node:assert/strict';
import {viewBrush,createStrandSimulation} from '../src/strand-sim.mjs';
import * as cameras from '../src/camera.mjs';
const {projection,fromOrbit,projectPoint,validateCamera}=cameras;

const front={type:'PERSP',position:[0,-5,0],rotation:[90,0,0],lens:50,sensorWidth:36,sensorHeight:24,
 fit:'AUTO',scale:3,near:.1,far:100,shiftX:0,shiftY:0};
const close=(a,b,delta=1e-6)=>assert.ok(Math.abs(a-b)<delta,a+' vs '+b);
test('Blender Z-up, -Z look direction and Euler roll convert to Y-up',()=>{
 const cam=projection(front,16/9);
 assert.deepEqual(cam.position,[0,0,5]);
 const [x,y,z]=projectPoint(cam,[.5,1,0]);
 close(x,.5/(5*.36));close(y,16/9/(5*.36));assert.ok(z>0&&z<1);
 const rolled=projection({...front,rotation:[90,90,0]},1);
 const [rx,ry]=projectPoint(rolled,[.5,0,0]);
 close(rx,0);close(ry,.5/(5*.36));
});
test('vertical AUTO uses sensor width; explicit VERTICAL uses sensor height',()=>{
 for(const type of ['PERSP','ORTHO']){
  const a=projection({...front,type},9/16),v=projection({...front,type,fit:'VERTICAL'},9/16);
  const y=projectPoint(a,[0,.5,0])[1];
  close(y,type==='PERSP'?.5/(5*.36):1/3);
  close(projectPoint(v,[0,.5,0])[1],type==='PERSP'?y*1.5:y);
  const shifted=projection({...front,type,shiftX:.1,shiftY:-.15},9/16);
  const [sx,sy]=projectPoint(shifted,[0,0,0]);
  close(sx,-.2*16/9);close(sy,.3);
 }
});
test('near and far planes map to WebGPU 0 and 1; out-of-range geometry is clipped',()=>{
 for(const type of ['PERSP','ORTHO']){
  const a=projection({...front,type},1);
  const at=d=>projectPoint(a,[0,0,5-d])[2];
  close(at(.1),0);close(at(100),1);
  assert.ok(at(.01)<0&&at(110)>1);
 }
});
test('capturing an orbit preserves framing, even with an offset center and portrait canvas',()=>{
 const b={center:[1,-.5,3],radius:1.8};
 for(const aspect of [16/9,.6])for(const angle of [0,.7,-1.51]){
  const state={angle,tilt:.16,zoom:1.2};
  const c=projection(fromOrbit(state,b,aspect),aspect);
  const [x,y,z]=projectPoint(c,b.center);close(x,0);close(y,0);assert.ok(z>0&&z<1);
  const v=projectPoint(c,b.center.map((p,i)=>p+c.right[i]));
  close(v[0],state.zoom/(b.radius*1.11*Math.max(1,aspect)));
  close(v[1],0);
 }
});
test('custom camera brush uses the same screen axes as the visible model',()=>{
 for(const type of ['PERSP','ORTHO']){
  const camera={...front,type,shiftX:.12,rotation:[90,90,0]};
  const at=projectPoint(projection(camera,1),[.75,.6,0]);
  const brush=viewBrush({x:200+200*at[0],y:200-200*at[1],dx:18,dy:0,width:400,height:400},
   {camera},{center:[0,0,0],radius:3});
  const posed=[{topology:'lines',indices:Uint32Array.of(0,1,2,3),pos:Float32Array.of(.65,.6,0,.75,.6,0,-.8,.6,0,-.7,.6,0)}];
  const sim=createStrandSimulation(posed);
  const r=sim.step(posed,.08,{brush,gravity:0});
  assert.ok(r.posed[0].pos[4]<.599,'horizontal stroke follows camera roll');
  assert.deepEqual(r.posed[0].pos.slice(6),posed[0].pos.slice(6));
 }
});

test('invalid camera values never produce a live projection',()=>{
 assert.equal(validateCamera(front),'');
 for(const bad of [{near:0},{far:.01},{lens:0},{position:[Infinity,1,2]},{scale:0},{rotation:[0,NaN,1]},{aspect:Infinity}])
  assert.ok(validateCamera({...front,...bad}));
});
test('a panned free viewport captures its actual framing and brushes the same world point',()=>{
 const bounds={center:[4,7,0],radius:2},state={angle:0,tilt:0,zoom:1,pan:[.5,-.25,0]};
 const c=projection(fromOrbit(state,bounds,2),2);
 close(projectPoint(c,[4.5,6.75,0])[0],0);
 close(projectPoint(c,[4.5,6.75,0])[1],0);
 const brush=viewBrush({x:200,y:100,dx:15,dy:0,width:400,height:200},state,bounds);
 assert.deepEqual(brush.origin,[4.5,6.75,0]);
});
test('pan preserves orientation, tracks pixels and scales with wheel magnification',()=>{
 assert.equal(typeof cameras.panOrbit,'function');
 const b={center:[0,0,0],radius:1},view={angle:0,tilt:0,zoom:1,pan:[0,0,0]};
 const moved=cameras.panOrbit(view,b,2,20,-10,200);
 close(moved[0],-.222);close(moved[1],-.111);close(moved[2],0);
 const closer=cameras.wheelZoom(1,-10,1,200);
 assert.ok(closer>1);
 close(closer,cameras.wheelZoom(1,-160,0,200));
 assert.ok(Math.abs(cameras.panOrbit({...view,zoom:closer},b,2,20,-10,200)[0])<.222);
 assert.deepEqual(view.pan,[0,0,0]);
});
test('the second view moves camera location in Blender coordinates without changing aim or frame',()=>{
 assert.equal(typeof cameras.moveCameraInView,'function');
 const bounds={center:[0,0,0],radius:1},stage={angle:0,tilt:0,zoom:1},frame={...front,aspect:3/2,lens:45};
 const moved=cameras.moveCameraInView(frame,stage,bounds,2,20,-10,200);
 close(moved.position[0],.222);close(moved.position[1],-5);close(moved.position[2],.111);
 assert.deepEqual(moved.rotation,front.rotation);
 assert.equal(moved.aspect,3/2);assert.equal(moved.lens,45);
 assert.notEqual(frame.position,moved.position);
 assert.deepEqual(front.position,[0,-5,0]);
});
test('custom frame uses the entered dimensions and rejects an incomplete or collapsed frame',()=>{
 assert.equal(typeof cameras.frameAspect,'function');
 assert.equal(cameras.frameAspect('CUSTOM',1200,800),1.5);
 assert.equal(cameras.frameAspect('9/16'),9/16);
 assert.equal(cameras.frameAspect('0'),0);
 for(const pair of [[0,800],[1200,NaN],[.5,800],[1,1200],[20000,800]]){
  assert.ok(Number.isNaN(cameras.frameAspect('CUSTOM',...pair)));
 }
});
test('wire guide shows the true frame aspect and the editor frames both camera and asset',()=>{
 assert.equal(typeof cameras.cameraGuide,'function');
 const bounds={center:[0,0,0],radius:1},guides=cameras.cameraGuide(front,1.5,bounds.radius);
 const [bl,br,tr]=guides[0];
 close((br[0]-bl[0])/(tr[1]-br[1]),1.5);
 const frame=cameras.editorBounds(front,bounds),distance=p=>Math.hypot(...p.map((x,i)=>x-frame.center[i]));
 assert.ok(distance([0,0,5])<frame.radius);
 assert.ok(distance(bounds.center)+bounds.radius<frame.radius);
});
