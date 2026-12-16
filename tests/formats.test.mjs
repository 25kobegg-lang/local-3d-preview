import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFixture, checker,asciiFBX} from './fixture.mjs';
import {importLocal} from '../src/import.mjs';
import {poseScene} from '../src/glb.mjs';
import {drawBatches,packBatch} from '../src/batches.mjs';
const file=(name,data)=>new File([data],name);
const glb=makeFixture();
const decode=()=>JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const bin=glb.subarray(28+glb.readUInt32LE(12));
test('local GLB/GLTF retain textured skinned animated lines; no remote reads',async()=>{
 const input=decode();input.buffers[0].uri='parts/one%20buffer.bin';input.images[0]={uri:'tex/check.png'};
 const files=()=>[file('demo.gltf',JSON.stringify(input)),file('one buffer.bin',bin),file('check.png',checker())];
 for(const f of [files(),[file('TEST.GLB',glb)],[file('extensionless',glb)]]){
  const {model}=await importLocal(f);
  assert.equal(model.primitives.length,2);assert.equal(model.images[0].width,4);
  assert.equal(model.skins.length,1);assert.equal(model.clips.length,1);
  assert.ok(Math.abs(poseScene(model,0,1)[1].pos[7]-1.17)<.0001);
 }
 await assert.rejects(importLocal(files().slice(0,2)),/一并选择/);
 input.images[0].uri='https://example.invalid/check.png';
 await assert.rejects(importLocal(files()),/外部/);
 input.images[0].uri='data:image/png;base64,'+checker().toString('base64');
 input.buffers[0].uri='data:application/octet-stream;base64,'+bin.toString('base64');
 assert.equal((await importLocal(files().slice(0,1))).model.images.length,1);
});
test('batch fragmented primitives by material, retaining hair weights and order',async()=>{
 const f=makeFixture({modify:j=>{j.meshes[0].primitives.push(...Array(2048).fill(j.meshes[0].primitives[1]));}});
 const {model}=await importLocal([file('many.glb',f)]);const posed=poseScene(model,0,1);
 const batches=drawBatches(posed);
 assert.equal(batches.length,2);
 const hair=packBatch(batches.find(b=>b.topology==='lines'),posed,model.materials);
 assert.equal(hair.vertices.length,14*2*2049);
 assert.ok(Math.abs(hair.vertices.at(-13)-1.17)<.0001);
});
test('OBJ and MTL local UV and color; source remains usable if texture is missing',async()=>{
 const input=file('part.obj','mtllib color.mtl\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl A\nf -4/1 -3/2 -2/3 -1/4\n');
 const mat=file('color.mtl','newmtl A\nKd 0.6 0.3 0.2\nmap_Kd nearby/check.png\n');
 const {model}=await importLocal([file('check.png',checker()),input,mat]);
 assert.equal(model.primitives[0].indices.length,6);
 assert.equal(model.primitives[0].uv[1],1);assert.equal(model.images.length,1);
 const m=model.materials[model.primitives[0].material];
 assert.equal(m.image,0);assert.ok(m.factor[0]>m.factor[2]);
 assert.ok((await importLocal([input,mat])).model.warnings.some(x=>x.includes('贴图')));
 await assert.rejects(importLocal([input,file('color.mtl','newmtl A\nmap_Kd https://example.invalid/check.png')]),/外部/);
});
test('ASCII STL preview, multiple primary files rejected',async()=>{
 const stl=file('face.stl','solid example\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid example\n');
 assert.equal((await importLocal([stl])).model.primitives[0].indices.length,3);
 await assert.rejects(importLocal([stl,file('scene.fbx','')]),/一个主模型/);
 await assert.rejects(importLocal([file('not.fbx','not an FBX')]),/FBX/);
});
test('ASCII FBX import respects geometry and rejects empty files',async()=>{
 const {model}=await importLocal([file('triangle.FBX',asciiFBX)]);
 assert.deepEqual(Array.from(model.primitives[0].pos),[-1,-1,0,1,-1,0,0,1,0]);
 assert.equal(model.primitives[0].indices.length,3);
 await assert.rejects(importLocal([file('bad.glb','')]),/文件为空/);
});
