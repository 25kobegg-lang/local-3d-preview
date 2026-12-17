import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {bounds,framePose} from '../src/math.mjs';
import {makeFixture} from './fixture.mjs';

for(const interpolation of ['LINEAR','STEP']){
 test('fixed framing ignores '+interpolation+' joint motion, even when seeking or looping',()=>{
  const model=parseGLB(makeFixture({animatedStrand:true,modify:d=>{
   d.animations[0].samplers[0].interpolation=interpolation;
  }}));
  const current=poseScene(model,0,0),view=bounds(current);
  const anchor=framePose(view,current,null,false),center=[...view.center],radius=view.radius;
  const y=current[0].pos[7];
  for(const t of [.99,1,1.6,2,0,1,.1]){
   const posed=poseScene(model,0,t,current);
   framePose(view,posed,anchor,false);
   assert.deepEqual(view.center,center,'camera moved at '+t+' s');
   assert.equal(view.radius,radius);
   const factor=interpolation==='STEP'?(t>=1&&t<2?1:0):1-Math.abs(t-1);
   assert.ok(Math.abs(posed[0].pos[7]-y-.45*factor)<1e-5,'preserve authored motion');
  }
 });
}

test('turning follow off restores the initial clip frame instead of accumulating offset',()=>{
 const from=x=>[{pos:Float32Array.of(x,0,0,x+1,1,1)}];
 const view=bounds(from(0)),anchor=framePose(view,from(-3),null,false);
 const initial=[...view.center];
 framePose(view,from(2),anchor,true);
 assert.ok(view.center[0]>2);
 framePose(view,from(2),anchor,false);
 assert.deepEqual(view.center,initial);
});

test('line-only skinning matches full normal-aware skinning for sparse and dense weights',()=>{
 for(const influences of [0,1,2,4,8,12]){
  const m=parseGLB(makeFixture({weightSets:Array.from({length:Math.max(1,Math.ceil(influences/4))},()=>({joint:0,weight:1}))}));
  const strand=m.primitives[1];
  for(const [g,group] of [strand,...(strand.extra??[])].entries()){
   for(let i=0;i<group.weights.length;i++){
    group.joints[i]=(i+Math.floor(i/4))%2;
    group.weights[i]=(g*4+i%4)<influences ? .1+(i%4)/8 : 0;
   }
  }
  m.primitives.push({...strand,normal:new Float32Array(strand.pos.length)});
  for(const t of [0,.5,1,2]){
   const [,simple,normal]=poseScene(m,0,t);
   assert.deepEqual(simple.pos,normal.pos);
  }
 }
});
