import {checkDepth} from './check-depth.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDynamics } from './check-dynamics.mjs';
import {ktx1,pairFixture} from '../tests/ktx1-fixtures.mjs';
import { sample } from '../tests/ktx-fixtures.mjs';
import { makeFixture, checker, asciiFBX, asciiOBJ, asciiSTL } from '../tests/fixture.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const artifacts=path.resolve(process.env.FIBERBENCH_QA_OUT??path.join(root,'artifacts'));
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'fiberbench-qacase-'));
const pickPort=()=>new Promise((resolve,reject)=>{const s=net.createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
async function chooseBrowser(){
 const dirs=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean);
 const candidates=[process.env.BROWSER_BIN,...dirs.flatMap(d=>[['Google','Chrome','Application','chrome.exe'],['Microsoft','Edge','Application','msedge.exe']].map(q=>path.join(d,...q))),'/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
 for(const f of candidates){try{await fs.access(f);return f;}catch{}}
 throw Error('Set BROWSER_BIN to a Chromium-family browser executable.');
}
const profile=path.join(temp,'profile');
const chrome=await chooseBrowser(),port=await pickPort(),origin='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['server.mjs',String(port)],{cwd:root,windowsHide:true,stdio:'ignore'});
const browser=spawn(chrome,['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--disable-default-apps','--hide-scrollbars','--remote-debugging-port=0','--window-size=1480,955','--force-device-scale-factor=1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try {
 await fs.mkdir(artifacts,{recursive:true});
 const imported=path.join(temp,'fresh-synthetic-weights.glb'),invalid=path.join(temp,'external-link-rejection.glb');
 await fs.writeFile(imported,makeFixture());await fs.writeFile(invalid,makeFixture({imageUri:'https://example.invalid/not-fetched.png'}));
 let devPort,page;
 for(let k=0;k<125;k++){try{devPort=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];if(devPort)break;}catch{}await wait(80);}
 assert.ok(devPort,'Chrome debugging port');
 const t=(await (await fetch('http://127.0.0.1:'+devPort+'/json/list')).json()).find(v=>v.type==='page');
 assert.ok(t);
 ws=new WebSocket(t.webSocketDebuggerUrl);
 await new Promise((yes,no)=>{ws.addEventListener('open',yes,{once:true});ws.addEventListener('error',no,{once:true});});
 let num=0;const promises=new Map(),requests=[],blocked=[],exceptions=[],pickers=[];
 ws.addEventListener('message',e=>{
  const r=JSON.parse(e.data);
  if(r.id){const p=promises.get(r.id);promises.delete(r.id);if(p)r.error?p.reject(Error(r.error.message)):p.resolve(r.result);}
  if(r.method==='Fetch.requestPaused'){const q=r.params,filename=new URL(q.request.url).pathname.split('/').at(-1);fs.readFile(path.join(process.env.FIBERBENCH_BASELINE_SHADER_DIR,filename)).then(body=>ask('Fetch.fulfillRequest',{requestId:q.requestId,responseCode:200,responseHeaders:[{name:'content-type',value:'text/javascript; charset=utf-8'}],body:body.toString('base64')}));}
  if(r.method==='Network.requestWillBeSent')requests.push({id:r.params.requestId,url:r.params.request.url});
  if(r.method==='Network.loadingFailed')blocked.push({id:r.params.requestId,why:r.params.blockedReason,err:r.params.errorText});
  if(r.method==='Page.fileChooserOpened')pickers.push(r.params.mode);
  if(r.method==='Runtime.exceptionThrown')exceptions.push(r.params.exceptionDetails.text);
 });
 const ask=(method,params={})=>new Promise((resolve,reject)=>{const id=++num;promises.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const js=async (expression,userGesture=false)=>{const x=await ask('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture});if(x.exceptionDetails)throw Error(x.exceptionDetails.exception?.description||x.exceptionDetails.text);return x.result.value;};
 await ask('Runtime.enable');await ask('Network.enable');await ask('Page.enable');await ask('DOM.enable');
 for(let i=0;i<60;i++){try{page=await fetch(origin+'/');if(page.ok)break;}catch{}await wait(50);}
 assert.ok(page?.ok);
 assert.match(page.headers.get('content-security-policy'),/connect-src 'none'/);
 assert.match(page.headers.get('cache-control'),/no-store/);
 assert.equal((await fetch(origin+'/',{method:'POST',body:'non-sensitive QA data'})).status,405);
 assert.equal((await fetch(origin+'/tests/fixture.mjs')).status,404);
 assert.equal((await fetch(origin+'/src/%2e%2e/tests/fixture.mjs')).status,404);
 if(process.env.FIBERBENCH_BASELINE_SHADER_DIR&&process.env.FIBERBENCH_DEPTH_ONLY)await ask('Fetch.enable',{patterns:['render','shaders'].map(n=>({urlPattern:origin+'/src/'+n+'.mjs',requestStage:'Request'}))});
 await ask('Page.navigate',{url:origin+'/'});
 let ready;
 for(let k=0;k<150;k++){ready=await js("({gpu:document.querySelector('#gpu')?.textContent,error:document.querySelector('#error')?.textContent,source:document.querySelector('#source-name')?.textContent})");if(ready?.error||ready?.gpu?.includes('WebGPU /'))break;await wait(80);}
 if(ready?.error)throw Error('Browser preview: '+ready.error);
 assert.equal(ready.source,'尚未加载');
 assert.ok(await js("document.querySelector('#view').hidden&&!document.querySelector('#empty').hidden"));
 await ask('Page.setInterceptFileChooserDialog',{enabled:true});
 for(const trigger of ['empty','drop','browse'])await js("document.getElementById('"+trigger+"').click()",true);
 await wait(100);
 assert.deepEqual(pickers,['selectMultiple','selectMultiple','selectMultiple']);
 await js("document.querySelector('#demo').click()");
 await wait(360);
 assert.match(await js("document.querySelector('#source-name').textContent"),/SABLE/);
 const adapter=await js("(()=>{const el=document.querySelector('#gpu');return {...el.dataset}})()");
 if(process.env.FIBERBENCH_QA_SOFTWARE!=='1')assert.equal(adapter.fallback,'false','requires actual GPU for this QA run');
 const shot=async(name,onlyCanvas=false)=>{
  let clip;
  if(onlyCanvas)await js("document.documentElement.classList.add('qa-pixels')");
  if(onlyCanvas)clip=await js("(()=>{const b=document.querySelector('canvas').getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,scale:1}})()");
  const {data}=await ask('Page.captureScreenshot',{format:'png',fromSurface:true,...(clip?{clip}:{})});
  if(onlyCanvas)await js("document.documentElement.classList.remove('qa-pixels')");
  if(name)await fs.writeFile(path.join(artifacts,name),Buffer.from(data,'base64'));
  return data;
 };
 await shot('Fiberbench_Synthetic_Workbench.png');
 const frame=()=>js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
 const input=(id,value,type='input')=>js("(()=>{const e=document.getElementById('"+id+"');e.value='"+value+"';e.dispatchEvent(new Event('"+type+"',{bubbles:true}))})()");
 const click=id=>js("document.getElementById('"+id+"').click()",true);
 if(process.env.FIBERBENCH_DEPTH_ONLY){const baseline=!!process.env.FIBERBENCH_BASELINE_SHADER_DIR;const rows=await checkDepth({js,frame,click,set:input,shot,wait,baseline});const proof={baseline,adapter,rows};await fs.writeFile(path.join(artifacts,baseline?'Depth_Before.json':'Depth_After.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));await ask('Browser.close').catch(()=>{});}
 else {
 const base=await shot(null,true);
 await click('hair-replace');await wait(50);
 assert.equal(pickers[3],'selectSingle');
 await ask('Page.setInterceptFileChooserDialog',{enabled:false});
 assert.deepEqual(await js("Array.from(document.querySelector('#clip').options,o=>o.textContent)"),['轻摆','起伏']);
 await input('time',1);await frame();const sway=await shot(null,true);
 await input('clip',1,'change');await input('time',1);await frame();const bob=await shot(null,true);
 assert.ok(sway!==base&&sway!==bob&&bob!==base,'synthetic action poses');
 await input('clip',0,'change');await frame();
 // All width presets and the light slider must change the rendered image.
 const presets=new Set();
 for(let i=0;i<5;i++){
  await js("document.querySelectorAll('[data-width]')["+i+"].click()");await frame();
  presets.add(await shot(null,true));
 }
 assert.equal(presets.size,5);
 await js("document.querySelectorAll('[data-width]')[2].click()");
 await input('light',.35);await frame();
 assert.ok(base!==await shot(null,true),'light slider');
 await input('light',1);await frame();
 const center=await js("(()=>{const r=document.querySelector('#view').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()");
 const mouse=(type,dx=0)=>ask('Input.dispatchMouseEvent',{type,x:center.x+dx,y:center.y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
 await mouse('mousePressed');await mouse('mouseMoved',58);await mouse('mouseReleased',58);await frame();
 const rotated=await shot(null,true);assert.ok(rotated!==base,'drag rotates');
 await ask('Input.dispatchMouseEvent',{type:'mouseWheel',...center,deltaX:0,deltaY:-125});await frame();
 assert.ok(rotated!==await shot(null,true),'wheel zooms');
 await click('reset-view');await frame();
 {const reset=await shot(null,true);if(reset!==base){await fs.writeFile(path.join(artifacts,'qa-before.png'),Buffer.from(base,'base64'));await fs.writeFile(path.join(artifacts,'qa-reset.png'),Buffer.from(reset,'base64'));}assert.ok(base===reset,'reset restores initial camera');}
 await click('sim-enable');await frame();
 assert.equal(await js("document.querySelector('#sim-info').dataset.chainCount"),'18700');
 await shot('Fiberbench_Synthetic_Dynamics.png');
 await ask('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:temp});
 await click('shot');
 const pngPath=path.join(temp,'fiberbench-preview.png');
 let exported;
 for(let k=0;k<80;k++){
  try{exported=await fs.readFile(pngPath);if(exported.length>24)break;}catch{}
  await wait(50);
 }
 assert.equal(exported?.readUInt32BE(0),0x89504e47);
 const exportSize=[exported.readUInt32BE(16),exported.readUInt32BE(20)];
 assert.deepEqual(exportSize,await js("Array.from(document.querySelectorAll('#view')).flatMap(v=>[v.width,v.height])"));
 await click('sim-enable');await frame();
 await click('out-add');await click('split-view');await frame();await shot('Fiberbench_Synthetic_Dual_View.png');await click('merge-views');await click('out-delete');await click('reset-view');await frame();
 const controls={pickers,exportSize,presets:presets.size,light:true,drag:true,zoom:true,reset:true,demoActions:true};

 await js("(()=>{const el=document.querySelector('#width');el.value='1.63';el.dispatchEvent(new Event('input'));})()");await wait(150);
 const widthChanged=base!==(await shot(null,true));assert.ok(widthChanged);
 await js("document.querySelector('#left').click()");
 await wait(160);const left=await shot(null,true);const leftChanged=left!==base;assert.ok(leftChanged);
 await js("document.querySelector('#right').click()");
 await wait(160);const right=await shot(null,true);assert.notEqual(left,right);
 await js("document.querySelector('#spin').click()");
 await wait(300);const orbitChanged=right!==(await shot(null,true));assert.ok(orbitChanged);
 await js("document.querySelector('#clear').click()");
 assert.ok(await js("document.querySelector('#view').hidden&&!document.querySelector('#empty').hidden&&document.querySelector('#view').width===2"));
 const rootNode=(await ask('DOM.getDocument')).root.nodeId;
 const file=(await ask('DOM.querySelector',{nodeId:rootNode,selector:'#file'})).nodeId;
 await ask('DOM.setFileInputFiles',{nodeId:file,files:[imported]});
 let stats;
 for(let k=0;k<100;k++){
  stats=await js("(()=>{const q=id=>document.querySelector(id).textContent;return{n:q('#source-name'),t:q('#tri-count'),l:q('#line-count'),i:q('#tex-count'),s:q('#skin-count'),e:q('#error'),visible:!document.querySelector('#timeline').hidden}})()");
  if(stats.e||stats.n==='fresh-synthetic-weights.glb')break;await wait(60);
 }
 assert.deepEqual(stats,{n:'fresh-synthetic-weights.glb',t:'2',l:'2',i:'1',s:'1',e:'',visible:true});
 await js("document.querySelector('#front').click()");await wait(120);const rest=await shot(null,true);
 await js("(()=>{const e=document.querySelector('#time');e.value='1';e.dispatchEvent(new Event('input'));})()");
 await wait(130);const posed=await shot(null,true),skinChanged=rest!==posed;assert.ok(skinChanged);
 const beforePlay=await shot(null,true);await js("document.querySelector('#play').click()");await wait(420);const active=await shot(null,true);
 const playChanged=beforePlay!==active;assert.ok(playChanged);await js("document.querySelector('#play').click()");
 await shot('Fiberbench_Imported_GLB_Animation.png');
 assert.ok(await js("document.querySelector('#hair-replace').disabled"),'lines without UV must not accept a map');
 const dynamics=await checkDynamics({ask,js,wait,file,rootNode,temp,shot});
 // Dropping an in-memory model uses the same local import path as the picker.
 const dropData=makeFixture().toString('base64');
 await js("(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('"+dropData+"'),c=>c.charCodeAt(0))],'drag-swatch.glb'));for(const type of ['dragover','drop'])window.dispatchEvent(new DragEvent(type,{dataTransfer:dt,cancelable:true}));})()");
 for(let k=0;k<80;k++){
  if(await js("document.querySelector('#source-name').textContent==='drag-swatch.glb'"))break;
  await wait(35);
 }
 assert.equal(await js("document.querySelector('#source-name').textContent"),'drag-swatch.glb');
 controls.drop=true;
 const glb=makeFixture({bufferUri:'parts.bin'}),size=glb.readUint32LE(12);
 const ktx='basis-etc1s.glb';
 const comparisons=new Set();
 const ktx1GPU={};
 const cases=[
  [[ktx,makeFixture({texture:sample('etc1s'),basis:true})]],
  [['basis-uastc.glb',makeFixture({texture:sample('uastc'),basis:true})]],
  [['basis-broken.glb',makeFixture({texture:Uint8Array.of(0,1,2,3),basis:true,backup:true})]],
  [['KTX1-unrecognized.glb',makeFixture({texture:Uint8Array.of(171,75,84,88,32,49,49,187,13,10,26,10),mime:'image/ktx'})]],
  [['synthetic-four-point.glb',pairFixture({emissive:true})]],
  [['synthetic-bc1.glb',makeFixture({texture:ktx1({w:4,h:4,type:0,fmt:0,base:0x1907,gl:0x8c4c,payload:[0,248,0,0,0,0,0,0]})})]],
  [['synthetic-etc2.glb',makeFixture({texture:ktx1({w:4,h:4,type:0,fmt:0,base:0x1907,gl:0x9275,payload:Array(8).fill(0)})})]],
  [['synthetic-astc.glb',makeFixture({texture:ktx1({w:4,h:4,type:0,fmt:0,base:0x1908,gl:0x93d0,payload:[252,253,255,255,255,255,255,255,255,255,0,0,0,0,255,255]})})]],
  [['small.gltf',glb.subarray(20,20+size)],['parts.bin',glb.subarray(28+size)]],
  [['triangle.fbx',asciiFBX]],[['triangle.stl',asciiSTL]],
  [['triangle.obj',asciiOBJ],['color.mtl','newmtl A\nmap_Kd check.png'],['check.png',checker()]],
  [['hair.glb',makeFixture({modify:j=>j.meshes[0].primitives.push(...Array(2048).fill(j.meshes[0].primitives[1]))})]],
  [['synthetic-restart-strip.glb',makeFixture({animatedStrand:true,strip:{mode:3,source:Uint32Array.of(0,1,0xffffffff,2,3,0xffffffff)}})]]
 ];
 for(const group of cases){
  const primary=group[0][0];
  const files=await Promise.all(group.map(async ([name,b])=>{const p=path.join(temp,name);await fs.writeFile(p,b);return p;}));
  await ask('DOM.setFileInputFiles',{nodeId:file,files});
  let got;
  for(let i=0;i<100;i++){
   got=await js("(()=>{const q=id=>document.querySelector(id).textContent;return {label:q('#source-name'),error:q('#error'),tri:q('#tri-count'),tex:q('#tex-count'),lines:q('#line-count')}})()");
   if(got.error||got.label===primary)break;await wait(60);
  }
  assert.equal(got.error,'');assert.equal(got.label,primary);
  assert.ok(+got.tri>=1);
  if(primary.startsWith('basis-')&&!primary.includes('broken')){
   assert.equal(got.tex,'1（KTX2 1）'); await wait(100);
   comparisons.add(await shot(null,true));
   await shot(primary.replace('.glb','.png'));
  }
  if(primary==='basis-broken.glb')assert.equal(got.tex,'1');
  if(primary==='KTX1-unrecognized.glb'){
   assert.equal(got.tex,'0');
   assert.match(await js("document.querySelector('#notices').textContent"),/图像格式不支持/);
   assert.ok(!comparisons.has(await shot(null,true)));
  }
  if(primary==='synthetic-four-point.glb'){
   assert.equal(got.lines,'6');assert.equal(got.tex,'1（KTX1 1）');
   assert.ok(await js("!document.querySelector('#hair-replace').disabled && !document.querySelector('#sim-enable').disabled"));
   assert.match(await js("document.querySelector('#notices').textContent"),/四点/);
   await shot('Fiberbench_KTX1_Lines.png');
  }
  if(primary==='synthetic-bc1.glb'){
   const probes=[['BC1',0x8c4c,0x1907,[0,248,0,0,0,0,0,0]],['ETC2',0x9275,0x1907,Array(8).fill(0)],['ASTC',0x93d0,0x1908,[252,253,255,255,255,255,255,255,255,255,0,0,0,0,255,255]]];
   for(const [kind,gl,base,payload] of probes){
    const bytes=ktx1({type:0,fmt:0,base,gl,w:4,h:4,payload});
    const r=await js(`(async()=>{const {readKtx1,decodeKtx1Pixels}=await import('/src/ktx1.mjs'),bytes=Uint8Array.from(${JSON.stringify([...bytes])});try{const a=decodeKtx1Pixels({bytes,ktx:readKtx1(bytes)});return {rgba:[...a.slice(0,4)],size:a.length};}catch(e){return {error:e.message};}})()`);
    if(r.error)assert.match(r.error,/KTX1 不支持：/);else{assert.equal(r.size,64);assert.deepEqual(r.rgba,kind==='ETC2'?[2,2,2,255]:[255,0,0,255]);}
    ktx1GPU[kind]=r;
   }
   assert.equal(got.tex,'1（KTX1 1）');
  }
  if(primary==='synthetic-etc2.glb'||primary==='synthetic-astc.glb'){assert.equal(got.tex,'1（KTX1 1）');assert.ok(await js("!document.querySelector('#copy-import-report').hidden"));}
  if(primary==='triangle.obj'){
   assert.equal(got.tex,'1');
   assert.ok(await js("document.querySelector('#sim-enable').disabled&&document.querySelector('#timeline').hidden&&document.querySelector('#hair-replace').disabled"));
  }
  if(primary==='hair.glb')assert.equal(got.lines,'4,098');
  if(primary==='synthetic-restart-strip.glb'){
   assert.equal(got.lines,'2');assert.equal(got.tex,'2');
   assert.match(await js("document.querySelector('#notices').textContent"),/非标准条带分隔符/);
   assert.ok(await js("!document.querySelector('#hair-replace').disabled && document.querySelector('#clip').options.length===2"));
  }
 }
 const appRequests=requests.map(a=>a.url);
 assert.ok(appRequests.filter(u=>/^https?:/.test(u)).every(u=>u.startsWith(origin+'/')),appRequests.join('\n'));
 await ask('DOM.setFileInputFiles',{nodeId:file,files:[invalid]});
 let failure;for(let k=0;k<55;k++){failure=await js("document.querySelector('#error').textContent");if(failure)break;await wait(60);}
 assert.match(failure,/外部图像链接/);
 assert.ok(!requests.some(x=>x.url.includes('not-fetched.png')));
 const persistence=await js("(async()=>({local:localStorage.length,session:sessionStorage.length,cookie:document.cookie,indexed:(await indexedDB.databases()).length,serviceWorkers:(await navigator.serviceWorker.getRegistrations()).length}))()");
 assert.deepEqual(persistence,{local:0,session:0,cookie:'',indexed:0,serviceWorkers:0});
 const cspBlocked=await js("fetch('https://example.invalid/fiberbench-csp-test').then(()=>false,()=>true)");
 assert.equal(cspBlocked,true);
 await wait(50);const probe=requests.find(x=>x.url.endsWith('fiberbench-csp-test'));
 // CDP may or may not surface a deliberately CSP-blocked request, depending on browser.
 if(probe)assert.ok(blocked.some(x=>x.id===probe.id&&(x.why==='csp'||x.err==='net::ERR_BLOCKED_BY_CSP')));
 await js("document.querySelector('#demo').click()");
 await wait(250);await ask('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:true});await wait(170);
 const narrow=await js("({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})");assert.equal(narrow.width,narrow.scroll);
 await shot('Fiberbench_Responsive_390.png');
 await js("document.querySelector('#camera-card summary').click()");await click('cam-capture');await input('cam-type','PERSP');
 await click('cam-stage-toggle');await frame();
 assert.ok(await js("document.documentElement.scrollWidth===document.documentElement.clientWidth&&document.querySelector('#rail-grip').offsetWidth===0&&document.querySelectorAll('.scene-canvas')[1].width>32"));
 await click('cam-stage-toggle');
 await ask('Emulation.clearDeviceMetricsOverride');
 // The local launcher and standalone HTML must both execute the exact hashed
 // checker. Exercise a real invalid index and a healthy file without uploads.
 const problem=makeFixture(),length=problem.readUInt32LE(12);
 const doc=JSON.parse(problem.subarray(20,20+length).toString());
 problem[28+length+doc.bufferViews[8].byteOffset+1]=19;
 const badPath=path.join(temp,'invalid-local-indices.glb');
 await fs.writeFile(badPath,problem);
 const diagnostic=[];
 for(const url of [origin+'/diagnostics.html',new URL('../diagnostics.html',import.meta.url).href]){
  const since=requests.length;
  await ask('Page.navigate',{url});
  for(let k=0;k<100;k++){
   if(await js("!!document.querySelector('#source')&&typeof summarize==='function'&&location.href==="+JSON.stringify(url)))break;
   await wait(35);
  }
  const docNode=(await ask('DOM.getDocument')).root.nodeId;
  const field=(await ask('DOM.querySelector',{nodeId:docNode,selector:'#source'})).nodeId;
  for(const path of [badPath,imported]){
   await ask('DOM.setFileInputFiles',{nodeId:field,files:[path]});
   let anon='';
   for(let j=0;j<100;j++){
    anon=await js("document.querySelector('#out').value");if(anon)break;await wait(35);
   }
   assert.ok(!anon.includes('invalid-local-indices')&&!anon.includes('fresh-synthetic-weights'));
   const d=JSON.parse(anon).索引核验;
   if(path===badPath){assert.equal(d.结论,'越界');assert.equal(d.默认场景.首个越界.实际最大,19);}
   else assert.equal(d.结论,'未发现越界');
   diagnostic.push(d.结论);
  }
  assert.ok(requests.slice(since).every(r=>r.url===url||r.url===origin+'/favicon.ico'));
 }
 const report={adapter,ktx1GPU,dynamics,controls,diagnostic,verifiedFiles:cases.map(g=>g[0][0]),widthChanged,leftChanged,orbitChanged,skinChanged,playChanged,stats,localRequests:appRequests.filter(u=>u.startsWith(origin+'/')).map(u=>u.slice(origin.length)),ktx2CanvasDiffersFromNoTexture:comparisons.size>0,externalAppRequestCount:0,externalImageBlocked:true,cspBlocked,persistence,narrow,exceptions};
 assert.deepEqual(exceptions,[]);
 await fs.writeFile(path.join(artifacts,'Fiberbench_Browser_QA.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));await ask('Browser.close').catch(()=>{});
 }
}finally{ws?.close();browser.kill();server.kill();}
