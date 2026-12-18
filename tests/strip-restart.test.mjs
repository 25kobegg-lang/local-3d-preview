import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFixture} from './fixture.mjs';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {importLocal} from '../src/import.mjs';

const strictError=/网格索引越界/;
const fixture=(mode,source,modify)=>makeFixture({animatedStrand:true,strip:{mode,source},modify});
const compat=bytes=>parseGLB(bytes,{allowStripRestart:true});
const data=[
 [Uint8Array,0xff],
 [Uint16Array,0xffff],
 [Uint32Array,0xffffffff]
];

test('local GLB expands two line strips with no connecting edge and preserves source UV, weights and animation',async()=>{
 for(const [Type,separator] of data){
  const bytes=fixture(3,Type.of(3,2,separator,1,0,separator));
  const strict=parseGLB(makeFixture({animatedStrand:true})).primitives[1];
  const snapshot=Buffer.from(bytes);
  assert.throws(()=>parseGLB(bytes),strictError);
  const {model}=await importLocal([new File([bytes],'Synthetic strip.glb')]);
  const strand=model.primitives[1];
  assert.deepEqual([...strand.indices],[3,2,1,0]);
  for(const key of ['node','material','skin','pos','uv','joints','weights'])assert.deepEqual(strand[key],strict[key],key);
  assert.equal(model.materials[strand.material].image,1);
  assert.ok(poseScene(model,0,1)[1].pos[1]>strand.pos[1]);
  assert.ok(model.warnings.some(s=>s.includes('分隔符')));
  assert.deepEqual(bytes,snapshot,'no write into the import');
 }
});

test('triangle strips restart their winding and do not bridge between runs',()=>{
 const {primitives}=compat(fixture(5,Uint32Array.of(0,1,2,0xffffffff,0,1,2,3)));
 assert.deepEqual([...primitives[0].indices],[0,1,2,0,1,2,2,1,3]);
});

test('non-markers and malformed or ambiguous runs remain rejected without starting partial imports',()=>{
 const sep=0xffff;
 for(const [mode,ix] of [
  [3,[0,1,sep,2,4]],[3,[0,1,sep,2]],[3,[0,1,sep]],[3,[sep,0,1,sep,2,3]],
  [3,[0,1,sep,sep,2,3]],[1,[0,1,sep,2]],[2,[0,1,sep,2,3]],
  [4,[0,1,2,sep,2,3]],[5,[0,1,sep,0,1,2]],[6,[0,1,2,sep,0,1,2]]]){
  assert.throws(()=>compat(fixture(mode,Uint16Array.from(ix))),strictError);
 }
});

test('restart compatibility does not guess an unreadable, interleaved or compressed index stream',()=>{
 const bytes=modifier=>fixture(3,Uint16Array.of(0,1,0xffff,2,3),j=>{
  const ix=j.meshes[0].primitives[1].indices,a=j.accessors[ix],v=j.bufferViews[a.bufferView];
  modifier(v,j);
 });
 assert.throws(()=>compat(bytes(v=>{v.byteStride=4;})),/访问器数据长度越界/);
 assert.throws(()=>compat(bytes(v=>{v.extensions={EXT_meshopt_compression:{}};})),strictError);
 assert.throws(()=>compat(bytes((_,j)=>{j.extensionsRequired=['KHR_draco_mesh_compression'];})),/未支持的必需扩展/);
});

test('regular strips still expand with the ordinary parser, without the compatibility note',()=>{
 const box=compat(fixture(5,Uint32Array.of(0,1,2,3)));
 assert.deepEqual([...box.primitives[0].indices],[0,1,2,2,1,3]);
 assert.ok(!box.warnings.some(s=>s.includes('分隔符')));
});
