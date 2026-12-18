import { checkViewSuite } from './check-views.mjs';
import assert from 'node:assert/strict';

// Called with the same synthetic two-joint swatch as check-dynamics.
export async function checkCamera({ask,js,set,click,frame,ink,shot,base}){
 const middle=async(id,dx,dy,{button='left',shift=false}={})=>{
  const loc=await js("(()=>{const c=document.querySelector('"+(id==='secondary'?'.scene-pane:nth-of-type(2) canvas':'#'+id)+"');c.scrollIntoView({block:'nearest'});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
  for(const type of ['mousePressed','mouseMoved','mouseReleased'])await ask('Input.dispatchMouseEvent',{
   type,x:loc.x+(type==='mousePressed'?0:dx),y:loc.y+(type==='mousePressed'?0:dy),
   button,buttons:type==='mouseReleased'?0:button==='middle'?4:1,modifiers:shift?8:0,clickCount:1
  });
  await frame();
 };
 await set('time',0);
 await middle('view',37,0,{button:'middle',shift:true});
 const panned=await ink();
 assert.ok(Math.abs(panned.left-base.left-37)<4,'Shift + middle translates instead of orbiting');
 assert.ok(Math.abs(panned.right-panned.left-(base.right-base.left))<3,'pan preserves apparent size');
 await click('pan-view');await middle('view',-19,0);
 const byTool=await ink();
 assert.ok(Math.abs(byTool.left-panned.left+19)<4,'dedicated Pan tool accepts a left drag');
 await click('pan-view');await click('reset-view');await click('front');
 assert.equal((await ink()).bottom,base.bottom);
 await js("document.querySelector('#camera-card summary').click()");
 await click('cam-capture');
 const ortho=await ink();
 assert.equal(ortho.bottom,base.bottom,'capturing a front view must preserve its frame');
 const locked=()=>js("document.querySelector('#spin').disabled && document.querySelector('#follow').disabled");
 assert.ok(await locked());
 await set('cam-name','Synthetic original');await set('cam-ratio','16/9');
 const aWide=await ink(),aDims=await js("(()=>{const c=document.getElementById('view');return [c.width,c.height]})()");
 assert.ok(Math.abs(aDims[0]/aDims[1]-16/9)<.01);
 await click('cam-save');
 await set('cam-name','Synthetic portrait');
 assert.deepEqual(await js("Array.from(document.querySelector('#cam-pick').options).slice(1).map(o=>o.textContent)"),['Synthetic original','Synthetic portrait']);
 await set('cam-type','PERSP');
 await set('cam-px',0);await set('cam-py',-5);await set('cam-pz',.075);
 await set('cam-rx',90);await set('cam-ry',0);await set('cam-rz',0);
 await set('cam-lens',50);await set('cam-ratio','16/9');await set('time',0);
 const dims=()=>js("(()=>{const c=document.getElementById('view');return [c.width,c.height]})()");
 const wide=await ink(),[w,h]=await dims();
 assert.ok(Math.abs(w/h-16/9)<.01,'expected 16:9, got '+w+'x'+h);
 assert.ok(wide.magenta>10&&wide.green>10,JSON.stringify(wide));
 await set('time',1);
 const raised=await ink();
 assert.equal(raised.bottom,wide.bottom,'changing pose moved the custom camera');
 assert.ok(raised.row<wide.row-5);
 await set('time',0);
 await set('cam-lens',60);const tele=await ink();
 assert.ok(tele.left<wide.left-10,'a longer lens magnifies this left-of-center strand');
 await set('cam-shiftX',.08);const shift=await ink();
 assert.ok(Math.abs((tele.right-shift.right)-.08*w)<4,'sensor shift uses fitted frame width: '+JSON.stringify({w,tele,shift,wide}));
 await set('cam-shiftX',0);await set('cam-lens',50);
 await set('cam-ratio','CUSTOM');await set('cam-frame-width',800);await set('cam-frame-height',1000);await frame();
 const [pw,ph]=await dims();assert.ok(Math.abs(pw/ph-.8)<.01);
 await set('cam-frame-height',0);
 assert.ok(await js("!document.querySelector('#cam-error').hidden"));
 assert.deepEqual(await dims(),[pw,ph],'invalid frame retains last valid camera');
 await set('cam-frame-height',1000);
 await set('cam-ratio','9/16');await frame();
 const [bW,bH]=await dims();assert.ok(Math.abs(bW/bH-9/16)<.01);
 await click('cam-stage-toggle');await frame();
 const cameraX=()=>js("+document.querySelector('#cam-px').value");
 assert.ok(await js("document.querySelectorAll('.scene-pane').length===2 && document.querySelectorAll('.scene-canvas')[1].width>32 && document.querySelectorAll('.camera-guides')[1].querySelector('path').getAttribute('d').length>12"));
 const secondary=await js("document.querySelectorAll('.scene-canvas')[1].toDataURL()");
 const beforeMove=await ink(),x0=await cameraX();
 await middle('secondary',-22,10,{button:'middle'});
 assert.equal(await cameraX(),x0,'ordinary secondary orbit does not move the render camera');
 assert.notEqual(await js("document.querySelectorAll('.scene-canvas')[1].toDataURL()"),secondary);
 await click('cam-stage-move');
 const currentTime=()=>js("+document.querySelector('#time').value");
 await set('time',.25);await click('play');
 const beforeDrag=await currentTime();
 await middle('secondary',16,0);
 assert.ok(await js("document.querySelector('#play').getAttribute('aria-pressed')==='true'"));
 assert.ok(await currentTime()>beforeDrag,'moving a camera in the second view does not pause or reset playback');
 await click('play');await set('time',0);
 const x1=await cameraX(),afterMove=await ink();
 assert.ok(Math.abs(x1-x0)>.01,'drag changes active Blender camera position');
 assert.ok(Math.abs(afterMove.left-beforeMove.left)>3,'main camera preview responds immediately');
 await shot('Fiberbench_Synthetic_Camera_Edit.png');
 await click('cam-stage-toggle');
 assert.ok(await js("document.querySelectorAll('.scene-pane').length===1"));
 await set('cam-pick','1','change');
 assert.deepEqual(await ink(),aWide,'camera B drag must not edit camera A');
 assert.deepEqual(await dims(),aDims);
 await set('cam-pick','2','change');await frame();
 assert.deepEqual(await dims(),[bW,bH]);
 assert.equal(await cameraX(),x1,'second camera edits are retained without changing the first');
 await set('cam-px',0);await set('cam-py',-5);await set('cam-pz',.075);
 await set('cam-ratio','16/9');
 assert.ok(Math.abs((await ink()).left-wide.left)<1);
 await set('cam-near',6);
 const clipped=await ink();
 assert.equal(clipped.magenta+clipped.green,0,'near plane removes the entire model');
 await set('cam-far',5);
 assert.ok(await js("!document.querySelector('#cam-error').hidden&&document.querySelector('#cam-save').disabled"));
 await set('cam-near',.1);await set('cam-far',4);
 const far=await ink();
 assert.equal(far.magenta+far.green,0,'far plane removes the entire model');
 await set('cam-pick','1','change');assert.deepEqual(await ink(),aWide);
 await click('cam-delete');await click('cam-delete');await click('front');assert.ok(!(await locked()));
 const multiView=await checkViewSuite({ask,js,click,set,frame,middle,ink,shot});
 await set('time',1);
 const size=()=>js("['rail','inspector','view'].map(id=>document.getElementById(id).getBoundingClientRect().width)");
 const original=await size();
 const drag=async(id,dx)=>{
  const loc=await js("(()=>{const r=document.getElementById('"+id+"').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+100}})()");
  for(const type of ['mousePressed','mouseMoved','mouseReleased'])await ask('Input.dispatchMouseEvent',{
   ...loc,type,x:loc.x+(type==='mousePressed'?0:dx),button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1
  });
  await frame();
 };
 await set('time',.35);await click('play');
 const beforeResize=await currentTime();
 await drag('rail-grip',42);await drag('inspector-grip',-50);
 assert.ok(await js("document.querySelector('#play').getAttribute('aria-pressed')==='true'"));
 assert.ok(await currentTime()>beforeResize,'panel resize does not pause or reset playback');
 await click('play');await set('time',1);
 const wider=await size();
 assert.ok(wider[0]>original[0]+35&&wider[1]>original[1]+42&&wider[2]<original[2]-80);
 await js("document.getElementById('inspector-grip').focus()");
 await ask('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 await ask('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 assert.ok((await size())[1]<wider[1]);
 await click('reset-layout');await frame();assert.deepEqual(await size(),original);
 await js("document.querySelector('#camera-card summary').click()");
 return {multiView,wide:[w,h],portrait:[bW,bH],customFrame:[pw,ph],orthographicBottom:ortho.bottom,pan:true,namedCameras:true,secondaryCameraEditing:true,playbackDuringCameraEdit:true,playbackDuringResize:true,
  perspectiveBottom:[wide.bottom,raised.bottom],sensorShift:tele.right-shift.right,
  clipping:true,presets:true,grips:{original,wider,keyboard:true,reset:true}};
}
