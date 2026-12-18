import assert from 'node:assert/strict';
import test from 'node:test';
import {fovPair,lensForFov,projection,orbitView,editTransform,fromOrbit,freeCamera,chooseGesture,brushRadiusPx,initialOrbit,presets,guideXY} from '../src/camera.mjs';
const eps=(a,b,v=1e-7)=>assert.ok(Math.abs(a-b)<v,String(a)+' != '+String(b));
const b={center:[1,2,3],radius:2},s=initialOrbit();
const c={...fromOrbit(s,b,1.5),type:'PERSP',near:1e-6,far:1e5};
test('horizontal/vertical FOVs round-trip to same lens across Blender AUTO, width/height sensor fits and portrait/landscape frames',()=>{
 for(const aspect of [.55,1,1.8])for(const fit of ['AUTO','VERTICAL','HORIZONTAL'])for(const lens of [12,35,100]){
  const x={...c,lens,fit},v=fovPair(x,aspect);
  eps(lensForFov(x,aspect,'H',v.horizontal),lens);eps(lensForFov(x,aspect,'V',v.vertical),lens);
  eps(Math.tan(v.horizontal*Math.PI/360)/Math.tan(v.vertical*Math.PI/360),aspect);
 }
 assert.ok(Number.isNaN(lensForFov(c,1,'H',180)));
});
test('middle-mouse tools own navigation even in brush mode; brush requires explicit tool',()=>{
 for(const tool of ['orbit','brush','move']){assert.equal(chooseGesture(1,false,false,tool,true),'orbit');assert.equal(chooseGesture(1,true,false,tool,true),'pan');assert.equal(chooseGesture(1,false,true,tool,true),'zoom');}
 assert.equal(chooseGesture(0,true,false,'orbit',true),'orbit');assert.equal(chooseGesture(0,false,false,'brush',false),null);
 assert.equal(brushRadiusPx(500),80);
});
test('right/top/front keep model center at center; moving and rotating on a world axis preserve other transform',()=>{
 const f=orbitView({...s,angle:0,tilt:0},b,1.5);
 for(const [angle,tilt] of Object.values(presets)){const fr=orbitView({...s,angle,tilt},b,1.5);assert.deepEqual(guideXY(fr,b.center,300,200),[150,100]);}
 const shifted=editTransform(c,f,30,10,200,'move','X');
 assert.ok(shifted.position[0]>c.position[0]);assert.deepEqual(shifted.position.slice(1),c.position.slice(1));assert.deepEqual(shifted.rotation,c.rotation);
 const turn=editTransform(c,f,30,0,200,'rotate','Z');
 assert.deepEqual(turn.position,c.position);eps(turn.rotation[2]-c.rotation[2],.27*180/Math.PI,1e-5);
 const p=freeCamera({...s,perspective:true},b,1.5);assert.equal(p.type,'PERSP');assert.equal(freeCamera(s,b,1.5),null);
 const xy=guideXY(projection(p,1.5),b.center,300,200);eps(xy[0],150);eps(xy[1],100);
});
test('close depths collapse with conventional float NDC but remain distinct with reversed float Z',()=>{
 const near=1e-6,far=1e5;for(const d of [4,8,32]){const conventional=x=>Math.fround(far/(far-near)*(1-near/x));const reverse=x=>Math.fround(near*(far-x)/((far-near)*x));assert.equal(conventional(d),conventional(d+.002));assert.ok(reverse(d)>reverse(d+.002));}
});
