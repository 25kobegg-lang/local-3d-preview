import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {makeFixture} from './fixture.mjs';
import {parseGLB} from '../src/glb.mjs';

const html=fs.readFileSync(new URL('../diagnostics.html', import.meta.url),'utf8');
const source=html.split('<script>')[1].split('const select=document.querySelector')[0];
const inspect=vm.runInNewContext(source+'\nsummarize;', {TextDecoder, Uint8Array, DataView, atob});
const read=bytes=>inspect(Uint8Array.from(bytes).buffer);
const fixture=options=>read(makeFixture(options)).report;
const index=options=>fixture(options).索引核验;
const patch=(bytes,view,offset,values)=>{
 const jsonEnd=20+bytes.readUInt32LE(12);
 const j=JSON.parse(bytes.subarray(20,jsonEnd).toString());
 const start=jsonEnd+8+(j.bufferViews[view].byteOffset??0)+offset;
 Buffer.from(values.buffer,values.byteOffset,values.byteLength).copy(bytes,start);
 return bytes;
};

test('active scene: three ordinary primitives, first offending element and true worst (not declared max)',()=>{
 const b=makeFixture({modify:j=>{
  j.meshes[0].primitives.push(j.meshes[0].primitives[0]);
  j.accessors[8].max=[3];
 }});
 patch(b,8,0,new Uint8Array([0,4,2,19]));
 assert.throws(()=>parseGLB(b),/网格索引越界/);
 const {report:r,hints}=read(b), d=r.索引核验;
 assert.equal(r.含标准POSITION图元,3);assert.equal(r.Draco图元,0);assert.equal(r.Meshopt缓冲视图,0);
 assert.equal(d.结论,'越界');
 assert.equal(d.默认场景.图元,3);assert.equal(d.默认场景.越界图元,1);
 assert.equal(d.默认场景.越界索引,2);
 const bad=d.默认场景.首个越界;
 assert.equal(bad.网格,0);assert.equal(bad.图元,1);assert.equal(bad.顶点数,4);
 assert.equal(bad.最大合法索引,3);assert.equal(bad.位宽,8);
 assert.equal(bad.首个越界.位置,1);assert.equal(bad.首个越界.值,4);
 assert.equal(bad.实际最大,19);assert.equal(bad.最大索引位置,3);
 assert.equal(bad.声明范围不符,true);
 assert.match(hints[0],/网格 0.*图元 1.*4.*19/);
});

test('off-scene indices do not masquerade as the active scene error; handle no scene fallback',()=>{
 const f=()=>{
  const b=makeFixture({modify:j=>{
   j.meshes.push({primitives:[j.meshes[0].primitives.pop()]});
   j.nodes.push({mesh:1});j.scenes.unshift({nodes:[3]});j.scene=1;
  }});
  return patch(b,8,0,new Uint8Array([0,8,1,9]));
 };
 const b=f(),r=read(b).report;assert.doesNotThrow(()=>parseGLB(b));
 assert.equal(r.默认场景编号,1);
 assert.equal(r.索引核验.结论,'未发现越界');
 assert.equal(r.索引核验.默认场景.越界图元,0);
 assert.equal(r.索引核验.场景外.越界图元,1);
 assert.equal(index({modify:j=>{delete j.scenes;delete j.scene;}}).默认场景.图元,2);
});

test('8/16/32-bit unsigned values, little-endian offsets and legal upper bound; no truncation',()=>{
 const b=makeFixture({modify:j=>{
  j.accessors[7].count=3;j.accessors[7].byteOffset=6;
  j.accessors[8]={bufferView:6,componentType:5125,type:'SCALAR',count:4,byteOffset:4};
 }});
 patch(b,6,4,new Uint32Array([0,1,3,4294967294]));
 const rows=read(b).report.索引核验.明细;
 const tri=rows.find(r=>r.图元===0),line=rows.find(r=>r.图元===1);
 assert.equal(tri.位宽,16);assert.equal(tri.实际最大,3);assert.equal(tri.越界个数,0);
 assert.equal(line.位宽,32);assert.equal(line.实际最大,4294967294);
 assert.equal(line.最大索引位置,3);assert.equal(line.越界个数,1);
 assert.equal(index({}).明细[1].位宽,8);
});

test('sparse indices: replace bad base data and support zero base; invalid or repeated selectors fail closed',()=>{
 const build=({base=true,selectors=[1,3],values=[1,3]}={})=>{
  const b=makeFixture({modify:j=>{
   if(!base)delete j.accessors[8].bufferView;
   j.accessors[8].sparse={count:2,indices:{bufferView:1,componentType:5123,byteOffset:2},values:{bufferView:2,byteOffset:1}};
  }});
  patch(b,8,0,new Uint8Array([0,20,2,22]));
  patch(b,1,2,new Uint16Array(selectors));patch(b,2,1,new Uint8Array(values));
  return read(b).report.索引核验;
 };
 assert.equal(build().结论,'未发现越界');
 const bad=build({base:false,values:[1,7]});
 assert.equal(bad.默认场景.首个越界.首个越界.位置,3);assert.equal(bad.默认场景.首个越界.实际最大,7);
 for(const selectors of [[3,3],[2,1],[1,4]])assert.equal(build({selectors}).结论,'结构异常');
});

test('implicit indices, interleaved positions, texture and skin, sampled 4-point line topology',()=>{
 const r=fixture({animatedStrand:true,modify:j=>{
  j.meshes[0].primitives[0].mode=5;delete j.meshes[0].primitives[0].indices;
  j.bufferViews[0].byteStride=12;
 }});
 assert.equal(r.索引核验.结论,'未发现越界');assert.equal(r.索引核验.默认场景.顺序索引图元,1);
 assert.equal(r.线段与毛发.开放链,1);assert.equal(r.线段与毛发.四点链,1);
 assert.equal(r.线段与毛发.有首套UV,1);assert.equal(r.线段与毛发.有底色纹理,1);
 assert.equal(r.动画统计.位移通道,2);assert.equal(r.蒙皮统计.关节引用,2);
 assert.equal(r.可达网格图元模式.独立线,1);
});

test('bad offsets, missing views, normalized indices and invalid element counts are not clean',()=>{
 for(const edit of [
  j=>{j.accessors[7].byteOffset=-1;},j=>{j.accessors[8].bufferView=1234;},
  j=>{j.accessors[0].count=5;},j=>{j.accessors[7].normalized=true;},
  j=>{j.accessors[7].type='VEC2';},j=>{j.accessors[7].count=5;},
  j=>{j.bufferViews[8].byteLength=3;},j=>{j.accessors[7].componentType=5126;},
  j=>{j.scene=91;},j=>{j.nodes[1].children=[0];}
 ]){
  const d=index({modify:edit});assert.equal(d.结论,'结构异常');
 }
});

test('compressed/external/oversize accessors are explicitly unverified, not decoded as raw values',()=>{
 for(const modify of [
  j=>{j.meshes[0].primitives[1].extensions={KHR_draco_mesh_compression:{}};},
  j=>{j.bufferViews[8].extensions={EXT_meshopt_compression:{}};},
  j=>{j.bufferViews[0].extensions={KHR_meshopt_compression:{}};},
  j=>{j.buffers[0].uri='local.bin';},
  j=>{j.accessors[8].count=12000002;delete j.accessors[8].bufferView;}
 ]){
  const d=index({modify});assert.equal(d.结论,'未完整核验');assert.ok(d.默认场景.未核验图元>0);
 }
});

test('anonymous UI and report: unknown strings and unsafe object keys cannot escape or leak',()=>{
 const secret='NOT_FOR_REPORT';
 const b=makeFixture({modify:j=>{
  j.extensionsRequired=[secret];j.meshes[0].name=secret;
  j.images.push({uri:'file:///'+secret});j.nodes[0].name=secret;
  j.animations[0].channels[0].target.path=secret;j.animations[0].samplers[0].interpolation=secret;
  j.animations[0].name=secret;j.materials[0].name=secret;
  j.meshes[0].primitives[0].attributes[secret]=1;
  j.meshes[0].primitives[0].indices=secret;j.accessors[8].max=[secret];
  j.bufferViews[0].extensions={[secret]:{id:secret}};
 }});
 assert.doesNotMatch(JSON.stringify(read(b)),/NOT_FOR_REPORT|file:|Synthetic/);
 assert.doesNotMatch(source,/innerHTML|\.name\b/);
});

test('details are capped but a late out-of-range primitive is still diagnosed',()=>{
 const b=makeFixture({modify:j=>{
  const [tri,line]=j.meshes[0].primitives;
  j.meshes[0].primitives=[...Array(300).fill(tri),line];
 }});
 patch(b,8,0,new Uint8Array([0,90,2,3]));
 const d=read(b).report.索引核验;
 assert.equal(d.默认场景.图元,301);
 assert.ok(d.明细.length<=128 && d.省略明细>0);
 assert.equal(d.默认场景.首个越界.图元,300);
});

test('visible line without TEXCOORD_0: leading hint explains missing coordinates, not a missing image',()=>{
 const b=makeFixture({animatedStrand:true,modify:j=>{
  const a=j.meshes[0].primitives[1].attributes;
  a.TEXCOORD_1=a.TEXCOORD_0;delete a.TEXCOORD_0;
 }});
 assert.ok(parseGLB(b).primitives.some(p=>p.topology==='lines'&&!p.uv));
 const {report:r,hints}=read(b);
 assert.equal(r.索引核验.结论,'未发现越界');assert.equal(r.线段与毛发.缺少首套UV,1);
 assert.equal(r.线段与毛发.仅有其他UV,1);assert.equal(r.线段与毛发.首套UV不匹配,0);
 assert.equal(r.线段与毛发.有底色纹理,1);assert.match(hints[0],/可显示线网格，但没有逐点 UV，贴图不能定位.*TEXCOORD_0.*不代表.*图片/);
});
test('UV coverage distinguishes incorrect count, type, invalid storage, and unsupported streams',()=>{
 for(const edit of [
  (a,j)=>j.accessors[a.TEXCOORD_0].count++,
  (a,j)=>j.accessors[a.TEXCOORD_0].type='VEC3',
  (a,j)=>j.accessors[a.TEXCOORD_0].byteOffset=64,
  a=>a.TEXCOORD_0=999
 ]){
  const r=fixture({animatedStrand:true,modify:j=>edit(j.meshes[0].primitives[1].attributes,j)});
  assert.equal(r.线段与毛发.缺少首套UV,0);assert.equal(r.线段与毛发.有首套UV,0);
  assert.equal(r.线段与毛发.首套UV不匹配,1);
  assert.equal(r.索引核验.结论,'未发现越界');
 }
 const r=fixture({animatedStrand:true,modify:j=>{
  const i=j.meshes[0].primitives[1].attributes.TEXCOORD_0;
  j.bufferViews[j.accessors[i].bufferView].extensions={EXT_meshopt_compression:{}};
 }});
 assert.equal(r.线段与毛发.首套UV未核验,1);
 assert.equal(r.线段与毛发.有首套UV,0);
});
