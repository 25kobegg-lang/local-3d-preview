import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGLB} from '../src/glb.mjs';
import {decodeKtx2} from '../src/ktx-decode.mjs';
import {makeFixture} from './fixture.mjs';
import {ktx1} from './ktx1-fixtures.mjs';
const parse=(texture)=>parseGLB(makeFixture({texture,mime:'image/ktx'}));
test('KTX1 ETC2 decodes offline even without WebGL2 hardware',async()=>{
 const image=parse(ktx1({w:4,h:4,type:0,fmt:0,gl:0x9275,base:0x1907,payload:Array(8).fill(0)})).images[0];
 const rgba=await decodeKtx2(image);assert.equal(rgba.length,64);assert.deepEqual([...rgba.slice(0,4)],[2,2,2,255]);
});
test('KTX1 ASTC void-extent color decodes offline with preserved channels',async()=>{
 const image=parse(ktx1({w:4,h:4,type:0,fmt:0,gl:0x93d0,base:0x1908,payload:[252,253,255,255,255,255,255,255,255,255,0,0,0,0,255,255]})).images[0];
 const rgba=await decodeKtx2(image);assert.equal(rgba.length,64);assert.deepEqual([...rgba.slice(0,4)],[255,0,0,255]);
});
test('standard texture transform uses the explicitly chosen UV set and applies its offset/scale/rotation',()=>{
 const m=parseGLB(makeFixture({modify:j=>{
  const a=j.meshes[0].primitives[0].attributes;a.TEXCOORD_1=a.TEXCOORD_0;delete a.TEXCOORD_0;
  j.materials[0].pbrMetallicRoughness.baseColorTexture.extensions={KHR_texture_transform:{texCoord:1,offset:[.25,.1],scale:[.5,.5],rotation:Math.PI/2}};
  j.extensionsUsed=['KHR_texture_transform'];j.extensionsRequired=['KHR_texture_transform'];
 }}));
 assert.equal(m.materials[0].image,0);assert.equal(m.materials[0].texCoord,1);
 assert.ok(Math.abs(m.primitives[0].uv[0]+.25)<1e-6);
 assert.ok(Math.abs(m.primitives[0].uv[1]-.1)<1e-6);
});
test('static component-named tracks are kept as data but excluded from the action picker; moving named components remain',()=>{
 const m=parseGLB(makeFixture({motion:true,modify:j=>{
  const n=j.nodes[2].name;
  j.animations.at(-1).name=n;j.animations.at(-1).channels[0].target.node=2;
  // same component name but actual moving track remains a selectable action
  j.animations[0].name=n;j.animations[0].channels[0].target.node=2;
 }}));
 assert.equal(m.clips.length,6);
 assert.deepEqual(m.actionClipIndices,[0,1,2,3,4]);
 assert.equal(m.clips[5].staticComponent,true);
});


test('anonymous binding report distinguishes missing UV from failed image decoding without names or texture bytes',async()=>{
 const {describeImport}=await import('../src/glb.mjs');
 const m=parseGLB(makeFixture({animatedStrand:true,modify:j=>{delete j.meshes[0].primitives[1].attributes.TEXCOORD_0;j.meshes[0].name='PRIVATE_MODEL_NAME';}}));
 const r=describeImport(m,[{index:0,status:'decoded'},{index:1,status:'failed'}]);
 assert.equal(r.materials[0].triangleUV,1);assert.equal(r.materials[0].imageStatus,'decoded');
 assert.equal(r.materials[1].lineNoUV,1);assert.equal(r.materials[1].imageStatus,'failed');
 assert.ok(!JSON.stringify(r).includes('PRIVATE_MODEL_NAME'));
 assert.ok(!JSON.stringify(r).includes('Synthetic lift'));
});
