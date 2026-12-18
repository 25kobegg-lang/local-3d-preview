// Inspect the two GLBs produced by check-strandlight-blender.py; no models are bundled.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {importLocal} from '../src/import.mjs';
import {decodeKtx2} from '../src/ktx-decode.mjs';

const folder=process.argv[2];
if(!folder) throw new Error('Pass the output folder of the Blender smoke test.');
for(const ext of ['png','ktx2']) {
  const name='synthetic-'+ext+'.glb';
  const data=await fs.readFile(path.join(folder,name));
  const {model}=await importLocal([new File([data],name)]);
  assert.equal(model.primitives.length,1);
  const prim=model.primitives[0];
  assert.equal(prim.pos.length,24);
  assert.equal(prim.uv.length,16);
  assert.equal(prim.indices.length,12);
  assert.equal(new Set(prim.uv.filter((_,i)=>i%2===0)).size,8);
  assert.equal(model.images.length,1); assert.equal(model.materials[prim.material].unlit,true);
  const im=model.images[0];
  assert.equal(im.mime,'image/'+ext);assert.equal(im.width,512);assert.equal(im.height,512);
  if (ext==='ktx2') {
    const out=await decodeKtx2(im);
    assert.equal(out.length,512*512*4);
  }
  console.log('Local import OK:',ext, '8 points, 6 line segments, one 512 texture.');
}
