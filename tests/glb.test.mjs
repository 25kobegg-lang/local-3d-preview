import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseGLB, poseScene, MAX_BYTES} from '../src/glb.mjs';
import {makeFixture} from './fixture.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5, ''+a+' != '+b);
test('embedded PNG/material, indexed triangles, standard colored and weighted lines',()=>{
 const doc=parseGLB(makeFixture());
 assert.equal(doc.primitives.length,2); assert.equal(doc.primitives[0].topology,'triangles');
 assert.equal(doc.primitives[1].topology,'lines'); assert.equal(doc.primitives[1].indices.length,4);
 assert.equal(doc.images.length,1); assert.equal(doc.images[0].mime,'image/png'); assert.deepEqual(Array.from(doc.images[0].bytes.slice(0,4)),[137,80,78,71]);
 assert.equal(doc.materials[0].image,0);assert.equal(doc.skins.length,1);assert.equal(doc.clips[0].duration,2);
 near(doc.primitives[0].weights[0],1);
});
test('skin respects weights and moves selected vertices and standard line endpoints',()=>{
 const asset=parseGLB(makeFixture()),a=poseScene(asset,-1,0),b=poseScene(asset,0,1);
 near(a[0].pos[1],b[0].pos[1]);near(b[0].pos[7]-a[0].pos[7],.45);
 near(a[1].pos[1],b[1].pos[1]);near(b[1].pos[7]-a[1].pos[7],.45);
});
test('interpolation and reset are from the real animated pose',()=>{
 const a=parseGLB(makeFixture()),rest=poseScene(a,-1,0),half=poseScene(a,0,.5),again=poseScene(a,0,2);
 near(half[0].pos[7]-rest[0].pos[7],.225);near(again[0].pos[7],rest[0].pos[7]);
});
test('hard rejects external resource links without loading them',()=>{
 assert.throws(()=>parseGLB(makeFixture({imageUri:'https://example.invalid/blocked.png'})),/外部|链接/);
 assert.throws(()=>parseGLB(makeFixture({bufferUri:'another.bin'})),/外部|链接/);
});
test('invalid header, chunk and accessor lengths fail explicitly',()=>{
 const f=makeFixture();assert.throws(()=>parseGLB(f.subarray(1)),/GLB/);
 const c=Buffer.from(f);c.writeUInt32LE(0xfffffff0,12);assert.throws(()=>parseGLB(c),/块|chunk/i);
 assert.throws(()=>parseGLB(makeFixture({badAccessor:true})),/越界|长度/);assert.ok(MAX_BYTES>10*1024*1024);
});
test('unknown mandatory extensions reject instead of silently dropping a mesh',()=>{
 assert.throws(()=>parseGLB(makeFixture({extension:'VENDOR_unknown_required'})),/未支持|扩展/);
});
test('unsupported custom metadata stays inactive and generates a clear note',()=>{
 const doc=parseGLB(makeFixture({custom:true}));assert.ok(doc.warnings.some(x=>x.includes('自定义')));
});

test('large scenes now identify exact collection limits and retain animated hair',()=>{
 const doc=parseGLB(makeFixture({modify:j=>{
  j.nodes.push(...Array.from({length:4050},()=>({})));
  j.nodes[0].children = Array.from({length:4051},(_,i)=>i===0?1:i+2);
  const p=j.meshes[0].primitives; p.push(...Array(1800).fill(p[1]));
  j.accessors.push(...Array(8100).fill({}));
  j.bufferViews.push(...Array(8100).fill({}));
  j.textures.push(...Array(130).fill({source:0}));
 }}));
 assert.equal(doc.nodes.length,4053);
 assert.equal(doc.primitives.length,1802);
 const f=poseScene(doc,0,1);
 near(f.at(-1).pos[7],.72+.45);
});
test('invalid collections give exact path, count and cause, not a generic or path-bearing error',()=>{
 const parse=modify=>()=>parseGLB(makeFixture({modify}));
 assert.throws(parse(j=>{j.nodes[1].children='sensitive-value';}),e=>/nodes\[1\]\.children.*数组/.test(e.message)&&!e.message.includes('sensitive-value'));
 assert.throws(parse(j=>{j.animations[0].channels={};}),/animations\[0\]\.channels.*数组/);
 assert.throws(parse(j=>{j.nodes=Array(65537).fill({});}),/nodes.*65537.*65536/);
 assert.throws(parse(j=>{j.buffers.push({byteLength:5});}),/buffers.*2.*1/);
 assert.throws(parse(j=>{j.meshes[0].primitives={};}),/meshes\[0\]\.primitives.*数组/);
});
