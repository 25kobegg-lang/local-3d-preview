import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFixture} from './fixture.mjs';
import {sample,rawKtx} from './ktx-fixtures.mjs';
import {parseGLB} from '../src/glb.mjs';
import {decodeKtx2} from '../src/ktx-decode.mjs';
import {readKtx2} from '../src/ktx-info.mjs';
import {importLocal} from '../src/import.mjs';

test('required KHR_texture_basisu, independently generated ETC1S and UASTC',async()=>{
 for(const f of ['etc1s','uastc','uastc-raw']){
  const model=parseGLB(makeFixture({texture:sample(f),basis:true}));
  const m=model.materials[0],im=model.images[m.image];
  assert.equal(m.image,1);
  assert.equal(m.fallbackImage,-1);
  assert.equal(im.mime,'image/ktx2');assert.equal(im.width,48);assert.equal(im.height,48);
  const rgba=await decodeKtx2(im),pixels=[0,47,47*48,48*48-1].map(i=>rgba.slice(i*4,i*4+4));
  assert.equal(rgba.length,48*48*4);assert.ok(pixels.every(p=>p[3]===255));
  assert.ok(pixels[0][2]>190&&pixels[0][0]<100);
  assert.ok(pixels[1][0]>210&&pixels[1][1]<100);
  assert.ok(pixels[2][1]>200&&pixels[2][0]<90);
  assert.ok(pixels[3][0]>185&&pixels[3][1]>150&&pixels[3][2]<80);
 }
});
test('direct KTX2 MIME sniff and plain RGBA8',async()=>{
 const model=parseGLB(makeFixture({texture:rawKtx(),mime:'application/octet-stream'}));
 assert.equal(model.images[0].mime,'image/ktx2');
 assert.deepEqual(Array.from(await decodeKtx2(model.images[0])),[230,45,62,255]);
 assert.ok(model.warnings.some(x=>x.includes('文件头')));
 const withUri=parseGLB(makeFixture({imageUri:'data:image/ktx2;base64,'+Buffer.from(sample('etc1s')).toString('base64')}));
 assert.equal(withUri.images[0].mime,'image/ktx2');
});
test('malformed KTX2 / KTX1 keeps standard geometry; PNG fallback used where provided',()=>{
 const bad=sample('etc1s');new DataView(bad.buffer).setUint32(80,0xffffffff,true);
 assert.throws(()=>readKtx2(bad),/KTX2/);
 const model=parseGLB(makeFixture({texture:bad,basis:true,backup:true}));
 assert.equal(model.materials[0].image,0);
 assert.equal(model.images[1],null);
 assert.equal(model.primitives.length,2);
 const invalid=rawKtx();invalid[5]=49;invalid[6]=49;
 const noBackup=parseGLB(makeFixture({texture:invalid,mime:'image/ktx'}));
 assert.equal(noBackup.primitives.length,2);assert.equal(noBackup.materials[0].image,-1);
 assert.ok(noBackup.warnings.some(x=>x.includes('不支持')));
 assert.throws(()=>parseGLB(makeFixture({extension:'UNKNOWN_REQUIRED_PRIVATE'})),/必需扩展/);
 assert.throws(()=>parseGLB(makeFixture({modify:j=>{j.meshes=[];delete j.nodes[2].mesh;}})),/读到骨架.*没有可显示/);
});
test('glTF external KTX2 from explicit local attachment; no remote fetch',async()=>{
 const glb=makeFixture(),jLen=glb.readUInt32LE(12),j=JSON.parse(glb.subarray(20,20+jLen)),parts=glb.subarray(28+jLen);
 j.buffers[0].uri='data.bin';
 j.images[0]={uri:'map.ktx2'};
 j.textures=[{extensions:{KHR_texture_basisu:{source:0}}}];
 j.extensionsRequired=['KHR_texture_basisu'];
 const files=()=>[new File([JSON.stringify(j)],'demo.gltf'),new File([parts],'data.bin'),new File([sample('uastc')],'map.ktx2')];
 const {model}=await importLocal(files());
 assert.equal(model.images[0].mime,'image/ktx2');assert.equal(model.primitives.length,2);
 j.images[0].uri='file:///example/map.ktx2';
 await assert.rejects(()=>importLocal(files()),/外部链接/);
});
