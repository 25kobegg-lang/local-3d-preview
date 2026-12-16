import {createRenderer} from './render.mjs';
import {importLocal} from './import.mjs';
import {synthetic} from './demo.mjs';

const find=id=>document.getElementById(id),canvas=find('view');
const state={angle:.31,tilt:.12,zoom:1,width:.78,light:1,showHair:true};
let loadedName='尚未加载',renderer,asset=null,activeModel=null,handle=0,spinning=false,playing=false,clip=0,time=0,scheduled=false,lastMs=0,drag=null;
const errors=find('error'),notices=find('notices');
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
 if(playLabel)playLabel.textContent=playing?'暂停':'播放';else playBtn.textContent=playing?'暂停':'播放';
 playBtn.setAttribute('aria-pressed',String(playing));
}
function status(busy=false){
 find('source-name').textContent=busy?'正在读取本地文件…':loadedName;
 find('clear').disabled=!busy&&!asset;
 find('remove').hidden=!busy&&!asset;
 find('remove').textContent=busy?'取消':'移除';
 find('empty').hidden=!!asset;
 canvas.hidden=!asset;
 find('empty-title').textContent=busy?'正在读取…':'选择本地模型';
 find('shot').disabled=!asset;
}
function clear(){
 handle++;spinning=playing=false;
 asset?.release();asset=null;activeModel=null;lastMs=0;time=0;
 find('spin').setAttribute('aria-pressed','false');renderer?.clear();
 loadedName='尚未加载';drag=null;clip=0;find('clip').replaceChildren();
 notices.textContent='';sayView('初始视角');status();
 for(const id of ['tri-count','line-count','tex-count','skin-count'])find(id).textContent='—';
 notices.hidden=true;setError('');limits();
}
async function show(model,label,id){
 await ready;
 if(id!==handle)return;
 if(!renderer)throw Error(gpuError||'WebGPU 未就绪，无法绘制。');
 const built=await renderer.scene(model);
 if(id!==handle){built.release();return;}
 asset?.release();asset=built;activeModel=model;time=0;clip=0;playing=false;spinning=false;lastMs=0;
 state.angle=.26;state.tilt=.12;state.zoom=1;
 find('spin').setAttribute('aria-pressed','false');sayView('初始视角');
 loadedName=label;
 let tri=0,line=0;
 for(const p of model.primitives){if(p.topology==='triangles')tri+=p.indices.length/3;else line+=p.indices.length/2;}
 find('tri-count').textContent=total(tri);find('line-count').textContent=total(line);
 const {decodedTextures,ktxTextures,textureFallback}=built.textureStats;
 find('tex-count').textContent=total(decodedTextures)+(ktxTextures?'（KTX2 '+total(ktxTextures)+'）':'');find('skin-count').textContent=total(model.skins.length);
 find('clip').replaceChildren(...model.clips.map((c,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=c.name;return o;}));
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

 }catch(e){find('gpu').textContent='WebGPU / 不可用';gpuError=String(e.message);setError(gpuError);}
}
let gpuError='';
find('startup').hidden=true;
status();limits();
const ready=start();


