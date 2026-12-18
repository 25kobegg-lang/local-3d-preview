
export async function checkViewSuite({ask,js,click,set,frame,middle,ink,shot}){
 const count=()=>js("document.querySelectorAll('.scene-pane').length"),choose=async(i,v)=>{await js("(()=>{const s=document.querySelectorAll('.pane-tools select')["+i+"];s.value="+JSON.stringify(v)+";s.dispatchEvent(new Event('change'))})()");await frame();};
 const modes=()=>js("Array.from(document.querySelectorAll('.pane-tools select'),s=>s.value)"),cams=()=>js("document.querySelectorAll('#scene-list button').length");
 const ok=(x,msg)=>{if(!x)throw Error(msg);};
 ok(await count()===1,'initial single viewport');for(const m of ['side','top','persp','front']){await choose(0,m);ok((await modes())[0]===m&&await count()===1,'single preset '+m);}
 await click('out-add');const first=(await modes())[0];await set('cam-type','PERSP');await set('cam-ratio','16/9');await set('cam-fit','HORIZONTAL');await set('cam-width',36);await set('cam-fov',60);
 ok(Math.abs(await js("+document.querySelector('#cam-lens').value")-31.17691454)<.001,'FOV edits lens');
 await set('cam-lens',50);ok(Math.abs(await js("+document.querySelector('#cam-fov').value")-39.5977527)<.001,'lens edits horizontal FOV');
 await set('cam-fov-axis','V');ok(Math.abs(await js("+document.querySelector('#cam-fov').value")-22.89519)<.01,'vertical axis');await set('cam-fov-axis','H');
 await click('cam-save');const second=(await modes())[0];ok(second!==first&&await cams()===2,'two camera objects');
 await click('split-view');await frame();await choose(1,'side');await click('cam-stage-rotate');await set('cam-stage-axis','Z','change');
 const angle=()=>js("+document.querySelector('#cam-rz').value");const r0=await angle();await middle('secondary',21,2);ok(Math.abs(await angle()-r0)>2,'rotate selected camera inside secondary side view');
 ok((await modes())[0]===second&&(await modes())[1]==='side','independent second viewport');
 await click('cam-stage-rotate');await click('split-view');await click('split-view');await frame();ok(await count()===4,'four optional panes');ok(await js("document.querySelector('#split-view').disabled"),'no fifth pane');
 await choose(3,'top');await js("document.querySelectorAll('.pane-tools button')[1].click()");ok(await count()===3,'close one pane');
 await choose(2,'top');await click('merge-views');await frame();ok(await count()===1&&(await modes())[0]==='top'&&await cams()===2,'merge preserves focus and named cameras');
 await choose(0,first);await click('split-view');await choose(1,second);await js("document.querySelectorAll('.pane-tools button')[0].click()");await frame();ok(await count()===1&&(await modes())[0]===second,'closing primary promotes remaining camera');
 await js("document.querySelector('#scene-list button').click()");ok((await modes())[0]===second,'outliner selection does not switch viewport');
 await click('out-delete');ok(await cams()===1&&(await modes())[0]===second,'remove first camera only');
 await choose(0,second);await set('cam-rx',90);await set('cam-ry',0);await set('cam-pz',.075);await set('cam-far',10000);await set('cam-type','PERSP');
 const samples=[];
 for(const [dist,yaw] of [[3,0],[5,18],[7,-28]]){
  const a=yaw*Math.PI/180;await set('cam-px',dist*Math.sin(a));await set('cam-py',-dist*Math.cos(a));await set('cam-rz',yaw);
  await set('cam-near',.1);const normal=await ink();await set('cam-near',.000001);const tight=await ink();
  ok(normal.magenta>3&&normal.green>3,'perspective camera lost textured hair at '+dist);
  ok(Math.abs(normal.magenta-tight.magenta)<=2&&Math.abs(normal.green-tight.green)<=2,'clip precision changed visible colored pixels');
  samples.push({distance:dist,yaw,near:[.1,1e-6],hairPixels:[normal.magenta+normal.green,tight.magenta+tight.green]});
 }
 await set('cam-type','ORTHO');await set('cam-near',.1);const ortho=await ink();ok(ortho.green>0&&ortho.magenta>0,'orthographic comparison');
 await choose(0,second);await click('split-view');await choose(1,'side');await shot('Fiberbench_Viewports_Synthetic.png');await choose(0,second);await click('merge-views');await click('out-delete');await click('front');
 return {countOnLoad:1,optionalMax:4,mergePreservesSelectedView:true,closePrimaryPromotes:true,independentViews:true,axisRotation:true,fovRoundTrip:true,perspective:samples,orthoHairPixels:ortho.magenta+ortho.green};
}
