
import {initialOrbit,presets,freeCamera,fromOrbit,projection,orbitView,panOrbit,wheelZoom,editorBounds,cameraGuide,guideXY,editTransform,chooseGesture,brushRadiusPx} from './camera.mjs';
const el=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e;};
const ns='http://www.w3.org/2000/svg',svgEl=name=>document.createElementNS(ns,name);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const views=[['free','自由 · 正交'],['front','正面'],['side','右侧'],['top','顶部'],['persp','自由 · 透视'],['left','左前 45°'],['right','右前 45°']];
const cameraName=id=>'cam:'+id;

// Shared pointer controller, independent projection and navigation for each
// pane. All panes render the same pre-posed scene; no second simulation.
export function installViewports({state,canvas,bounds,cameras,onChange,tool,brush,stopSpin,releaseSurface}){
 const host=canvas.closest('.frame-area'),panes=[];let current=null,transform='orbit',axis='SCREEN';
 const byId=id=>document.getElementById(id),list=()=>cameras().entries();
 const named=p=>p.mode.startsWith('cam:')?list().get(p.mode.slice(4))?.camera:null;
 const box=p=>p.canvas.getBoundingClientRect(),aspect=p=>{const b=box(p);return b.width>0&&b.height>0?b.width/b.height:1;};
 function pose(p){return named(p)??(bounds()?freeCamera(p.s,bounds(),aspect(p)):null);}
 function renderState(p){return {...state,...p.s,camera:pose(p)};}
 function frame(p){const cam=pose(p);return cam?projection(cam,aspect(p)):orbitView(p.s,bounds(),aspect(p));}
 function fire(p){p.dirty=true;onChange();}
 function setCurrent(p){if(current===p)return;current=p;for(const q of panes)q.root.classList.toggle('is-active',q===p);onChange();}
 function mode(p,id){
  if(id.startsWith('cam:')&&!list().has(id.slice(4)))id='free';
  p.mode=id;p.s.perspective=id==='persp';
  if(presets[id]){[p.s.angle,p.s.tilt]=presets[id];p.s.pan=[0,0,0];p.s.zoom=1;
   if(p!==panes[0]&&cameras().selected()&&bounds())fit(p);}
  if(p===panes[0])state.camera=named(p)??null;
  p.pick.value=p.mode;
  style(p);fire(p);
 }
 function style(p){
  const cam=named(p);p.root.classList.toggle('cropped',!!cam?.aspect);
  p.root.style.setProperty('--frame-aspect',String(cam?.aspect||1));
  p.canvas.classList.toggle('camera-fixed',!!cam);
 }
 function toolMode(p){
  const viewTool=tool();
  if(viewTool==='brush')return viewTool;
  if(!named(p)&&transform!=='orbit'&&cameras().selected())return transform;
  return viewTool;
 }
 function hint(p){
  p.root.classList.toggle('transforming',!!cameras().selected()&&['rotate','move'].includes(toolMode(p)));
  p.root.dataset.mode=p.mode;
 }
 function selectMode(x){transform=x;for(const [k,b] of [['move','cam-stage-move'],['rotate','cam-stage-rotate']])byId(b).setAttribute('aria-pressed',String(x===k));for(const p of panes)hint(p);onChange();}
 function sync(){
  for(const p of panes){
   const options=[...views,...[...list()].map(([id,o])=>[cameraName(id),o.name])];
   const key=JSON.stringify(options);if(p.choices!==key){p.pick.replaceChildren(...options.map(([v,t])=>new Option(t,v)));p.choices=key;}
   if(p.mode.startsWith('cam:')&&!named(p))mode(p,'free');
   p.pick.value=p.mode;style(p);hint(p);p.dirty=true;
  }
  if(panes.length)state.camera=named(panes[0])??null;
  byId('cam-stage-move').disabled=byId('cam-stage-rotate').disabled=!cameras().selected();
  byId('split-view').disabled=panes.length>=4||!bounds();
  byId('merge-views').disabled=panes.length===1;
  byId('cam-stage-toggle').disabled=!bounds();
  byId('cam-stage-toggle').textContent=panes.length===1?'拆分视窗':'合并为单视窗';
  host.dataset.count=String(panes.length);for(const p of panes)p.close.disabled=panes.length===1;
 }
 function guide(p){
  if(!list().size){if(p.hit?.length||p.guide.childElementCount)p.guide.replaceChildren();p.hit=[];p.guideKey=null;return;}
  const b=box(p);if(!bounds()||b.width<2||b.height<2)return;
  const f=frame(p),s=cameras().selectedId();
  const key=JSON.stringify([p.mode,b.width,b.height,f,s,bounds(),[...list()].map(([id,e])=>[id,e.camera])]);if(key===p.guideKey)return;p.guideKey=key;p.guide.replaceChildren();p.guide.setAttribute('viewBox','0 0 '+b.width+' '+b.height);
  // Draw over the exact rendered frame (including camera aspect bars).
  const w=b.width,h=b.height,mainRadius=bounds().radius;
  p.hit=[];
  for(const [id,entry] of list()){
   if(p.mode===cameraName(id))continue;
   const c=entry.camera,paths=cameraGuide(c,c.aspect||aspect(p),mainRadius*.44);
   const o=guideXY(f,projection(c,1).position,w,h),steps=[];
   for(const line of paths){
    let pen=false;for(const point of line){const v=guideXY(f,point,w,h);if(!v){pen=false;continue;}steps.push((pen?'L':'M')+v.map(n=>clamp(n,-1e6,1e6).toFixed(1)).join(' '));pen=true;}
   }
   if(!steps.length)continue;
   const path=svgEl('path');path.setAttribute('d',steps.join(' '));path.setAttribute('class',id===s?'selected':'');p.guide.append(path);
   if(!o||!o.every(Number.isFinite))continue;p.hit.push([id,o]);
   const circle=svgEl('circle');circle.setAttribute('cx',o[0]);circle.setAttribute('cy',o[1]);circle.setAttribute('r',id===s?5:3);p.guide.append(circle);
  }
 }
 function bind(p){
  const c=p.canvas;let drag=null;
  function ring(e){
   const b=box(p),enabled=tool()==='brush'&&state.showHair&&!!bounds(),r=brushRadiusPx(b.height);
   p.ring.hidden=!enabled||e==null;if(p.ring.hidden)return;
   const parent=p.root.getBoundingClientRect();
   p.ring.style.width=p.ring.style.height=(2*r)+'px';
   p.ring.style.left=(e.clientX-parent.left)+'px';p.ring.style.top=(e.clientY-parent.top)+'px';
  }
  c.addEventListener('pointerenter',ring);c.addEventListener('pointerleave',()=>ring(null));
  c.onpointerdown=e=>{
   if(!bounds()||drag||!e.isPrimary||![0,1].includes(e.button))return;
   e.preventDefault();setCurrent(p);c.focus({preventScroll:true});
   let chosen=toolMode(p);
   if(e.button===0&&chosen==='orbit'){
    const b=box(p),h=p.hit?.find(([,v])=>Math.hypot(v[0]-e.clientX+b.left,v[1]-e.clientY+b.top)<10);
    if(h){cameras().select(h[0]);chosen='move';}
   }
   const kind=chooseGesture(e.button,e.shiftKey,e.ctrlKey,chosen,state.showHair);
   if(!kind||(named(p)&&['orbit','pan','zoom'].includes(kind)))return;
   c.setPointerCapture(e.pointerId);drag={id:e.pointerId,kind,x:e.clientX,y:e.clientY};stopSpin();ring(e);
  };
  c.onpointermove=e=>{
   ring(e);if(!drag||drag.id!==e.pointerId||!bounds())return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y,b=box(p),{kind}=drag;
   if(kind==='brush')brush({event:e,b,dx,dy,view:renderState(p)});
   else if(kind==='pan')p.s.pan=panOrbit(p.s,bounds(),aspect(p),dx,dy,b.height);
   else if(kind==='zoom')p.s.zoom=wheelZoom(p.s.zoom,dy*7,0,b.height);
   else if(kind==='move'||kind==='rotate'){
    const cam=cameras().selected();if(cam)cameras().move(editTransform(cam,frame(p),dx,dy,b.height,kind,axis));
   }else{
    p.s.angle+=dx*.009;p.s.tilt=clamp(p.s.tilt-dy*.007,-Math.PI/2,Math.PI/2);
    if(presets[p.mode])mode(p,'free');
   }
   drag.x=e.clientX;drag.y=e.clientY;fire(p);
  };
  c.onpointerup=c.onpointercancel=c.onlostpointercapture=e=>{if(drag?.id===e.pointerId)drag=null;if(e.pointerType==='touch')ring(null);};
  c.addEventListener('wheel',e=>{if(!bounds()||named(p))return;e.preventDefault();setCurrent(p);p.s.zoom=wheelZoom(p.s.zoom,e.deltaY,e.deltaMode,box(p).height);fire(p);}, {passive:false});
  c.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const k=e.code;
   if(k==='KeyG'||k==='KeyR')selectMode(k==='KeyG'?'move':'rotate');
   else if(k==='Escape')selectMode('orbit');
   else if(['KeyX','KeyY','KeyZ'].includes(k))byId('cam-stage-axis').value=axis=k.slice(3);
   else if(k==='Numpad1'||k==='Numpad3'||k==='Numpad7')mode(p,{Numpad1:'front',Numpad3:'side',Numpad7:'top'}[k]);
   else if(k==='Numpad5')mode(p,p.mode==='persp'?'free':'persp');
   else if(k==='Numpad0'&&cameras().selectedId())mode(p,named(p)?'free':cameraName(cameras().selectedId()));
   else return;e.preventDefault();
  });
 }
 function make(c,s){
  const idx=panes.length,root=el('div','scene-pane'),area=el('div','pane-frame'),toolbar=el('div','pane-tools'),pick=el('select'),close=el('button'),ring=el('span','brush-ring'),guideSvg=svgEl('svg');
  if(!idx)host.insertBefore(root,canvas);else host.append(root);root.append(area,toolbar,ring);
  const inner=el('div','pane-draw');area.append(inner);inner.append(c,guideSvg);guideSvg.classList.add('camera-guides');guideSvg.setAttribute('aria-hidden','true');
  c.tabIndex=0;c.classList.add('scene-canvas');c.setAttribute('aria-label','三维视窗。中键旋转，Shift＋中键平移，滚轮缩放，数字小键盘 1、3、7 切换视角。');
  pick.setAttribute('aria-label','切换视窗视角');close.type='button';close.textContent='×';close.setAttribute('aria-label','关闭这个视窗');toolbar.append(pick,close);ring.hidden=true;
  const p={root,canvas:c,s,pick,close,ring,guide:guideSvg,mode:'free',dirty:true,last:0};panes.push(p);
  root.addEventListener('pointerdown',()=>setCurrent(p),{capture:true});pick.onchange=()=>{const v=pick.value;setCurrent(p);if(v.startsWith('cam:'))cameras().select(v.slice(4));mode(p,v);};close.onclick=()=>remove(p);
  bind(p);const ro=new ResizeObserver(()=>{p.dirty=true;onChange();});ro.observe(c);p.ro=ro;
  return p;
 }
 function split(){
  if(!bounds()||panes.length>=4)return;
  const p=make(el('canvas'),initialOrbit());sync();mode(p,['front','side','top'][panes.length-2]);
  setCurrent(p);onChange();
 }
 function remove(p){
  if(panes.length<2)return;
  if(p===panes[0]){
   // The stable primary GPU surface survives; adopt the next pane's lens and navigation.
   const donor=panes[1];Object.assign(p.s,{angle:donor.s.angle,tilt:donor.s.tilt,pan:[...donor.s.pan],zoom:donor.s.zoom,perspective:donor.s.perspective});
   p.mode=donor.mode;p=donor;
  }
  p.ro.disconnect();releaseSurface(p.canvas);p.root.remove();panes.splice(panes.indexOf(p),1);
  if(p===current||!panes.includes(current))setCurrent(panes[0]);sync();onChange();
 }
 function merge(){
  // Keep the currently focused framing when merging (do not delete cameras).
  if(current&&current!==panes[0]){
   const s=current.s;Object.assign(panes[0].s,{angle:s.angle,tilt:s.tilt,pan:[...s.pan],zoom:s.zoom,perspective:s.perspective});panes[0].mode=current.mode;
  }
  while(panes.length>1)remove(panes.at(-1));setCurrent(panes[0]);sync();onChange();
 }
 function fit(p){
  const c=cameras().selected(),b=bounds();if(!b||named(p))return;
  const view=c?editorBounds(c,b):b;p.s.pan=b.center.map((x,i)=>view.center[i]-x);p.s.zoom=b.radius/view.radius;fire(p);
 }
 byId('split-view').onclick=split;byId('merge-views').onclick=merge;
 byId('cam-stage-toggle').onclick=()=>panes.length>1?merge():split();
 byId('cam-stage-home').onclick=()=>fit(current);
 for(const name of ['move','rotate'])byId('cam-stage-'+name).onclick=()=>selectMode(transform===name?'orbit':name);
 byId('cam-stage-axis').onchange=e=>{axis=e.target.value;};
 const main=make(canvas,state);setCurrent(main);
 return {sync,split,merge,fit:()=>fit(current),mode:id=>mode(current,id),primaryMode:id=>mode(main,id),
  aspect:()=>aspect(current),named:()=>!!named(current),current:()=>current,primaryState:()=>renderState(main),activeState:()=>renderState(current),
  capture:()=>{const s=current.s,a=aspect(current),b=bounds();return b?(pose(current)??fromOrbit(s,b,a)):null;},
  viewSelected:id=>mode(current,cameraName(id)),invalidate:()=>{for(const p of panes)p.dirty=true;},
  pointerUpdate:()=>{for(const p of panes){if(tool()!=='brush')p.ring.hidden=true;hint(p);}},
  reset:()=>{setCurrent(main);while(panes.length>1)remove(panes.at(-1));Object.assign(state,initialOrbit());mode(main,'free');selectMode('orbit');sync();},
  draw(ms,renderer,asset,moving){
   for(const [i,p] of panes.entries()){
    if(!p.canvas.isConnected||p.canvas.hidden)continue;
    if(i&&moving&&!p.dirty&&ms-p.last<45)continue;
    const s=renderState(p);
    if(i){const key=JSON.stringify([asset.revision,s.angle,s.tilt,s.zoom,s.pan,s.camera,s.width,s.light,s.showHair]);
     if(!p.dirty&&p.lastKey===key)continue;p.lastKey=key;renderer.drawEditor(s,asset,asset.bounds,p.canvas);
    }else renderer.draw(s,asset);
    if(p.dirty||moving||i===0)guide(p);p.dirty=false;p.last=ms;
   }
  }
 };
}
