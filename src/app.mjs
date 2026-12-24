import {createRenderer} from './render.mjs';
import {importLocal} from './import.mjs';
import {describeImport} from './glb.mjs';
import {synthetic} from './demo.mjs';
import {createMotionTimeline,viewBrush} from './strand-sim.mjs';
import {installCameraPanel,installPanelGrips} from './view-controls.mjs';
import {initialOrbit} from './camera.mjs';
import {installViewports} from './camera-stage.mjs';

const find=id=>document.getElementById(id),canvas=find('view');
const state={angle:.31,tilt:.12,zoom:1,pan:[0,0,0],width:.78,light:1,showHair:true};
let loadedName='尚未加载',renderer,asset=null,activeModel=null,handle=0,spinning=false,playing=false,clip=0,time=0,scheduled=false,lastMs=0,drag=null;
const errors=find('error'),notices=find('notices'),simToggle=find('sim-enable'),gravityInput=find('sim-gravity'),simInfo=find('sim-info');
const followInput=find('follow'),loopInput=find('loop'),scrub=find('time'),timeText=find('time-value');
let pendingPose=false,frameStart=0,frames=0;
function sampleFps(ms){
 if(!frameStart){frameStart=ms;frames=0;return;}
 frames++;
 const elapsed=ms-frameStart;
 if(elapsed>=750){
  find('fps').textContent=Math.round(frames*1000/elapsed)+' fps';
  frameStart=ms;frames=0;
 }
}
const strengthInput=find('sim-strength'),inertiaInput=find('sim-inertia'),brushButton=find('sim-brush'),pngInput=find('hair-png');
const motionInfo=find('sim-motion');
const mapInfo=find('hair-map-info'),replaceMap=find('hair-replace'),restoreMap=find('hair-restore');
const panButton=find('pan-view');
let simState=null,simMoving=false,simForce=false,brush=null,grooming=false,panning=false,loading=false;
let motionTimeline=createMotionTimeline(null,0),resetMotion=false,motionSeen=false,motionAge=0;
function resetMotionPose(refreshClip=false){
 resetMotion=true;motionSeen=false;motionAge=0;brush=null;
 if(refreshClip)motionTimeline=createMotionTimeline(activeModel,clip);
 if(simState)simForce=true;
}
const actionIndices=model=>model?.actionClipIndices??model?.clips.map((_,i)=>i)??[];
function motionStatus(){
 inertiaInput.disabled=!simState||!motionTimeline.animated;
 const hint=!simState?'播放动作时，发梢受惯性影响，不必先梳毛。':
  !actionIndices(activeModel).length?'文件没有动作；重力和梳毛仍可用。':
  !motionTimeline.animated?'当前动作没有控制这些线段或骨骼；重力和梳毛仍可用。':
  +inertiaInput.value===0?'动作惯性已调到 0%；重力和梳毛不受影响。':
  !playing?'播放动作即可观察发梢滞后和回弹。':
  motionSeen?'正在播放 · 动作已带动发梢摆动。':
  motionAge>.6?'暂未检测到明显发梢摆动，检查毛发是否随此动作移动和是否有权重。':
  '正在播放 · 检查发梢摆动…';
 if(motionInfo.textContent!==hint)motionInfo.textContent=hint;
}
function updatePointerMode(){
 brushButton.setAttribute('aria-pressed',String(grooming));
 panButton.setAttribute('aria-pressed',String(panning));
 panButton.disabled=!asset||!!viewports?.named();
 find('brush-tip').textContent=grooming?'在毛发上拖动，再点梳毛恢复旋转':'点击梳毛才启用 · 圆圈为作用范围';
 canvas.classList.toggle('sim-brush',grooming);
 canvas.classList.toggle('pan-mode',panning);viewports?.pointerUpdate();
 document.querySelector('.vp-hint').textContent=viewports?.named()?(grooming?'拖动梳理 · 相机已锁定':'相机已锁定 · 可在副视窗移动'):
  grooming?'拖动梳理 · 滚轮推进／拉远':panning?'拖动平移 · 滚轮推进／拉远':'拖动旋转 · 滚轮推进／拉远 · Shift＋中键平移';
}
function setBrushMode(on){
 grooming=!!(on&&simState);
 if(grooming)panning=false;
 updatePointerMode();
}
function setPanMode(on){
 panning=!!(on&&asset&&!viewports?.named());
 if(panning)grooming=false;
 updatePointerMode();
}
panButton.onclick=()=>setPanMode(!panning);
function hideSimulation(){
 simState=null;simMoving=simForce=false;brush=drag=null;canvas.classList.remove('pan-drag');setBrushMode(false);
 simToggle.checked=false;gravityInput.disabled=strengthInput.disabled=brushButton.disabled=true;
 const lines=asset?.textureStats.totalLines;
 simToggle.disabled=loading||!lines;
 simInfo.textContent=!asset?'请先打开含线段的模型':lines?'关闭 · 保持原始线形':'此模型没有标准毛发线段';
 simInfo.dataset.enabled='false';simInfo.dataset.tip='0';
 for(const name of ['rootError','segmentError','rootTravel','pointCount','chainCount','brushes','motion'])delete simInfo.dataset[name];
 resetMotion=false;motionSeen=false;motionAge=0;motionStatus();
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
function simulationMetrics(o,advance,dt){
 simInfo.dataset.tip=String(o.maxTipOffset);
 simInfo.dataset.motion=String(o.motionBend);
 motionSeen||=o.motionBend>.006;
 if(advance)motionAge+=dt;
 motionStatus();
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
 simInfo.textContent='开启 · '+simState.count.toLocaleString('zh-CN')+' 根'+(simState.skipped?' · 已略过分支或闭环':' · 发根固定在当前姿势');
 resetMotionPose(true);motionStatus();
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
inertiaInput.oninput=e=>{
 find('sim-inertia-value').textContent=e.target.value+'%';
 syncTrack(e.target);motionSeen=false;motionAge=0;motionStatus();
 simForce=!!simState;schedule();
};
brushButton.onclick=()=>setBrushMode(!grooming);

const setError=x=>{errors.textContent=x??'';errors.hidden=!x;find('inspect-error').hidden=!x||!/GLB|骨架|网格|必需扩展|POSITION/.test(x);};
const syncTrack=el=>{const min=+el.min||0,max=+el.max||1,v=+el.value;const pct=max>min?Math.max(0,Math.min(100,((v-min)/(max-min))*100)):0;el.style.setProperty('--pct',pct.toFixed(2)+'%');};
const total=x=>x.toLocaleString('zh-CN');
function sayView(s,h=null){
 find('view-state').textContent=s;
 for(const key of ['front','left','right'])find(key).setAttribute('aria-pressed',String(h===key));
}
function syncTime(){
 scrub.value=String(time);
 timeText.textContent=time.toFixed(2)+' s';
 syncTrack(scrub);
}
function limits(){
 frameStart=0;
 find('fps').textContent=playing?'统计中…':'未播放';
 const c=activeModel?.clips[clip];
 find('timeline').hidden=!actionIndices(activeModel).length;
 scrub.max=String(c?.duration??0);
 syncTime();
 const playBtn=find('play'),playLabel=playBtn.querySelector('.play-label');
 playBtn.disabled=!(c?.duration>0);
 find('time').disabled=playBtn.disabled;
 if(playLabel)playLabel.textContent=playing?'暂停':'播放';else playBtn.textContent=playing?'暂停':'播放';
 playBtn.setAttribute('aria-pressed',String(playing));
 motionStatus();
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
 handle++;spinning=playing=pendingPose=false;
 asset?.release();asset=null;activeModel=null;lastMs=0;time=0;hideSimulation();
 cameraPanel.reset();viewports.reset();setPanMode(false);find('object-meshes').replaceChildren();state.pan=[0,0,0];find('spin').setAttribute('aria-pressed','false');renderer?.clear();
 loadedName='尚未加载';drag=null;clip=0;find('clip').replaceChildren();
 find('copy-import-report').hidden=true;find('import-report').hidden=true;find('import-report').value='';notices.textContent='';sayView('初始视角');status();
 for(const id of ['tri-count','line-count','tex-count','skin-count','action-count'])find(id).textContent='—';
 notices.hidden=true;setError('');limits();
}
async function show(model,label,id){
 await ready;
 if(id!==handle)return;
 if(!renderer)throw Error(gpuError||'WebGPU 未就绪，无法绘制。');
 const built=await renderer.scene(model);
 if(id!==handle){built.release();return;}
 asset?.release();asset=built;activeModel=model;hideSimulation();time=0;clip=actionIndices(model)[0]??-1;playing=false;spinning=false;lastMs=0;
 cameraPanel.reset();viewports.reset();setPanMode(false);state.angle=.26;state.tilt=.12;state.zoom=1;state.pan=[0,0,0];
 find('spin').setAttribute('aria-pressed','false');sayView('初始视角');
 loadedName=label;
 const nodes=[...new Set(model.primitives.map(p=>p.node))];const meshes=find('object-meshes');meshes.replaceChildren(...nodes.slice(0,80).map(i=>{const row=document.createElement('div');row.textContent='◇ '+(model.nodes[i]?.name||('模型物体 '+(i+1)));return row;}));if(nodes.length>80)meshes.append('另有 '+(nodes.length-80)+' 个物体');
 let tri=0,line=0;
 for(const p of model.primitives){if(p.topology==='triangles')tri+=p.indices.length/3;else line+=p.indices.length/2;}
 find('tri-count').textContent=total(tri);find('line-count').textContent=total(line);
 const {decodedTextures,ktxTextures,ktx1Textures,textureIssues,textureFallback}=built.textureStats;
  const kinds=[ktx1Textures?'KTX1 '+total(ktx1Textures):'',ktxTextures>ktx1Textures?'KTX2 '+total(ktxTextures-ktx1Textures):''].filter(Boolean).join('，');
 find('tex-count').textContent=total(decodedTextures)+(kinds?'（'+kinds+'）':'');find('skin-count').textContent=total(model.skins.length);
 const offered=actionIndices(model);
 find('clip-label').textContent='动作（'+offered.length+'）';
 find('action-count').textContent=total(offered.length);
 find('clip').replaceChildren(...offered.map(i=>{const c=model.clips[i];
  const o=document.createElement('option');o.value=String(i);
  o.textContent=c.name?.trim()||'动作 '+(i+1);return o;
 }));
 find('clip').title=find('clip').selectedOptions[0]?.textContent??'';
 followInput.checked=false;pendingPose=false;
 if(clip>=0)asset.setPose(clip,0);
 const hints=textureFallback?[...textureIssues,textureFallback+' 张贴图解码失败，已使用备用图或材质底色。',...model.warnings]:model.warnings;
 notices.textContent=hints.slice(0,24).join('\n');notices.hidden=!hints.length;find('copy-import-report').hidden=false;find('import-report').hidden=true;
 status();setError('');limits();schedule();
}
find('copy-import-report').onclick=async()=>{if(!activeModel||!asset)return;const raw=JSON.stringify(describeImport(activeModel,asset.textureStats.imageResults),null,2);const area=find('import-report');area.value=raw;try{await navigator.clipboard.writeText(raw);find('copy-import-report').textContent='已复制匿名诊断';}catch{area.hidden=false;area.focus();area.select();}};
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
 const delta=lastMs?Math.max(0,(ms-lastMs)/1000):0,dt=Math.min(.08,delta);lastMs=ms;
 if(spinning)viewports.current().s.angle+=dt*.41;
 const c=activeModel?.clips[clip];
 try{
  const advance=playing&&c?.duration>0,previous=time;
  let wrapped=false;
  if(advance){
   time+=dt;
   if(time>=c.duration){
    if(loopInput.checked){time%=c.duration;wrapped=true;}
    else{time=c.duration;playing=false;}
   }
   pendingPose=true;
  }
  // Coalesce high-frequency scrubs with the next presentation, never evaluate
  // a full skinned mesh for each individual pointer event.
  if(pendingPose){
   asset.setPose(clip,time);pendingPose=false;if(simState)simForce=true;
  }
  // Simulate on the exact mesh pose being displayed, including a paused scrub.
  if(simState&&(simMoving||simForce||playing)){
   const live=brush&&ms<=brush.until?brush.vector:null;
   if(!live)brush=null;
   const motionCut=resetMotion||delta>.16||(advance&&dt>0&&(dt>=c.duration||motionTimeline.cut(previous,time,wrapped)));
   const result=asset.stepSimulation(dt||1/60,{gravity:+gravityInput.value,brush:live,diagnostics:simState.points<=6000,
    motionDt:advance&&dt>0&&motionTimeline.animated?dt:0,motionStrength:+inertiaInput.value/100,resetMotion:motionCut});
   resetMotion=simForce=false;simMoving=!!result?.active||!!live;
   if(result)simulationMetrics(result,advance,dt);
  }
  viewports.draw(ms,renderer,asset,playing||simMoving||spinning);
  // Update only the two moving timeline fields, after reading the canvas size.
  if(advance){if(playing){syncTime();sampleFps(ms);}else limits();}
 }catch(e){
  spinning=playing=false;limits();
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
for(const [id,label] of [['front','正面'],['left','左前 45°'],['right','右前 45°']]){
 find(id).onclick=()=>{if(!asset)return;stopSpin();viewports.mode(id);sayView(label,id);schedule();};
}
find('reset-view').onclick=()=>{if(!asset)return;setPanMode(false);stopSpin();viewports.mode('free');Object.assign(viewports.current().s,initialOrbit());sayView('初始视角');schedule();};
for(const slider of document.querySelectorAll('.v-slider'))syncTrack(slider);
find('spin').onclick=()=>{if(!asset)return;spinning=!spinning;find('spin').setAttribute('aria-pressed',String(spinning));sayView(spinning?'自动旋转':'自由视角');lastMs=0;schedule();};
find('shot').onclick=()=>{if(!renderer||!asset)return;try{const a=document.createElement('a');a.href=renderer.png(asset,viewports.activeState(),viewports.current().canvas);a.download='fiberbench-preview.png';a.click();}catch(e){setError(e.message);}};
document.addEventListener('visibilitychange',()=>{lastMs=frameStart=0;if(simState){resetMotionPose();schedule();}});
followInput.onchange=()=>{asset?.setFollow(followInput.checked);schedule();};
find('clip').onchange=e=>{
 clip=+e.target.value;time=0;lastMs=0;pendingPose=true;
 resetMotionPose(true);
 e.target.title=e.target.selectedOptions[0]?.textContent??'';
 if(!activeModel?.clips[clip]?.duration)playing=false;
 limits();schedule();
};
scrub.oninput=e=>{playing=false;time=+e.target.value;pendingPose=true;resetMotionPose();limits();schedule();};
find('play').onclick=()=>{
 const duration=activeModel?.clips[clip]?.duration;if(!duration)return;
 playing=!playing;
 if(playing&&time>=duration){time=0;pendingPose=true;resetMotionPose();}
 lastMs=0;limits();schedule();
};
installPanelGrips();
function stopSpin(){spinning=false;find('spin').setAttribute('aria-pressed','false');}
function modeNotice(){
 const active=!!state.camera;find('spin').disabled=!!viewports?.named();followInput.disabled=active;
 if(active&&followInput.checked){followInput.checked=false;asset?.setFollow(false);}
 const p=viewports?.current();document.querySelector('.view-badge').textContent=p?.mode?.startsWith('cam:')?'CAM':p?.mode==='persp'?'PERSP':'ORTHO';
}
let viewports=null;
const cameraPanel=installCameraPanel({bounds:()=>asset?.bounds,api:()=>viewports,onChange:()=>{
 viewports?.sync();modeNotice();updatePointerMode();schedule();
}});
viewports=installViewports({state,canvas,bounds:()=>asset?.bounds,cameras:()=>cameraPanel,
 onChange:()=>{modeNotice();if(viewports){cameraPanel.sync();updatePointerMode();}schedule();},releaseSurface:c=>renderer?.clearEditor(c),
 tool:()=>grooming?'brush':panning?'pan':'orbit',stopSpin,
 brush:({event:e,b,dx,dy,view})=>{
  if(!simState?.enabled||!grooming||!state.showHair)return;
  const vector=viewBrush({x:e.clientX-b.left,y:e.clientY-b.top,dx,dy,width:b.width,height:b.height,strength:+strengthInput.value/100},view,asset.bounds);
  if(vector){brush={vector,until:performance.now()+115};simMoving=simForce=true;simInfo.dataset.brushes=String(1+(+simInfo.dataset.brushes||0));}
 }
});
viewports.sync();cameraPanel.sync();
new ResizeObserver(()=>schedule()).observe(canvas);
async function start(){
 try{
  renderer=await createRenderer(canvas,{onError:e=>setError(e)});
  const a=renderer.meta;find('gpu').textContent=a.fallback?'WebGPU / 软件设备':'WebGPU / 已连接';
  find('gpu').dataset.vendor=a.vendor;find('gpu').dataset.architecture=a.architecture;find('gpu').dataset.fallback=String(a.fallback);

 }catch(e){find('gpu').textContent='WebGPU / 不可用';gpuError=String(e.message);setError(gpuError);}
}
let gpuError='';
find('startup').hidden=true;
hideSimulation();status();limits();
const ready=start();
