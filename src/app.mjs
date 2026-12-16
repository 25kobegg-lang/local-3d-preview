import {createRenderer} from './render.mjs';
import {parseGLB,MAX_BYTES} from './glb.mjs';
import {synthetic} from './demo.mjs';

const find=id=>document.getElementById(id),canvas=find('view');
const state={angle:.31,tilt:.12,zoom:1,width:.78,light:1,showHair:true};
let renderer,asset=null,activeModel=null,handle=0,spinning=false,playing=false,clip=0,time=0,scheduled=false,lastMs=0,drag=null;
const errors=find('error'),notices=find('notices'),empty=find('empty');
const setError=x=>{errors.textContent=x??'';errors.hidden=!x;};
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
 if(playLabel)playLabel.textContent=playing?'暂停':'播放';else playBtn.textContent=playing?'暂停':'播放';
 playBtn.setAttribute('aria-pressed',String(playing));
}
function clear(){
 handle++;spinning=playing=false;
 asset?.release();asset=null;activeModel=null;lastMs=0;time=0;
 find('spin').setAttribute('aria-pressed','false');empty.hidden=false;find('shot').disabled=true;
 find('source-name').textContent='尚未加载';
 for(const id of ['tri-count','line-count','tex-count','skin-count'])find(id).textContent='—';
 notices.hidden=true;setError('');limits();
}
async function show(model,label,id=++handle){
 if(!renderer)throw Error('WebGPU 未就绪，无法绘制。');
 const built=await renderer.scene(model);
 if(id!==handle){built.release();return;}
 asset?.release();asset=built;activeModel=model;time=0;clip=0;playing=false;spinning=false;lastMs=0;
 state.angle=.26;state.tilt=.12;state.zoom=1;
 find('spin').setAttribute('aria-pressed','false');sayView('初始视角');
 find('source-name').textContent=label;
 let tri=0,line=0;
 for(const p of model.primitives){if(p.topology==='triangles')tri+=p.indices.length/3;else line+=p.indices.length/2;}
 find('tri-count').textContent=total(tri);find('line-count').textContent=total(line);
 find('tex-count').textContent=total(model.images.length);find('skin-count').textContent=total(model.skins.length);
 find('clip').replaceChildren(...model.clips.map((c,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=c.name;return o;}));
 notices.textContent=model.warnings.slice(0,6).join('\n');notices.hidden=!model.warnings.length;
 empty.hidden=true;find('shot').disabled=false;setError('');limits();schedule();
}
async function sample(){
 try{await show(synthetic(),'SABLE / 合成纤维试样');}catch(e){setError(String(e.message));}
}
async function importFile(f){
 if(!f)return;
 const id=++handle;
 if(!f.name.toLowerCase().endsWith('.glb')){setError('请选择扩展名是 .glb 的单一文件。');return;}
 if(f.size>MAX_BYTES){setError('文件超出 120 MiB 预览上限。');return;}
 setError('');const prior=find('source-name').textContent;find('source-name').textContent='正在从本地文件读取…';
 try{
  const bytes=await f.arrayBuffer();
  if(id!==handle)return;
  const model=parseGLB(bytes);
  await show(model,f.name,id);
 }catch(e){if(id===handle){find('source-name').textContent=prior;setError(String(e.message));}}
}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(tick);}}
function tick(ms){
 scheduled=false;
 if(!renderer||!asset)return;
 const dt=lastMs?Math.min(.04,(ms-lastMs)/1000):0;lastMs=ms;
 if(spinning)state.angle+=dt*.41;
 const c=activeModel?.clips[clip];
 try{
  if(playing&&c?.duration>0){time=(time+dt)%c.duration;asset.setPose(clip,time);limits();}
  renderer.draw(state,asset);
 }catch(e){spinning=playing=false;setError('GPU 绘制失败：'+e.message);}
 if(spinning||playing)schedule();else lastMs=0;
}
find('drop').onclick=()=>find('file').click();
find('file').onchange=e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';importFile(f);};
function drop(e){e.preventDefault();find('drop').classList.remove('over');const fs=e.dataTransfer?.files;if(fs?.length===1)importFile(fs[0]);else if(fs?.length>1)setError('一次只读取一个 GLB 文件。');}
window.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer?.types.includes('Files'))find('drop').classList.add('over');});
window.addEventListener('drop',drop);find('drop').addEventListener('dragleave',()=>find('drop').classList.remove('over'));
find('demo').onclick=sample;find('clear').onclick=clear;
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
syncTrack(find('width'));syncTrack(find('light'));syncTrack(find('time'));
find('spin').onclick=()=>{if(!asset)return;spinning=!spinning;find('spin').setAttribute('aria-pressed',String(spinning));sayView(spinning?'自动旋转':'自由视角');lastMs=0;schedule();};
find('shot').onclick=()=>{if(!renderer||!asset)return;try{const a=document.createElement('a');a.href=renderer.png(asset,state);a.download='fiberbench-preview.png';a.click();}catch(e){setError(e.message);}};
find('clip').onchange=e=>{clip=+e.target.value;time=0;asset?.setPose(clip,0);limits();schedule();};
find('time').oninput=e=>{playing=false;time=+e.target.value;asset?.setPose(clip,time);limits();schedule();};
find('play').onclick=()=>{if(!activeModel?.clips[clip])return;playing=!playing;lastMs=0;limits();schedule();};
canvas.onpointerdown=e=>{if(!asset)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);spinning=false;find('spin').setAttribute('aria-pressed','false');sayView('自由视角');};
canvas.onpointermove=e=>{if(!drag)return;state.angle+=(e.clientX-drag[0])*.009;state.tilt=Math.max(-.72,Math.min(.72,state.tilt-(e.clientY-drag[1])*.007));drag=[e.clientX,e.clientY];schedule();};
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
canvas.addEventListener('wheel',e=>{if(!asset)return;e.preventDefault();state.zoom=Math.max(.38,Math.min(4,state.zoom*Math.exp(-e.deltaY*.001)));schedule();},{passive:false});
new ResizeObserver(()=>schedule()).observe(canvas);
async function start(){
 try{
  renderer=await createRenderer(canvas,{onError:(e)=>setError(e)});
  const a=renderer.meta;find('gpu').textContent=a.fallback?'WebGPU / 软件设备':'WebGPU / 已连接';
  find('gpu').dataset.vendor=a.vendor;find('gpu').dataset.architecture=a.architecture;find('gpu').dataset.fallback=String(a.fallback);
  await sample();
 }catch(e){find('gpu').textContent='WebGPU / 不可用';empty.hidden=false;setError(String(e.message));}
}
start();


