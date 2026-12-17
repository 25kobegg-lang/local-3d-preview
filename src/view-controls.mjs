import {fromOrbit,validateCamera} from './camera.mjs';

const find=id=>document.getElementById(id);
const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));

export function installPanelGrips(){
 const studio=document.querySelector('.studio');
 const narrow=matchMedia('(max-width: 880px)'),tablet=matchMedia('(max-width: 1120px)');
 const panels=[
  {key:'rail',min:178,max:380,width:null,sign:1},
  {key:'inspector',min:266,max:560,width:null,sign:-1}
 ];
 function layout(){
  if(narrow.matches)return;
  const budget=studio.clientWidth-(tablet.matches?40:56)-352;
  // Preserve a usable viewport and keep the other side's handle reachable.
  for(const [i,p] of panels.entries()){
   const other=panels[1-i],width=p.width??(tablet.matches?[186,276]:[208,304])[i];
   p.current=clamp(width,p.min,Math.min(p.max,budget-(i?other.current:other.min)));
   studio.style.setProperty('--'+p.key,p.current+'px');
  }
  for(const [i,p] of panels.entries()){
   p.limit=Math.min(p.max,budget-panels[1-i].current);
   p.grip.setAttribute('aria-valuemin',String(p.min));
   p.grip.setAttribute('aria-valuemax',String(p.limit));
   p.grip.setAttribute('aria-valuenow',String(p.current));
  }
 }
 function resize(p,width){
  p.width=width===null?null:clamp(Math.round(width),p.min,p.limit);
  layout();
 }
 for(const p of panels){
  const grip=p.grip=find(p.key+'-grip');
  let drag=null;
  grip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return;
   drag={x:e.clientX,w:p.current,id:e.pointerId};
   grip.setPointerCapture(e.pointerId);grip.classList.add('dragging');
  };
  grip.onpointermove=e=>{
   if(drag?.id===e.pointerId)resize(p,drag.w+p.sign*(e.clientX-drag.x));
  };
  grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=e=>{
   if(drag?.id===e.pointerId){drag=null;grip.classList.remove('dragging');}
  };
  grip.ondblclick=()=>resize(p,null);
  grip.onkeydown=e=>{
   if(e.key==='Home')resize(p,null);
   else if(e.key==='ArrowLeft'||e.key==='ArrowRight')
    resize(p,p.current+(e.key==='ArrowLeft'?-1:1)*p.sign*(e.shiftKey?40:12));
   else return;
   e.preventDefault();
  };
 }
 find('reset-layout').onclick=()=>{for(const p of panels)p.width=null;layout();};
 new ResizeObserver(layout).observe(studio);
 layout();
}

export function installCameraPanel({state,canvas,bounds,onChange}){
 const cam=id=>find('cam-'+id);
 const saved=new Map(),editor=cam('editor'),picker=cam('pick');
 let serial=0,invalid=false;
 for(const [prefix,title] of [['p','位置 · 世界坐标'],['r','旋转 · XYZ 欧拉角 / °']]){
  const group=document.createElement('div'),heading=document.createElement('span');
  group.className='camera-axis';heading.className='camera-axis-title';heading.textContent=title;
  group.append(heading);
  for(const axis of ['x','y','z']){
   const label=document.createElement('label'),input=document.createElement('input');
   label.textContent=axis.toUpperCase();input.type='number';input.id='cam-'+prefix+axis;
   input.setAttribute('aria-label',(prefix==='p'?'位置 ':'旋转 ')+label.textContent);
   input.step=prefix==='p'?'.01':'1';label.append(input);group.append(label);
  }
  cam('transform').append(group);
 }
 function fields(c){
  const values={px:c.position[0],py:c.position[1],pz:c.position[2],rx:c.rotation[0],ry:c.rotation[1],rz:c.rotation[2],
   lens:c.lens,width:c.sensorWidth,height:c.sensorHeight,scale:c.scale,shiftX:c.shiftX,shiftY:c.shiftY,near:c.near,far:c.far};
  for(const [name,value] of Object.entries(values))cam(name).value=String(Number(value.toPrecision(10)));
  cam('type').value=c.type;cam('fit').value=c.fit;cam('ratio').value=c.ratio??'0';
 }
 function read(){
  const n=id=>cam(id).valueAsNumber;
  const vector=prefix=>['x','y','z'].map(k=>n(prefix+k));
  const ratio=cam('ratio').value,[w,h]=ratio.split('/').map(Number);
  return {type:cam('type').value,fit:cam('fit').value,position:vector('p'),rotation:vector('r'),
   ratio,aspect:w?w/h:0,lens:n('lens'),sensorWidth:n('width'),sensorHeight:n('height'),
   near:n('near'),far:n('far'),shiftX:n('shiftX'),shiftY:n('shiftY'),scale:n('scale')};
 }
 function sync(){
  const active=!!state.camera,loaded=!!bounds(),ortho=cam('type').value==='ORTHO';
  editor.hidden=!active;
  cam('capture').disabled=!loaded||active;cam('release').disabled=!active;
  cam('save').disabled=!loaded||invalid||saved.size>=12;
  cam('delete').disabled=!saved.has(picker.value);picker.disabled=!saved.size;
  cam('lens-label').hidden=cam('sensor').hidden=ortho;
  cam('scale-label').hidden=!ortho;
  cam('width').disabled=cam('fit').value==='VERTICAL';
  cam('height').disabled=cam('fit').value!=='VERTICAL';
  cam('status').classList.toggle('active',active);
  cam('status').textContent=active?(state.camera.type==='PERSP'?'透视 · 已锁定':'正交 · 已锁定'):'自由视角';
  cam('info').textContent=!loaded?'先导入模型，再从视窗读取当前视角。':
   saved.size>=12?'已存满 12 个机位，删除一个可继续保存。':
   active?'修改参数即时预览。退出相机可恢复拖动旋转。':'可从当前视角创建相机，也可以直接保存机位。';
  document.querySelector('.view-badge').textContent=state.camera?.type??'ORTHO';
  canvas.classList.toggle('camera-fixed',active);
  canvas.classList.toggle('camera-crop',!!state.camera?.aspect);
  canvas.style.setProperty('--cam-ratio',String(state.camera?.aspect||1));
 }
 function error(message=''){
  invalid=!!message;
  cam('error').hidden=!invalid;cam('error').textContent=message;
 }
 function commit(c){
  const message=c?validateCamera(c):'';
  error(message);
  if(!message){state.camera=c;onChange(c);}
  sync();
 }
 function load(c){
  if(c)fields(c);
  commit(c);
 }
 function capture(){
  if(!bounds())return;
  picker.value='';
  load(fromOrbit(state,bounds(),canvas.width/canvas.height));
 }
 function release(){
  picker.value='';
  if(state.camera)load(null);
  else{error();sync();}
 }
 function reset(){
  saved.clear();serial=0;
  while(picker.options.length>1)picker.remove(1);
  release();
 }
 editor.oninput=()=>{
  picker.value='';
  commit(read());
 };
 cam('capture').onclick=capture;
 cam('release').onclick=release;
 cam('save').onclick=()=>{
  if(!state.camera)capture();
  if(!state.camera||invalid||saved.size>=12)return;
  const id=String(++serial),label='机位 '+id+' · '+(state.camera.type==='PERSP'?'透视':'正交');
  // Camera edits construct a fresh object. No files, names or storage are used.
  saved.set(id,state.camera);picker.add(new Option(label,id));picker.value=id;sync();
 };
 picker.onchange=()=>{
  if(saved.has(picker.value))load(saved.get(picker.value));
  else release();
 };
 cam('delete').onclick=()=>{
  if(!saved.delete(picker.value))return;
  picker.remove(picker.selectedIndex);picker.value='';sync();
 };
 reset();
 return {release,reset};
}
