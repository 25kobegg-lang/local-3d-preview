import {createRenderer} from './render.mjs';
import {importLocal} from './import.mjs';
import {synthetic} from './demo.mjs';
import {viewBrush} from './strand-sim.mjs';

const find=id=>document.getElementById(id),canvas=find('view');
const state={angle:.31,tilt:.12,zoom:1,width:.78,light:1,showHair:true};
let loadedName='尚未加载',renderer,asset=null,activeModel=null,handle=0,spinning=false,playing=false,clip=0,time=0,scheduled=false,lastMs=0,drag=null;
const errors=find('error'),notices=find('notices'),simToggle=find('sim-enable'),gravityInput=find('sim-gravity'),simInfo=find('sim-info');
const strengthInput=find('sim-strength'),brushButton=find('sim-brush'),pngInput=find('hair-png');
const mapInfo=find('hair-map-info'),replaceMap=find('hair-replace'),restoreMap=find('hair-restore');
let simState=null,simMoving=false,simForce=false,brush=null,grooming=false,loading=false;
function setBrushMode(on){
 grooming=!!(on&&simState);
 brushButton.setAttribute('aria-pressed',String(grooming));
 find('brush-tip').textContent=grooming?'在毛发上拖动，再点梳毛恢复旋转':'点击切换，或按住 Shift 拖动';
 canvas.classList.toggle('sim-brush',grooming);
 document.querySelector('.vp-hint').textContent=grooming?'拖动梳理 · 滚轮缩放':'拖动旋转 · 滚轮缩放';
}
function hideSimulation(){
 simState=null;simMoving=simForce=false;brush=drag=null;setBrushMode(false);
 simToggle.checked=false;gravityInput.disabled=strengthInput.disabled=brushButton.disabled=true;
 const lines=asset?.textureStats.totalLines;
 simToggle.disabled=loading||!lines;
 simInfo.textContent=!asset?'请先打开含线段的模型':lines?'关闭 · 保持原始线形':'此模型没有标准毛发线段';
 simInfo.dataset.enabled='false';simInfo.dataset.tip='0';
 for(const name of ['rootError','segmentError','rootTravel','pointCount','chainCount','brushes'])delete simInfo.dataset[name];
}
function mapStatus(){
 const stats=asset?.textureStats;
 replaceMap.disabled=loading||!stats?.uvLines;
 restoreMap.disabled=loading||!asset?.hasReplacement;
 if(!asset){mapInfo.textContent='单张 PNG · 仅预览，不改写文件';return;}
 if(!stats.uvLines){mapInfo.textContent=stats.totalLines?'线段无 TEXCOORD_0，无法替换贴图':'没有可替换贴图的毛发线段';return;}
 if(asset.hasReplacement)return;
 const suffix=stats.uvLines<stats.totalLines?' · 仅部分线段含 UV':'';
 mapInfo.textContent=(stats.texturedLines?'原始贴图 · 按线段 UV 采样':'原始颜色 · 可选一张 PNG')+suffix;
}
replaceMap.onclick=()=>pngInput.click();
restoreMap.onclick=()=>{asset?.restoreLines();mapStatus();setError('');schedule();};
pngInput.onchange=async()=>{
 const file=pngInput.files?.[0],target=asset;
 pngInput.value='';
 if(!target||!file)return;
 replaceMap.disabled=true;
 try{
  const result=await target.replaceLines(file);
  if(result&&asset===target){
   mapInfo.textContent='已替换 · '+result.width+' × '+result.height+' PNG · 仅线段';
   setError('');schedule();
  }
 }catch(e){if(asset===target)setError('毛发贴图未替换：'+e.message);}
 finally{if(asset===target)mapStatus();}
};
function simulationMetrics(o){
 simInfo.dataset.tip=String(o.maxTipOffset);
 if(simState.points<=6000){
  simInfo.dataset.rootError=String(o.rootError);
  simInfo.dataset.segmentError=String(o.segmentError);
  simInfo.dataset.rootTravel=String(o.rootPoseTravel);
 }
}
simToggle.onchange=()=>{
 if(!asset){hideSimulation();return;}
 if(!simToggle.checked){asset.setSimulation(false);hideSimulation();schedule();return;}
 simState=asset.setSimulation(true);
 if(!simState.enabled){
  const msg=simState.reason==='budget'?'超过 25 万个线点，仅显示原始线形。':simState.reason==='no-lines'?'没有可仿真的线段。':'闭环或分支无法确定毛根，仅显示原始线形。';
  hideSimulation();simInfo.textContent=msg;schedule();return;
 }
 if(!state.showHair){state.showHair=true;find('hair-toggle').checked=true;}
 simMoving=simForce=true;gravityInput.disabled=strengthInput.disabled=brushButton.disabled=false;
 simInfo.dataset.enabled='true';simInfo.dataset.pointCount=String(simState.points);simInfo.dataset.chainCount=String(simState.count);
 simInfo.textContent='开启 · '+simState.count.toLocaleString('zh-CN')+' 根'+(simState.skipped?' · 已略过分支或闭环':' · 毛根跟随动作');
 schedule();
};
gravityInput.oninput=e=>{
 find('sim-gravity-value').textContent=Number(e.target.value).toFixed(2);
 syncTrack(e.target);simForce=!!simState;schedule();
};
strengthInput.oninput=e=>{
 find('sim-strength-value').textContent=e.target.value+'%';
 syncTrack(e.target);brush=null;
};
brushButton.onclick=()=>setBrushMode(!grooming);

const setError=x=>{errors.textContent=x??'';errors.hidden=!x;find('inspect-error').hidden=!x||!/GLB|骨架|网格|必需扩展|POSITION/.test(x);};
const syncTrack=el=>{const min=+el.min||0,max=+el.max||1,v=+el.value;const pct=max>min?Math.max(0,Math.min(100,((v-min)/(max-min))*100)):0;el.style.setProperty('--pct',pct.toFixed(2)+'%');};
const total=x=>x.toLocaleString('zh-CN');
function sayView(s,h=null){
 find('view-state').textContent=s;
 for(const key of ['front','left','right'])find(key).setAttribute('aria-pressed',String(h===key));
}
function limits(){
 const c=activeModel?.clips[clip];
 find('timeline').hidden=!activeModel?.clips.length;
 find('time').max=String(c?.duration??0);
 find('time').value=String(time);find('time-value').textContent=time.toFixed(2)+' s';
 syncTrack(find('time'));
 const playBtn=find('play'),playLabel=playBtn.querySelector('.play-label');
 playBtn.disabled=!(c?.duration>0);
 find('time').disabled=playBtn.disabled;
 if(playLabel)playLabel.textContent=playing?'暂停':'播放';else playBtn.textContent=playing?'暂停':'播放';
 playBtn.setAttribute('aria-pressed',String(playing));
}
function status(busy=false){
 loading=busy;
 find('source-name').textContent=busy?'正在读取本地文件…':loadedName;
 find('clear').disabled=!busy&&!asset;
 find('remove').hidden=!busy&&!asset;
 find('remove').textContent=busy?'取消':'移除';
 find('empty').hidden=!!asset;
 canvas.hidden=!asset;
 find('empty-title').textContent=busy?'正在读取…':'选择本地模型';
 find('shot').disabled=!asset;
 simToggle.disabled=busy||!asset?.textureStats.totalLines;
 mapStatus();
}
function clear(){
 handle++;spinning=playing=false;
 asset?.release();asset=null;activeModel=null;lastMs=0;time=0;hideSimulation();
 find('spin').setAttribute('aria-pressed','false');renderer?.clear();
 loadedName='尚未加载';drag=null;clip=0;find('clip').replaceChildren();
 notices.textContent='';sayView('初始视角');status();
 for(const id of ['tri-count','line-count','tex-count','skin-count','action-count'])find(id).textContent='—';
 notices.hidden=true;setError('');limits();
}
async function show(model,label,id){
 await ready;
 if(id!==handle)return;
 if(!renderer)throw Error(gpuError||'WebGPU 未就绪，无法绘制。');
 const built=await renderer.scene(model);
 if(id!==handle){built.release();return;}
 asset?.release();asset=built;activeModel=model;hideSimulation();time=0;clip=0;playing=false;spinning=false;lastMs=0;
 state.angle=.26;state.tilt=.12;state.zoom=1;
 find('spin').setAttribute('aria-pressed','false');sayView('初始视角');
 loadedName=label;
 let tri=0,line=0;
 for(const p of model.primitives){if(p.topology==='triangles')tri+=p.indices.length/3;else line+=p.indices.length/2;}
 find('tri-count').textContent=total(tri);find('line-count').textContent=total(line);
 const {decodedTextures,ktxTextures,textureFallback}=built.textureStats;
 find('tex-count').textContent=total(decodedTextures)+(ktxTextures?'（KTX2 '+total(ktxTextures)+'）':'');find('skin-count').textContent=total(model.skins.length);
 find('clip-label').textContent='动作（'+model.clips.length+'）';
 find('action-count').textContent=total(model.clips.length);
 find('clip').replaceChildren(...model.clips.map((c,i)=>{
  const o=document.createElement('option');o.value=String(i);
  o.textContent=c.name?.trim()||'动作 '+(i+1);return o;
 }));
 find('clip').title=find('clip').selectedOptions[0]?.textContent??'';
 if(model.clips.length)asset.setPose(0,0);
 const hints=textureFallback?[textureFallback+' 张底色图解码失败，已使用备用图或材质底色。',...model.warnings]:model.warnings;
 notices.textContent=hints.slice(0,6).join('\n');notices.hidden=!hints.length;
 status();setError('');limits();schedule();
}
async function openFiles(files=null){
 const id=++handle;
 setError('');status(true);
 try{
  const {model,name}=files?await importLocal(files):{model:synthetic(),name:'SABLE / 合成纤维试样'};
  if(id===handle)await show(model,name,id);
 }catch(e){if(id===handle){status();setError(e?.message||'无法读取模型，请重新选择本地文件。');}}
}
function schedule(){
 if(!scheduled){scheduled=true;requestAnimationFrame(tick);}
}
function tick(ms){
 scheduled=false;
 if(!renderer||!asset)return;
 const dt=lastMs?Math.min(.08,Math.max(0,(ms-lastMs)/1000)):0;lastMs=ms;
 if(spinning)state.angle+=dt*.41;
 const c=activeModel?.clips[clip];
 try{
  if(playing&&c?.duration>0){
   time=(time+dt)%c.duration;asset.setPose(clip,time);limits();
  }
  // Simulate on the exact mesh pose being displayed, including a paused scrub.
  if(simState&&(simMoving||simForce||playing)){
   const live=brush&&ms<=brush.until?brush.vector:null;
   if(!live)brush=null;
   const result=asset.stepSimulation(dt||1/60,{gravity:+gravityInput.value,brush:live,diagnostics:simState.points<=6000});
   simForce=false;simMoving=!!result?.active||!!live;
   if(result)simulationMetrics(result);
  }
  renderer.draw(state,asset);
 }catch(e){
  spinning=playing=false;
  if(simState){asset.setSimulation(false);hideSimulation();}
  setError('GPU 绘制失败：'+e.message);
 }
 if(spinning||playing||simMoving||simForce)schedule();else lastMs=0;
}
for(const key of ['empty','drop','browse'])find(key).onclick=()=>find('file').click();
find('file').onchange=e=>{
 const files=Array.from(e.currentTarget.files??[]);
 e.currentTarget.value='';
 if(files.length)openFiles(files);
};
function drop(e){
 e.preventDefault();find('drop').classList.remove('over');
 const files=Array.from(e.dataTransfer?.files??[]);
 if(files.length)openFiles(files);
}
window.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer?.types.includes('Files'))find('drop').classList.add('over');});
window.addEventListener('drop',drop);find('drop').addEventListener('dragleave',()=>find('drop').classList.remove('over'));
find('demo').onclick=()=>openFiles();find('clear').onclick=find('remove').onclick=clear;
const widthButtons=[...document.querySelectorAll('[data-width]')];
const changeWidth=p=>{state.width=+p;const el=find('width');el.value=String(state.width);syncTrack(el);find('width-value').textContent=state.width.toFixed(2)+' px';for(const x of widthButtons)x.setAttribute('aria-pressed',String(+x.dataset.width===state.width));schedule();};
find('width').oninput=e=>changeWidth(e.target.value);
for(const a of widthButtons)a.onclick=()=>changeWidth(a.dataset.width);
find('light').oninput=e=>{state.light=+e.target.value;syncTrack(e.target);find('light-value').textContent=Math.round(state.light*100)+'%';schedule();};
find('hair-toggle').onchange=e=>{state.showHair=e.target.checked;schedule();};
for(const [id,angle,label] of [['front',0,'正面'],['left',-Math.PI/4,'左前 45°'],['right',Math.PI/4,'右前 45°']]){
 find(id).onclick=()=>{spinning=false;find('spin').setAttribute('aria-pressed','false');state.angle=angle;state.tilt=0;sayView(label,id);schedule();};
}
find('reset-view').onclick=()=>{if(!asset)return;spinning=false;find('spin').setAttribute('aria-pressed','false');state.angle=.26;state.tilt=.12;state.zoom=1;sayView('初始视角');schedule();};
for(const slider of document.querySelectorAll('.v-slider'))syncTrack(slider);
find('spin').onclick=()=>{if(!asset)return;spinning=!spinning;find('spin').setAttribute('aria-pressed',String(spinning));sayView(spinning?'自动旋转':'自由视角');lastMs=0;schedule();};
find('shot').onclick=()=>{if(!renderer||!asset)return;try{const a=document.createElement('a');a.href=renderer.png(asset,state);a.download='fiberbench-preview.png';a.click();}catch(e){setError(e.message);}};
find('clip').onchange=e=>{
 clip=+e.target.value;time=0;lastMs=0;brush=null;
 e.target.title=e.target.selectedOptions[0]?.textContent??'';
 if(!activeModel?.clips[clip]?.duration)playing=false;
 asset?.setPose(clip,0);if(simState)simForce=true;limits();schedule();
};
find('time').oninput=e=>{playing=false;time=+e.target.value;asset?.setPose(clip,time);if(simState)simForce=true;limits();schedule();};
find('play').onclick=()=>{if(!activeModel?.clips[clip]?.duration)return;playing=!playing;lastMs=0;limits();schedule();};
canvas.onpointerdown=e=>{
 if(!asset||!e.isPrimary||e.button!==0)return;
 const painting=!!((e.shiftKey||grooming)&&simState?.enabled&&state.showHair);
 drag=[e.clientX,e.clientY,painting,e.pointerId];canvas.setPointerCapture(e.pointerId);
 spinning=false;find('spin').setAttribute('aria-pressed','false');sayView(painting?'毛发扰动':'自由视角');canvas.classList.toggle('sim-brush',painting);
};
canvas.onpointermove=e=>{
 if(!drag||e.pointerId!==drag[3])return;
 const dx=e.clientX-drag[0],dy=e.clientY-drag[1],painting=drag[2];
 if(painting&&simState?.enabled){
  const r=canvas.getBoundingClientRect(),vector=viewBrush({x:e.clientX-r.left,y:e.clientY-r.top,dx,dy,width:r.width,height:r.height,strength:+strengthInput.value/100},state,asset.bounds);
  if(vector){brush={vector,until:performance.now()+115};simMoving=simForce=true;simInfo.dataset.brushes=String(1+(+simInfo.dataset.brushes||0));}
 }else if(!painting){state.angle+=dx*.009;state.tilt=Math.max(-.72,Math.min(.72,state.tilt-dy*.007));}
 drag=[e.clientX,e.clientY,painting,e.pointerId];schedule();
};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
 if(e.pointerId!==drag?.[3])return;
 if(drag[2])sayView('自由视角');
 drag=null;canvas.classList.toggle('sim-brush',grooming);
};
canvas.addEventListener('wheel',e=>{if(!asset)return;e.preventDefault();state.zoom=Math.max(.38,Math.min(4,state.zoom*Math.exp(-e.deltaY*.001)));schedule();},{passive:false});
new ResizeObserver(()=>schedule()).observe(canvas);
async function start(){
 try{
  renderer=await createRenderer(canvas,{onError:(e)=>setError(e)});
  const a=renderer.meta;find('gpu').textContent=a.fallback?'WebGPU / 软件设备':'WebGPU / 已连接';
  find('gpu').dataset.vendor=a.vendor;find('gpu').dataset.architecture=a.architecture;find('gpu').dataset.fallback=String(a.fallback);

 }catch(e){find('gpu').textContent='WebGPU / 不可用';gpuError=String(e.message);setError(gpuError);}
}
let gpuError='';
find('startup').hidden=true;
hideSimulation();status();limits();
const ready=start();
