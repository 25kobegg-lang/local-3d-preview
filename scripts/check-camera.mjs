import assert from 'node:assert/strict';

// Called with the same synthetic two-joint swatch as check-dynamics.
export async function checkCamera({ask,js,set,click,frame,ink,shot,base}){
 await js("document.querySelector('#camera-card summary').click()");
 await click('cam-capture');
 const ortho=await ink();
 assert.equal(ortho.bottom,base.bottom,'capturing a front view must preserve its frame');
 const locked=()=>js("document.querySelector('#spin').disabled && document.querySelector('#follow').disabled");
 assert.ok(await locked());
 await click('cam-save');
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
 await click('cam-save');
 await set('cam-ratio','9/16');await frame();
 const [pw,ph]=await dims();assert.ok(Math.abs(pw/ph-9/16)<.01);
 await set('cam-fit','VERTICAL');await set('cam-height',36);await set('cam-ry',15);
 await frame();await shot('Fiberbench_Synthetic_Camera.png');
 await set('cam-pick','2','change');
 assert.ok(Math.abs((await ink()).left-wide.left)<1);
 await set('cam-near',6);
 const clipped=await ink();
 assert.equal(clipped.magenta+clipped.green,0,'near plane removes the entire model');
 await set('cam-far',5);
 assert.ok(await js("!document.querySelector('#cam-error').hidden&&document.querySelector('#cam-save').disabled"));
 await set('cam-near',.1);await set('cam-far',4);
 const far=await ink();
 assert.equal(far.magenta+far.green,0,'far plane removes the entire model');
 await set('cam-pick','1','change');assert.equal((await ink()).bottom,base.bottom);
 await click('cam-delete');await click('front');assert.ok(!(await locked()));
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
 await drag('rail-grip',42);await drag('inspector-grip',-50);
 const wider=await size();
 assert.ok(wider[0]>original[0]+35&&wider[1]>original[1]+42&&wider[2]<original[2]-80);
 await js("document.getElementById('inspector-grip').focus()");
 await ask('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 await ask('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 assert.ok((await size())[1]<wider[1]);
 await click('reset-layout');await frame();assert.deepEqual(await size(),original);
 await js("document.querySelector('#camera-card summary').click()");
 return {wide:[w,h],portrait:[pw,ph],orthographicBottom:ortho.bottom,
  perspectiveBottom:[wide.bottom,raised.bottom],sensorShift:tele.right-shift.right,
  clipping:true,presets:true,grips:{original,wider,keyboard:true,reset:true}};
}
