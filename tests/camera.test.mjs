import test from 'node:test';
import assert from 'node:assert/strict';
import {viewBrush,createStrandSimulation} from '../src/strand-sim.mjs';
import {projection,fromOrbit,projectPoint,validateCamera} from '../src/camera.mjs';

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
 for(const bad of [{near:0},{far:.01},{lens:0},{position:[Infinity,1,2]},{scale:0},{rotation:[0,NaN,1]}])
  assert.ok(validateCamera({...front,...bad}));
});
