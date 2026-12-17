import test from 'node:test';
import assert from 'node:assert/strict';
import {drawBatches} from '../src/batches.mjs';
import {lineBuffers, linePositions, readLinePNG} from '../src/line-texture.mjs';
import {checker,makeFixture} from './fixture.mjs';
import {parseGLB,poseScene} from '../src/glb.mjs';
import {synthetic} from '../src/demo.mjs';

test('separate sampling for lines with different maps; positions alone change during animation',()=>{
 const scene=parseGLB(makeFixture({modify:doc=>{
  const [body,hair]=doc.meshes[0].primitives;
  hair.attributes.TEXCOORD_0=body.attributes.TEXCOORD_0;
  hair.material=0;
 }}));
 const [m,h]=poseScene(scene),items=[m,h,h,{...h,material:1},{...h,uv:null}];
 const groups=drawBatches(items).filter(b=>b.topology==='lines');
 assert.equal(groups.length,3);
 const a=lineBuffers(groups[0],items,scene.materials);
 assert.deepEqual([...a.indices],[0,1,2,3,4,5,6,7]);
 assert.deepEqual([...a.attributes.slice(4,6)],[0,1]);
 assert.equal(a.attributes.length,8*6);
 assert.deepEqual([...a.positions],[...h.pos,...h.pos]);
 const posed=poseScene(scene,0,1)[1];
 const moving=linePositions(groups[0],[m,h,posed],a.positions);
 assert.equal(moving,a.positions);assert.deepEqual([...moving],[...h.pos,...posed.pos]);
 assert.equal(linePositions(groups[1],items),items[3].pos);
 assert.equal(lineBuffers(groups[2],items,scene.materials).hasUV,false);
});
test('local replacement rejects invalid or oversized PNG before GPU upload',async()=>{
 const good=await readLinePNG(new Blob([checker()]));
 assert.deepEqual([good.width,good.height,good.mime],[4,4,'image/png']);
 await assert.rejects(readLinePNG(new Blob(['invalid'])),/PNG/);
 const huge=checker();huge.writeUInt32BE(4097,16);
 await assert.rejects(readLinePNG(new Blob([huge])),/4096/);
 await assert.rejects(readLinePNG({size:32*1024*1024}),/MiB/);
});
test('the local swatch contains two genuinely different animation tracks and UV lines',()=>{
 const scene=synthetic(),first=poseScene(scene,0,1),second=poseScene(scene,1,1);
 assert.equal(scene.clips.length,2);assert.notEqual(scene.clips[0].name,scene.clips[1].name);
 assert.notDeepEqual([...first.at(-1).pos.slice(0,3)],[...second.at(-1).pos.slice(0,3)]);
 assert.equal(first.at(-1).uv.length/2,first.at(-1).pos.length/3);
});
