import assert from 'node:assert/strict';
import {makeFixture} from '../tests/fixture.mjs';
import {countInk} from './check-dynamics.mjs';
// Bring a four-point hair almost flush with the checkered sheet.
// Positive Z is in front; negative Z must never leak through the sheet.
function offsetFixture(z){
 const bytes=makeFixture({animatedStrand:true}),jlen=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+jlen)),a=doc.accessors[doc.meshes[0].primitives[1].attributes.POSITION],v=doc.bufferViews[a.bufferView];for(let i=0;i<a.count;i++)bytes.writeFloatLE(z,28+jlen+v.byteOffset+(a.byteOffset||0)+i*12+8);return bytes;
}
export async function checkDepth({js,frame,click,set,shot,wait,baseline=false}){
 const records=[];
 for(const z of [.002,-.002]){
  const name='synthetic-depth-'+(z>0?'front':'rear')+'.glb',base64=offsetFixture(z).toString('base64');
  await js("(()=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob("+JSON.stringify(base64)+"),c=>c.charCodeAt(0))],"+JSON.stringify(name)+"));window.dispatchEvent(new DragEvent('drop',{dataTransfer:t,cancelable:true}));})()");
  for(let i=0;i<90;i++){if(await js("document.querySelector('#source-name').textContent==="+JSON.stringify(name)))break;await wait(40);}
  assert.equal(await js("document.querySelector('#source-name').textContent"),name);
  await click('front');await set('width',2);await click('cam-capture');await set('cam-type','PERSP');await set('cam-ratio','16/9');await set('cam-far',1e4);
  for(const [mode,dist,yaw] of [['PERSP',3,0],['PERSP',5,18],['PERSP',7,-28],['ORTHO',5,0]]){
   await set('cam-type',mode);await set('cam-px',dist*Math.sin(yaw*Math.PI/180));await set('cam-py',-dist*Math.cos(yaw*Math.PI/180));await set('cam-pz',.075);await set('cam-rx',90);await set('cam-ry',0);await set('cam-rz',yaw);
   const seen=[];for(const near of [.1,1e-6]){
    await set('cam-near',near);await frame();const data=await shot(null,true);const n=await js('('+countInk.toString()+')('+JSON.stringify(data)+')');seen.push(n.magenta+n.green);
   }
   if(!baseline&&mode==='PERSP'){if(z>0)assert.ok(seen.every(x=>x>10),JSON.stringify({z,mode,dist,yaw,seen}));else assert.deepEqual(seen,[0,0],'rear strand must not leak around or through the opaque sheet');}
   if(!baseline&&mode==='ORTHO'){if(z>0)assert.ok(seen.every(x=>x>10));else assert.deepEqual(seen,[0,0]);}
   records.push({depthOffset:z,mode,dist,yaw,pixelsAtNear01And1e6:seen});
  }
 }
 return records;
}
