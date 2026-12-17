import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {createStrandSimulation,createMotionTimeline as timeline} from '../src/strand-sim.mjs';
import {makeFixture} from './fixture.mjs';

const m=parseGLB(makeFixture({animatedStrand:true,motion:true}));
const clip=name=>m.clips.findIndex(c=>c.name===name),i=1;
const translate=clip('Translate strand'),rotate=clip('Rotate strand'),step=clip('Discrete strand'),seam=clip('Open seam'),still=clip('Stationary strand');
const tip=(p,axis)=>p[i].pos[9+axis],time=1/60;

function play(index,{end=.45,fps=60,strength=1}={}){
 const pose=poseScene(m,index,0),s=createStrandSimulation(pose);
 const motion=timeline(m,index),dt=1/fps;
 let previous=0,r=s.step(pose,dt,{gravity:0,motionStrength:strength});
 for(let k=1;k<=Math.round(end*fps);k++){
  const t=k*dt,next=t%m.clips[index].duration;
  poseScene(m,index,next,pose);
  r=s.step(pose,dt,{gravity:0,motionStrength:strength,motionDt:dt,resetMotion:motion.cut(previous,next,t>=m.clips[index].duration&&next<previous),diagnostics:true});
  previous=next;
 }
 return {s,pose,r};
}
test('playback alone bends a translated strand and keeps root, segment lengths and original UV',()=>{
 const {pose,r}=play(translate),source=m.primitives[i];
 assert.ok(r.motionBend>.025,'missing passive inertia');
 assert.ok(tip(r.posed,1)<tip(pose,1)-.025,'hair should lag a rising body');
 assert.equal(r.rootError,0);assert.ok(r.segmentError<2e-6);
 assert.equal(r.posed[i].uv,source.uv);assert.equal(r.posed[i].indices,source.indices);
 assert.deepEqual(r.posed[i].pos.slice(0,3),pose[i].pos.slice(0,3));
 assert.deepEqual(play(translate,{strength:0}).r.posed[i].pos,pose[i].pos);
});
test('rotation drives tips without requiring motion of the first hair point',()=>{
 const r=play(rotate),baseline=poseScene(m,rotate,0);
 assert.ok(r.r.motionBend>.03);
 assert.ok(r.r.maxTipOffset>.018);
 assert.equal(r.r.rootError,0);assert.ok(r.r.segmentError<2e-6);
 // A root at the rotation pivot must stay pinned yet show tip motion.
 const indices=new Uint32Array([0,1,1,2,2,3]);
 const base={topology:'lines',pos:new Float32Array([0,0,0,.22,0,0,.44,0,0,.66,0,0]),indices};
 const s=createStrandSimulation([base]);
 let result;
 for(let k=0;k<30;k++){
  const a=.8*k*time,p=base.pos.map((v,j)=>j%3===0?v*Math.cos(a):j%3===1?base.pos[j-1]*Math.sin(a):0);
  result=s.step([{...base,pos:p}],time,{gravity:0,motionDt:k?time:0,diagnostics:true});
 }
 assert.equal(result.rootPoseTravel,0);assert.ok(result.maxTipOffset>.02);
 assert.ok(tip(r.pose,1)>tip(baseline,1)+.04);
});
test('motion time is frame independent; braking after a pause settles without changing the pose',()=>{
 const rs=[30,60,120].map(fps=>play(translate,{fps,end:.4}));
 const values=rs.map(({pose,r})=>tip(pose,1)-tip(r.posed,1));
 assert.ok(Math.max(...values)-Math.min(...values)<.005,JSON.stringify(values));
 const {s,pose,r}=rs[1];
 const a=r.maxTipOffset;assert.ok(a>.025&&r.active);
 let r2;for(let k=0;k<100;k++)r2=s.step(pose,time,{gravity:0,diagnostics:true});
 assert.ok(r2.maxTipOffset<.0001);
 assert.ok(!r2.active);
});
test('dragging the timeline and resetting between actions does not create a hair kick',()=>{
 const {s,pose}=play(translate);poseScene(m,rotate,1.1,pose);
 const r=s.step(pose,time,{gravity:0,resetMotion:true,motionDt:time,diagnostics:true});
 assert.deepEqual(r.posed[i].pos,pose[i].pos);
 const r2=s.step(pose,time,{gravity:0,motionDt:time});
 assert.deepEqual(r2.posed[i].pos,pose[i].pos);
});
test('STEP jumps and unmatched loop ends are reset; matching loops and quaternion sign flips are continuous',()=>{
 const a=timeline(m,step),b=timeline(m,seam),c=timeline(m,translate),d=timeline(m,still);
 assert.ok(a.animated&&b.animated);
 assert.equal(a.cut(.48,.5,false),true);
 assert.equal(a.cut(.98,1.02,false),false);
 assert.equal(a.cut(1.99,.01,true),true);
 assert.equal(a.cut(1.4,.55,true),true,'tiny clips can cross a seam in one frame');
 assert.equal(b.cut(1.99,.01,true),true);
 assert.equal(c.cut(1.99,.01,true),false);
 assert.equal(d.cut(1.99,.01,true),false);
 for(const index of [step,seam]){
  const {r}=play(index,{end:2});
  assert.equal(r.rootError,0);assert.ok(r.maxTipOffset<.00001);
  assert.ok(play(index,{end:2.016}).r.maxTipOffset<.01);
 }
 assert.ok(play(translate,{end:2.016}).r.maxTipOffset>.012,'matched loop lost the previous swing');
});
test('no applicable hair animation should not claim motion and static tracks must stay unforced',()=>{
 const disjoint={...m,clips:[{...m.clips[step],tracks:m.clips[step].tracks.map(t=>({...t,nid:99}))}]};
 const c=timeline(disjoint,0);
 assert.equal(c.animated,false);assert.equal(c.cut(.49,.51,false),false);
 const {pose,r}=play(still);
 assert.equal(r.motionBend,0);assert.deepEqual(r.posed[i].pos,pose[i].pos);
});
