import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {makeFixture} from './fixture.mjs';
import {sample} from './ktx-fixtures.mjs';

const html=fs.readFileSync(new URL('../diagnostics.html',import.meta.url),'utf8');
const s=html.split('<script>')[1].split('</script>')[0];
const digest='sha256-'+createHash('sha256').update(s).digest('base64');
const sandbox={TextDecoder,Uint8Array,DataView,atob};
const analyze=vm.runInNewContext(s.split('const select=document.querySelector')[0]+'\nsummarize;',sandbox);
const run=opt=>analyze(Uint8Array.from(makeFixture(opt)).buffer);
test('direct-file diagnostics CSP hash and server CSP match; no fetch or storage calls',()=>{
 assert.ok(html.includes("'"+digest+"'")&&html.includes("connect-src 'none'"));
 const server=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.ok(server.includes("'"+digest+"'")&&server.includes("connect-src 'none'"));
 assert.ok(!/\b(?:fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage)\b/.test(s));
});
test('aggregate report only: KTX2, existing mesh, plausible skin-only are distinct',()=>{
 const built=run({texture:sample('etc1s'),basis:true,modify:j=>{
  j.nodes[0].name='NOT_FOR_OUTPUT';
  j.extensionsUsed.push('PRIVATE_VENDOR_EXTENSION');
  j.images.push({uri:'file:///PRIVATE/location.png'});
 }});
 const text=JSON.stringify(built);
 assert.ok(!/NOT_FOR_OUTPUT|PRIVATE|location\.png/.test(text));
 assert.equal(built.report.图像文件头.KTX2,1);
 assert.equal(built.report.默认场景可达网格节点,1);
 assert.equal(built.report.含标准POSITION图元,2);
 assert.equal(built.report.未识别扩展数,1);
 const noMesh=run({modify:j=>{j.meshes=[];delete j.nodes[2].mesh;}});
 assert.equal(noMesh.report.网格,0);assert.equal(noMesh.report.蒙皮,1);
 assert.ok(noMesh.hints.some(x=>x.includes('改贴图不能恢复')));
 const hiddenMesh=run({modify:j=>{j.scenes[0].nodes=[0];}});
 assert.equal(hiddenMesh.report.网格,1);
 assert.equal(hiddenMesh.report.默认场景可达网格节点,0);
});
