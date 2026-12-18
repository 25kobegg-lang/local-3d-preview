import test from 'node:test';
import assert from 'node:assert/strict';
import {importLocal} from '../src/import.mjs';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {decodeKtx2} from '../src/ktx-decode.mjs';
import {makeFixture} from './fixture.mjs';
import {ktx1,pairFixture} from './ktx1-fixtures.mjs';
const load=async bytes=>(await importLocal([new File([bytes],'fixture.glb')])).model;
const model=b=>parseGLB(makeFixture({texture:b,mime:'image/ktx'}));

test('KTX1 RGB row padding, big endian and explicit orientation preserve original pixels',async()=>{
 for(const little of [true,false]){
 const im=model(ktx1({w:1,h:2,gl:0x8c41,fmt:0x1907,little,orientation:'S=r,T=u',payload:[255,0,0,87,0,255,0,98]})).images[0];
 assert.equal(im?.mime,'image/ktx');assert.deepEqual([...await decodeKtx2(im)],[0,255,0,255,255,0,0,255]);
 }
});
test('KTX1 reports unsupported payload vs malformed; body scene remains usable',()=>{
 const astcHdr=ktx1({w:4,h:4,gl:0x9999,type:0,fmt:0,base:0x1908,payload:Array(16).fill(0)});
 const absent=model(astcHdr);assert.equal(absent.images[0],null);assert.ok(absent.warnings.some(w=>/KTX1.*0x9999/i.test(w)));
 const broken=model(ktx1({levels:2}));assert.equal(broken.images[0],null);assert.ok(broken.warnings.some(w=>/KTX1.*(数据|长度|损坏)/.test(w)));
 assert.ok(absent.primitives.length&&broken.primitives.length);
});
test('compressed KTX1 headers distinguish ASTC, ETC2 and BC3 formats and validate block sizes',()=>{
 for(const [gl,n,base] of [[0x93b0,16,0x1908],[0x9274,8,0x1907],[0x83f3,16,0x1908]]){
  const args={w:4,h:4,gl,fmt:0,type:0,base};
  const ok=model(ktx1({...args,payload:Array(n).fill(0)})).images[0];assert.equal(ok?.ktx?.gl,gl);
  assert.equal(model(ktx1({...args,payload:Array(n+4).fill(0)})).images[0],null);
 }
});
test('local preview reconstructs two demonstrably collapsed four-point strips with original UVs, rig and single emissive texture',async()=>{
 const bytes=pairFixture({emissive:true}),backup=Buffer.from(bytes);
 const m=await load(bytes),line=m.primitives[1];
 assert.equal(line.topology,'lines');assert.equal(line.pos.length,24);
 assert.deepEqual([...line.indices],[0,1,1,2,2,3,4,5,5,6,6,7]);
 assert.equal(line.uv.length,16);assert.deepEqual([...line.uv].slice(0,4),[Math.fround(.1),0,Math.fround(.1),Math.fround(1/3)]);
 assert.equal(line.joints.length,32);assert.equal(line.weights.length,32);
 assert.equal(poseScene(m,0,.5)[1].pos.length,24);
 assert.equal(m.materials[line.material].image,0);assert.equal(m.images[0]?.mime,'image/ktx');
 assert.ok(m.warnings.some(s=>s.includes('四点')));assert.deepEqual(bytes,backup);
 assert.throws(()=>parseGLB(bytes),/索引越界/);
});
test('positive-width ribbons, differing edge UVs and unknown extensions are not silently collapsed; absent UV never invented',async()=>{
 for(const opt of [{separate:true},{splitUV:true},{unknown:true}]){
  const m=await load(pairFixture(opt));assert.equal(m.primitives[1].topology,'triangles');
 }
 const m=await load(pairFixture({missingUV:true}));assert.equal(m.primitives[1].uv,null);assert.ok(m.warnings.some(s=>s.includes('UV')));
});
test('respect the selected UV set; do not substitute UV0 when a material requests missing UV1',async()=>{
 const tex=(present)=>makeFixture({animatedStrand:true,modify:j=>{
  const a=j.meshes[0].primitives[1].attributes;j.materials[1].pbrMetallicRoughness.baseColorTexture.texCoord=1;
  if(present){a.TEXCOORD_1=a.TEXCOORD_0;delete a.TEXCOORD_0;}
 }});
 assert.ok((await load(tex(true))).primitives[1].uv);
 assert.equal((await load(tex(false))).primitives[1].uv,null);
});