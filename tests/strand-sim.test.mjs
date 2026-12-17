import test from 'node:test';
import assert from 'node:assert/strict';
import {createStrandSimulation,viewBrush} from '../src/strand-sim.mjs';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {bounds,framePose} from '../src/math.mjs';
import {makeFixture} from './fixture.mjs';
const line=(p,e)=>({topology:'lines',pos:new Float32Array(p),indices:new Uint32Array(e)});
const p0=[0,0,0,.55,.1,0,1.08,.18,0,1.58,.22,0];
const visual=[line(p0,[0,1,1,2,2,3])];
const flatten=x=>Array.from(x);
const len=(p,i,j)=>Math.hypot(p[3*j]-p[3*i],p[3*j+1]-p[3*i+1],p[3*j+2]-p[3*i+2]);
function stepped(sim,pose,opts,n=110){let r;for(let i=0;i<n;i++)r=sim.step(pose,1/60,opts);return r;}
test('a gravity swing moves free tips, pins roots and preserves actual segment lengths',()=>{
 const s=createStrandSimulation(visual), r=stepped(s,visual,{gravity:1.15});
 assert.equal(s.count,1);
 assert.deepEqual(flatten(r.posed[0].pos.slice(0,3)),[0,0,0]);
 assert.ok(r.posed[0].pos[10]<p0[10]-.15);
 for(let i=0;i<3;i++)assert.ok(Math.abs(len(r.posed[0].pos,i,i+1)-len(visual[0].pos,i,i+1))<2e-6);
 assert.deepEqual(flatten(visual[0].pos),flatten(new Float32Array(p0)));
});
test('root comes from source edge orientation not minimum vertex index',()=>{
 const items=[line(p0,[3,2,2,1,1,0])],s=createStrandSimulation(items);
 const r=stepped(s,items,{gravity:.85});
 assert.deepEqual(flatten(r.posed[0].pos.slice(9,12)),flatten(items[0].pos.slice(9,12)));
 assert.ok(r.posed[0].pos[1]<-.12);
});
test('localized mouse deflection leaves a distant root and free tip unchanged and decays to rest',()=>{
 const aa=[line([...p0,...p0.map((v,i)=>i%3===0?v+8:v)],[0,1,1,2,2,3,4,5,5,6,6,7])];
 const s=createStrandSimulation(aa);
 const brush={origin:[1.58,.23,0],right:[1,0,0],up:[0,1,0],force:[0,1,0],radius:.55};
 const r=stepped(s,aa,{gravity:0,brush},22);
 assert.ok(r.posed[0].pos[10]>.30);
 assert.deepEqual(flatten(r.posed[0].pos.slice(12,24)),flatten(aa[0].pos.slice(12,24)));
 const q=stepped(s,aa,{gravity:0},170);
 assert.ok(Math.abs(q.posed[0].pos[10]-aa[0].pos[10])<.001);
});
test('ambiguous loops and branched line components stay untouched',()=>{
 const xs=[line(p0,[0,1,1,2,2,0,2,3]),line(p0,[0,1,1,2,1,3])];
 const s=createStrandSimulation(xs);
 assert.equal(s.count,0);
 const r=s.step(xs,1/60,{gravity:2});
 assert.deepEqual(r.posed.map(o=>flatten(o.pos)),xs.map(o=>flatten(o.pos)));
});
test('budget rejects large inputs without allocation or changing positions',()=>{
 const s=createStrandSimulation(visual,{maxPoints:2});
 assert.equal(s.count,0);
 assert.equal(s.reason,'budget');
 assert.equal(s.step(visual,1/60,{gravity:2}).posed,visual);
});
test('real parsed animated GLB pins roots in their current skin pose before gravity',()=>{
 const m=parseGLB(makeFixture()), rp=poseScene(m,0,0), mp=poseScene(m,0,1);
 const i=mp.findIndex(p=>p.topology==='lines');assert.equal(i,1);
 assert.ok(Math.abs(mp[i].pos[7]-1.17)<1e-5);
 assert.ok(Math.abs(rp[i].pos[7]-.72)<1e-5);
 const s=createStrandSimulation(rp);
 stepped(s,rp,{gravity:1.9},76);
 const r=s.step(mp,1/60,{gravity:1.9});
 assert.deepEqual(flatten(r.posed[i].pos.slice(6,9)),flatten(mp[i].pos.slice(6,9)));
 assert.equal(r.posed[0],mp[0]);
 assert.ok(Math.abs(len(r.posed[i].pos,2,3)-len(mp[i].pos,2,3))<2e-6);
 assert.ok(r.maxTipOffset>.005);
 const d=s.step(mp,1/60,{gravity:1.9,diagnostics:true});
 assert.ok(Math.abs(d.rootPoseTravel-.45)<1e-6);
});
test('screen-space brush supports zero, gentle and strong input on a rotated camera',()=>{
 const e={x:200,y:200,dx:6,dy:0,width:400,height:400},state={angle:Math.PI/2,tilt:.1,zoom:1},bounds={center:[1.58,.22,0],radius:1};
 const brush=strength=>viewBrush({...e,strength},state,bounds);
 assert.equal(brush(0),null);
 assert.ok(brush(2).force[2]>brush(.5).force[2]*3);
 const tip=strength=>stepped(createStrandSimulation(visual),visual,{gravity:0,brush:brush(strength)},18).posed[0].pos[11];
 assert.ok(tip(2)>tip(.5)*2);
 assert.equal(tip(0),0);
});
test('animated pose buffer reuse preserves source, root, UV and segment count',()=>{
 const model=parseGLB(makeFixture({modify:doc=>{
  const [body,hair]=doc.meshes[0].primitives;
  hair.attributes.TEXCOORD_0=body.attributes.TEXCOORD_0;
  hair.mode=3;
  doc.animations.push({...doc.animations[0],name:'Second',channels:[{sampler:0,target:{node:0,path:'translation'}}]});
 }}));
 const rest=poseScene(model),sim=createStrandSimulation(rest),source=Array.from(model.primitives[1].pos);
 assert.equal(sim.count,1);assert.equal(sim.points,4);
 const first=poseScene(model,0,1,rest);
 assert.equal(first[1].pos,rest[1].pos);
 assert.equal(first[1].uv,model.primitives[1].uv);
 const r1=sim.step(first,1/60,{diagnostics:true});
 assert.equal(r1.rootPoseTravel,0);
 const second=poseScene(model,1,1,rest);
 const r2=sim.step(second,1/60,{diagnostics:true});
 assert.ok(Math.abs(r2.rootPoseTravel-.45)<1e-5);
 assert.ok(r2.segmentError<1e-5);
 assert.equal(r2.rootError,0);
 assert.equal(r2.posed[1].indices.length,6);
 assert.deepEqual(Array.from(model.primitives[1].pos),source);
});

test('all three influence sets contribute to the current skin pose',()=>{
 const weightSets=[{joint:0,weight:.25},{joint:1,weight:.25},{joint:1,weight:.5}];
 const model=parseGLB(makeFixture({weightSets}));
 const rest=poseScene(model),raised=poseScene(model,0,1);
 assert.ok(Math.abs(raised[0].pos[1]-rest[0].pos[1]-.45*.75)<1e-5);
 assert.throws(()=>parseGLB(makeFixture({weightSets,modify:j=>{delete j.meshes[0].primitives[0].attributes.WEIGHTS_1;}})),/WEIGHTS_1/);
 assert.throws(()=>parseGLB(makeFixture({weightSets:[...weightSets.slice(0,2),{joint:3,weight:.5}]})),/索引/);
});

test('opt-in tracking keeps small root motion and follows large offsets without changing scale',()=>{
 const b=bounds(visual),radius=b.radius;
 const moved=offset=>[line(p0.map((v,i)=>i%3===0?v+offset:v),[0,1,1,2,2,3])];
 const anchor=framePose(b,moved(-5));
 assert.ok(Math.abs(b.center[0]-(.79-5))<1e-5);
 framePose(b,moved(-4.99),anchor,true);
 assert.deepEqual(b.center,anchor);
 framePose(b,moved(3),anchor,true);
 assert.ok(Math.abs(b.center[0]-3.79)<.2);
 assert.equal(b.radius,radius);
 framePose(b,visual,anchor,true);
 assert.ok(Math.abs(b.center[0]-.79)<.2);
});
