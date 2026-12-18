import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {checkCamera} from './check-camera.mjs';
import {makeFixture,checker} from '../tests/fixture.mjs';

// Count pixels from the actual rendered canvas, not just enabled UI controls.
// The synthetic checker is orange/teal. Its strand starts magenta and ends green.
export async function countInk(data){
 const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
 const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
 const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d');
 ctx.drawImage(image,0,0);image.close();
 const pixels=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
 let magenta=0,green=0,red=0,left=0,right=0,row=0,greenRow=0,bottom=-1;
 for(let i=0;i<pixels.length;i+=4){
  const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
  if(r>150&&b>150&&g<80){magenta++;left+=(i/4)%ctx.canvas.width;row+=Math.floor((i/4)/ctx.canvas.width);}
  if(g>170&&r<70&&b<70){green++;right+=(i/4)%ctx.canvas.width;greenRow+=Math.floor((i/4)/ctx.canvas.width);}
  if(r>165&&g<70&&b<70)red++;
  // The lower checker edge belongs to the immobile base joint.
  if(g>95&&Math.abs((i/4)%ctx.canvas.width-ctx.canvas.width*.36)<8&&i/4<.94*ctx.canvas.width*ctx.canvas.height)
   bottom=Math.floor((i/4)/ctx.canvas.width);
 }
 return {magenta,green,red,bottom,left:left/(magenta||1),right:right/(green||1),row:row/(magenta||1),tipRow:greenRow/(green||1)};
}

export async function checkDynamics({ask,js,wait,file,rootNode,temp,shot}){
 const name='dynamic-swatch.glb',model=path.join(temp,name),map=path.join(temp,'single.png');
 const red=[255,0,0,255];
 await fs.writeFile(model,makeFixture({animatedStrand:true}));
 await fs.writeFile(map,checker(red,red));
 const png=(await ask('DOM.querySelector',{nodeId:rootNode,selector:'#hair-png'})).nodeId;
 const until=async(expression,message)=>{
  for(let i=0;i<120;i++){
   if(await js(expression))return;
   await wait(35);
  }
  throw Error(message+': '+await js("document.querySelector('#error').textContent"));
 };
 const click=id=>js("document.getElementById('"+id+"').click()");
 const set=(id,value,event='input')=>js("(()=>{const e=document.getElementById('"+id+"');e.value='"+value+"';e.dispatchEvent(new Event('"+event+"',{bubbles:true}))})()");
 const frame=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
 const ink=async()=>{
  await frame();
  return js("("+countInk.toString()+")('"+await shot(null,true)+"')");
 };
 const tip=()=>js("Number(document.querySelector('#sim-info').dataset.tip)");
 const state=()=>js("({...document.querySelector('#sim-info').dataset})");
 const names=()=>js("Array.from(document.querySelector('#clip').options,o=>o.textContent)");
 const time=()=>js("Number(document.querySelector('#time').value)");
 await ask('DOM.setFileInputFiles',{nodeId:file,files:[model]});
 await until("document.querySelector('#source-name').textContent==='dynamic-swatch.glb'",'static GLB import');
 assert.deepEqual(await names(),['Synthetic lift','Synthetic glide']);
 assert.equal(await js("document.querySelector('#time').max"),'2');
 assert.ok(await js("!document.querySelector('#sim-enable').checked&&!document.querySelector('#hair-replace').disabled"));
 await click('front'); await set('width',2);
 const base=await ink();
 assert.ok(base.magenta>20&&base.green>20&&base.right>base.left,JSON.stringify(base));
 await click('hair-toggle');
 const hidden=await ink();
 assert.equal(hidden.magenta+hidden.green,0);
 await click('hair-toggle');
 await set('sim-gravity',0);await click('sim-enable');await frame();
 const info=await state();
 assert.deepEqual([info.chainCount,info.pointCount,info.enabled],['1','4','true']);
 assert.ok(await tip()<1e-6);
 await set('time',1);
 const lift=await ink();
 assert.ok(lift.magenta>20&&lift.green>20&&lift.row<base.row-20,'textured lift');
 assert.ok(base.bottom>0&&lift.bottom===base.bottom,'a moving arm must not move the camera: '+base.bottom+' to '+lift.bottom);
 assert.ok(await js("!document.querySelector('#follow').checked&&document.querySelector('#loop').checked"));
 await click('follow');const tracked=await ink();
 assert.ok(tracked.bottom>base.bottom+10,'explicit tracking keeps a changing pose in view');
 await click('follow');
 assert.equal((await ink()).bottom,base.bottom);
 const camera=await checkCamera({ask,js,set,click,frame,ink,shot,base});
 await set('clip',1,'change');
 assert.equal(await time(),0);
 assert.equal(await js("document.querySelector('#time').max"),'1');
 await set('time',.5);
 const glide=await ink(),pose=await state();
 assert.ok(glide.magenta>20&&glide.green>20&&glide.left>base.left+20,'textured glide');
 assert.ok(Math.abs(Number(pose.rootTravel)-.32)<1e-5&&Number(pose.rootError)<1e-5&&Number(pose.segmentError)<1e-5);
 await set('sim-gravity',1.75);
 await until("+document.querySelector('#sim-info').dataset.tip>.07",'gravity displacement');
 const gravity=await tip(),bent=await ink();
 assert.ok(bent.magenta>20&&bent.green>20&&bent.row>glide.row+1,'gravity bends the textured strand');
 await click('loop');await set('time',.96);await click('play');
 await until("document.querySelector('#play').getAttribute('aria-pressed')==='false'",'play once stops at final key');
 assert.equal(await time(),1);assert.equal((await ink()).bottom,base.bottom);
 await click('play');await until("+document.querySelector('#time').value<.8",'replay from the beginning');
 await click('loop');await set('time',.96);await click('play');
 await until("+document.querySelector('#time').value<.8",'playback should wrap');
 const moving=await ink();
 assert.ok(moving.magenta>20&&moving.green>20,'texture visible during playback and gravity');
 await click('play');
 const paused=await time();await wait(90);assert.equal(await time(),paused);
 await click('play');await set('clip',0,'change');
 await until("+document.querySelector('#time').value>.02",'clip changed during playback');
 await until("document.querySelector('#fps').textContent.includes('fps')",'frame rate during playback');
 await set('time',.625);
 assert.equal(await js("document.querySelector('#play').getAttribute('aria-pressed')"),'false');
 assert.equal(await time(),.625);
 await ask('DOM.setFileInputFiles',{nodeId:png,files:[map]});
 await until("!document.querySelector('#hair-restore').disabled",'PNG replacement');
 await click('play');
 const replaced=await ink();
 assert.ok(replaced.red>40&&replaced.magenta+replaced.green===0,JSON.stringify(replaced));
 await click('play');
 await ask('DOM.setFileInputFiles',{nodeId:png,files:[model]});
 await until("document.querySelector('#error').textContent.includes('PNG')",'reject invalid texture');
 assert.ok((await ink()).red>40,'a failed PNG should not clear the last valid binding');
 await click('hair-restore');
 const restored=await ink();
 assert.ok(restored.magenta>20&&restored.green>20&&restored.red===0,'restore original texture');
 await click('sim-enable');await set('time',0);await set('sim-gravity',0);
 assert.ok((await ink()).magenta>20);
 await click('sim-enable');await frame();
 const center=()=>js("(()=>{const r=document.querySelector('#view').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
 const mouse=async(shift=false)=>{
  const {x,y}=await center();
  const dispatch=(type,offset)=>ask('Input.dispatchMouseEvent',{
   type,x,y:y+offset,button:'left',buttons:type==='mouseReleased'?0:1,modifiers:shift?8:0,clickCount:1
  });
  await dispatch('mousePressed',20);await dispatch('mouseMoved',0);await dispatch('mouseReleased',0);
  await frame();
 };
 await set('sim-strength',0);await mouse(true);
 const muted=await tip();
 assert.ok(muted<1e-6);
 await set('sim-strength',200);await mouse(true);assert.equal(Number((await state()).brushes||0),0,'unarmed Shift-drag never brushes');await click('front');await click('sim-brush');await mouse(false);
 const ring=await js("(()=>{const r=document.querySelector('.scene-pane .brush-ring'),c=document.querySelector('#view');return [r.hidden,r.getBoundingClientRect().width,c.getBoundingClientRect().height]})()");assert.ok(!ring[0]&&ring[1]>40&&Math.abs(ring[1]-.32*ring[2])<4,'armed circle matches brush footprint');
 const strong=await tip();
 assert.ok(strong>1e-4&&Number((await state()).brushes)>0,'armed brush bends at full strength');
 await click('sim-enable');await click('sim-enable');await click('sim-brush');
 await mouse(false);
 const regular=await tip();
 assert.ok(regular>1e-4&&Number((await state()).brushes)>0,'brush button + plain drag');
 await click('sim-brush');
 assert.equal(await js("document.querySelector('#sim-brush').getAttribute('aria-pressed')"),'false');assert.ok(await js("document.querySelector('.scene-pane .brush-ring').hidden"));
 await click('sim-enable');await click('sim-enable');await click('sim-brush');
 await ask('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:true});
 await ask('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await frame();
 const {x,y}=await center();
 const touch=(type,offset)=>ask('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+offset,id:1}]});
 await touch('touchStart',28);await touch('touchMove',0);await touch('touchEnd',0);await frame();
 const finger=await tip();
 assert.ok(finger>1e-4&&Number((await state()).brushes)>0,'touch emulation should reach the solver');
 await ask('Emulation.setTouchEmulationEnabled',{enabled:false});
 await ask('Emulation.clearDeviceMetricsOverride');
 await click('remove');
 const motionName='synthetic-motion.glb',motionPath=path.join(temp,motionName);
 await fs.writeFile(motionPath,makeFixture({animatedStrand:true,motion:true}));
 await ask('DOM.setFileInputFiles',{nodeId:file,files:[motionPath]});
 await until("document.querySelector('#source-name').textContent==='synthetic-motion.glb'",'motion GLB import');
 await click('front');await set('width',2);await set('sim-gravity',0);
 const readBend=async name=>{
  await set('clip',2,'change');await set('time',0);
  await click('play');
  // Sample the solver during the moving section, before a slow screenshot can
  // advance this clip onto its stationary plateau at t=.5. Keep the original
  // motion/tip thresholds and independently verify actual rendered pixels.
  const metric=await js(`new Promise((resolve,reject)=>{
    let best=null;const start=performance.now(),sample=()=>{
      const t=Number(document.querySelector('#time').value);
      const current={...document.querySelector('#sim-info').dataset};
      if(t>=.08&&t<.5&&(!best||+current.tip>+best.tip))best=current;
      if(t>=.30&&best)return resolve(best);
      if(performance.now()-start>3500)return reject(Error('no moving frames sampled'));
      requestAnimationFrame(sample);
    };sample();
  })`);
  const rendered=await ink();
  assert.ok(rendered.magenta>20&&rendered.green>20,'single texture must remain visible');
  await shot(name);
  await click('play');await frame();
  return {delta:rendered.tipRow-rendered.row,motion:+metric.motion||0,tip:+metric.tip,
   brushes:+metric.brushes||0,rootError:+metric.rootError||0,segmentError:+metric.segmentError||0};
 };
 const noMotion=await readBend('Fiberbench_Synthetic_NoInertia.png');
 await click('sim-enable');await set('sim-inertia',100);
 const withMotion=await readBend('Fiberbench_Synthetic_Inertia.png');
 assert.equal(withMotion.brushes,0,'animation-only test must not use brush pointer input');
 assert.ok(withMotion.motion>.05&&withMotion.tip>.02,JSON.stringify(withMotion));
 assert.ok(withMotion.delta-noMotion.delta>8,JSON.stringify({noMotion,withMotion}));
 assert.equal(withMotion.rootError,0);
 assert.ok(withMotion.segmentError<1e-6);
 await set('time',.49);const scrubbed=await ink(),scrubState=await state();
 assert.equal(+scrubState.motion,0);
 assert.ok(Math.abs((scrubbed.tipRow-scrubbed.row)-noMotion.delta)<2,'seek clears inertial history, not UV');
 await set('sim-inertia',0);
 const mutedMotion=await readBend(null);
 assert.equal(mutedMotion.motion,0);
 assert.ok(Math.abs(mutedMotion.delta-noMotion.delta)<2);
 await click('remove');
 assert.ok(await js("document.querySelector('#timeline').hidden&&document.querySelector('#clip').options.length===0&&document.querySelector('#hair-restore').disabled&&document.querySelector('#sim-enable').disabled&&!document.querySelector('#sim-enable').checked"));
 return {camera,passiveMotion:{noMotion,withMotion,mutedMotion},base,lift,glide,gravity,bent,moving,replaced,restored,rootError:+pose.rootError,
  segmentError:+pose.segmentError,brush:{muted,strong,regular,emulatedTouch:finger},
  distinctClips:true,playPause:true,scrub:true,loop:true,playOnce:true,followBottom:tracked.bottom,invalidMapRetained:true,unload:true};
}
