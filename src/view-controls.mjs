import {frameAspect,validateCamera,fovPair,lensForFov} from './camera.mjs';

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

export function installCameraPanel({api,bounds,onChange}){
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
 function numbers(values){
  for(const [name,value] of Object.entries(values))cam(name).value=String(Number(value.toPrecision(10)));
 }
 const setPosition=c=>numbers({px:c.position[0],py:c.position[1],pz:c.position[2]});
 function fields(c){
  setPosition(c);
  numbers({rx:c.rotation[0],ry:c.rotation[1],rz:c.rotation[2],
   lens:c.lens,width:c.sensorWidth,height:c.sensorHeight,scale:c.scale,shiftX:c.shiftX,shiftY:c.shiftY,near:c.near,far:c.far,
   'frame-width':Number.isFinite(c.frameWidth)?c.frameWidth:1920,'frame-height':Number.isFinite(c.frameHeight)?c.frameHeight:1080});
  cam('type').value=c.type;cam('fit').value=c.fit;cam('ratio').value=c.ratio??'0';
  cam('name').value=saved.get(picker.value)?.name??'';
 }
 function read(){
  const n=id=>cam(id).valueAsNumber;
  const vector=prefix=>['x','y','z'].map(k=>n(prefix+k));
  const ratio=cam('ratio').value,frameWidth=n('frame-width'),frameHeight=n('frame-height');
  return {type:cam('type').value,fit:cam('fit').value,position:vector('p'),rotation:vector('r'),
   ratio,frameWidth,frameHeight,aspect:frameAspect(ratio,frameWidth,frameHeight),lens:n('lens'),sensorWidth:n('width'),sensorHeight:n('height'),
   near:n('near'),far:n('far'),shiftX:n('shiftX'),shiftY:n('shiftY'),scale:n('scale')};
 }
 function sync(){
  const c=saved.get(picker.value)?.camera,loaded=!!bounds(),ortho=cam('type').value==='ORTHO';
  editor.hidden=!c;cam('capture').disabled=!loaded||saved.size>=12;cam('release').disabled=!loaded;
  cam('save').disabled=!c||invalid||saved.size>=12;
  cam('delete').disabled=find('out-delete').disabled=!c;find('out-add').disabled=cam('capture').disabled;picker.disabled=!saved.size;
  cam('frame').hidden=cam('ratio').value!=='CUSTOM';
  cam('lens-label').hidden=cam('sensor').hidden=cam('fov-line').hidden=ortho;cam('scale-label').hidden=!ortho;
  cam('width').disabled=cam('fit').value==='VERTICAL';cam('height').disabled=cam('fit').value!=='VERTICAL';
  cam('status').textContent=c?'编辑：'+saved.get(picker.value).name:'未选择相机';
  cam('info').textContent=loaded?'新建会从当前视角取景。物体栏只选中相机，各个视窗的下拉框独立取景。':'先导入模型或打开合成演示。';
  if(c&&!invalid){const f=fovPair(c,c.aspect||api().aspect());cam('fov').value=Number(f[cam('fov-axis').value==='V'?'vertical':'horizontal'].toFixed(5));}
  const list=find('scene-list'),entries=[...saved.entries()];
  const key=JSON.stringify([entries.map(([id,e])=>[id,e.name]),picker.value]);if(list.dataset.stamp!==key){
   list.dataset.stamp=key;list.replaceChildren();
   for(const [id,e] of entries){const b=document.createElement('button');b.type='button';b.className='tool-button';b.dataset.cameraId=id;
    b.setAttribute('aria-pressed',String(id===picker.value));b.textContent='▧  '+e.name;b.onclick=()=>select(id);list.append(b);}
  }
 }
 function error(message=''){invalid=!!message;cam('error').hidden=!invalid;cam('error').textContent=message;}
 function select(id){
  picker.value=saved.has(id)?id:'';const v=saved.get(id);if(v)fields(v.camera);error();changed();
 }
 function changed(){sync();onChange();}
 function create(c){
  if(!c||saved.size>=12||validateCamera(c))return;
  const id=String(++serial),name='相机 '+id,option=new Option(name,id);
  saved.set(id,{camera:structuredClone(c),name,option});picker.add(option);select(id);api().viewSelected(id);changed();
 }
 function move(c){
  const entry=saved.get(picker.value);if(!entry||invalid||validateCamera(c))return;
  entry.camera=c;fields(c);changed();
 }
 function reset(){saved.clear();serial=0;while(picker.options.length>1)picker.remove(1);picker.value='';error();sync();}
 function del(){if(!saved.delete(picker.value))return;picker.remove(picker.selectedIndex);select([...saved.keys()].at(-1)??'');}
 editor.oninput=e=>{
  const entry=saved.get(picker.value);if(!entry)return;
  if(e.target===cam('name')){
   entry.name=e.target.value.trim().slice(0,40)||'相机 '+picker.value;entry.option.textContent=entry.name;
  }else if(e.target!==cam('fov-axis')){
   const draft=read();
   if(e.target===cam('fov')){
    const n=lensForFov(draft,draft.aspect||api().aspect(),cam('fov-axis').value,e.target.valueAsNumber);
    if(!Number.isFinite(n)||n<=0){error('FOV 需大于 0° 且小于 180°。');sync();return;}
    draft.lens=n;cam('lens').value=Number(n.toPrecision(10));
   }
   const err=validateCamera(draft);error(err);if(!err)entry.camera=draft;
  }
  changed();
 };
 cam('name').onchange=()=>{cam('name').value=saved.get(picker.value)?.name??'';};
 cam('capture').onclick=()=>create(api().capture());cam('release').onclick=()=>api().mode('free');
 cam('save').onclick=()=>{if(!invalid)create(saved.get(picker.value)?.camera);};
 picker.onchange=()=>{if(saved.has(picker.value)){select(picker.value);api().viewSelected(picker.value);}else api().mode('free');};
 cam('delete').onclick=del;find('out-delete').onclick=del;find('out-add').onclick=()=>create(api().capture());
 return {entries:()=>saved,selected:()=>saved.get(picker.value)?.camera,selectedId:()=>picker.value,move,select,reset,sync};
}
