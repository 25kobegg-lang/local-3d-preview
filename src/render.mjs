import {sceneShaders} from './shaders.mjs';
import {poseScene} from './glb.mjs';
import {bounds} from './math.mjs';

const half=(x)=>Math.min(1,Math.max(0,x));
const aim=(v,d=0)=>Number.isFinite(v)?v:d;
const rgba=[1,1,1,1];
function solidArray(o){
 const n=o.pos.length/3,b=new Float32Array(n*12);
 for(let i=0;i<n;i++){
  const z=i*12;b.set(o.pos.subarray(i*3,i*3+3),z);
  if(o.normal)b.set(o.normal.subarray(i*3,i*3+3),z+3);else b[z+5]=1;
  if(o.uv)b.set(o.uv.subarray(i*2,i*2+2),z+6);
  if(o.color){for(let j=0;j<4;j++)b[z+8+j]=j<o.colorComponents?half(o.color[i*o.colorComponents+j]):1;}
  else b.set(rgba,z+8);
 }
 return b;
}
function hairArray(o,mat){
 const n=o.indices.length/2,b=new Float32Array(n*14);
 for(let i=0;i<n;i++){
  const k=i*14,l=o.indices[i*2],r=o.indices[i*2+1];
  b.set(o.pos.subarray(l*3,l*3+3),k);b.set(o.pos.subarray(r*3,r*3+3),k+3);
  for(let v=0;v<2;v++){const id=v?r:l;for(let c=0;c<4;c++)b[k+6+v*4+c]=(o.color&&c<o.colorComponents?half(o.color[id*o.colorComponents+c]):1)*mat.factor[c];}
 }
 return b;
}
export async function createRenderer(canvas,{onError=()=>{}}={}){
 if(!navigator.gpu)throw Error('此浏览器没有可用的 WebGPU。请在本机 Chrome 或 Edge 打开 localhost 页面。');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
 if(!adapter)throw Error('浏览器未找到 WebGPU 适配器。请检查硬件加速或公司浏览器策略。');
 const d=await adapter.requestDevice(),info=adapter.info??{};
 const meta={api:'WebGPU',vendor:info.vendor??'',architecture:info.architecture??'',device:info.device??'',fallback:info.isFallbackAdapter??null};
 const ctx=canvas.getContext('webgpu');if(!ctx)throw Error('不能初始化 WebGPU 画布。');
 const format=navigator.gpu.getPreferredCanvasFormat();
 ctx.configure({device:d,format,alphaMode:'opaque',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
 d.addEventListener('uncapturederror',e=>onError(e.error.message));
 d.lost.then(e=>onError('GPU 已断开：'+e.message+'。刷新后重试。'));
 const w=d.createShaderModule({label:'Fiberbench | local preview',code:sceneShaders});
 const log=await w.getCompilationInfo(),bad=log.messages.find(v=>v.type==='error');
 if(bad)throw Error('着色器验证失败：第 '+bad.lineNum+' 行 '+bad.message);
 const cfg={format:'depth24plus',depthCompare:'less',depthWriteEnabled:true};
 const vAt=[['float32x3',0],['float32x3',12],['float32x2',24],['float32x4',32]].map(([format,offset],shaderLocation)=>({format,offset,shaderLocation}));
 const add={operation:'add',srcFactor:'one',dstFactor:'one'},rev={operation:'add',srcFactor:'zero',dstFactor:'one-minus-src-alpha'};
 const [solid,hair,post]=await Promise.all([
  d.createRenderPipelineAsync({label:'Standard triangle mesh preview',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'meshVertex',buffers:[{arrayStride:48,attributes:vAt}]},fragment:{module:w,entryPoint:'meshPixel',targets:[{format:'rgba16float'}]},depthStencil:cfg}),
  d.createRenderPipelineAsync({label:'Subpixel antialiased strand preview',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'hairVertex'},fragment:{module:w,entryPoint:'hairPixel',targets:[{format:'rgba16float',blend:{color:add,alpha:add}},{format:'rgba16float',blend:{color:rev,alpha:rev}}]},depthStencil:{...cfg,depthWriteEnabled:false,depthCompare:'less-equal'}}),
  d.createRenderPipelineAsync({label:'Preview canvas composite',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'screenVertex'},fragment:{module:w,entryPoint:'screenPixel',targets:[{format}]}})
 ]);
 const un=d.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const group0=[solid,hair,post].map(p=>d.createBindGroup({layout:p.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:un}}]}));
 function upload(a,use,name){if(a.byteLength>d.limits.maxBufferSize||((use&GPUBufferUsage.STORAGE)!==0&&a.byteLength>d.limits.maxStorageBufferBindingSize))throw Error('此 GPU 缓冲区上限不足，试试较小的 GLB。');
  const p=d.createBuffer({label:name,size:a.byteLength,usage:use|GPUBufferUsage.COPY_DST});d.queue.writeBuffer(p,0,a);return p;}
 const blank=d.createTexture({size:[1,1],format:'rgba8unorm-srgb',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
 d.queue.writeTexture({texture:blank},new Uint8Array([255,255,255,255]),{bytesPerRow:4,rowsPerImage:1},[1,1]);
 async function bitmap(x){
  const im=await createImageBitmap(new Blob([x.bytes],{type:x.mime}),{colorSpaceConversion:'default',premultiplyAlpha:'none'});
  let t;
  try{
   if(im.width>d.limits.maxTextureDimension2D||im.height>d.limits.maxTextureDimension2D)throw Error('内嵌纹理超过显卡尺寸上限。');
   t=d.createTexture({size:[im.width,im.height],format:'rgba8unorm-srgb',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
   d.queue.copyExternalImageToTexture({source:im},{texture:t,colorSpace:'srgb',premultipliedAlpha:false},[im.width,im.height]);
   return t;
  }catch(err){t?.destroy();throw err;}finally{im.close();}
 }
 const wrap=x=>x===33071?'clamp-to-edge':x===33648?'mirror-repeat':'repeat';
 function materialGroup(m,tx,manage){
  const u=upload(new Float32Array([...m.factor,m.rough,m.metal,m.alpha==='BLEND'?.5:m.cut,0,m.unlit?1:0,m.alpha==='OPAQUE'?0:1,0,0]),GPUBufferUsage.UNIFORM,'material settings');
  manage.push(u);const nearest=(x)=>[9728,9984,9986].includes(x)?'nearest':'linear';
  const s=d.createSampler({addressModeU:wrap(m.sampler.wrapS),addressModeV:wrap(m.sampler.wrapT),magFilter:nearest(m.sampler.magFilter),minFilter:nearest(m.sampler.minFilter)});
  return d.createBindGroup({layout:solid.getBindGroupLayout(1),entries:[{binding:0,resource:{buffer:u}},{binding:1,resource:s},{binding:2,resource:tx.createView()}]});
 }
 async function scene(model){
  const resources=[];
  try{
   const imgs=new Map(),matBinds=new Map();
   for(const id of new Set(model.primitives.filter(x=>x.topology==='triangles').map(x=>x.material))){
    const m=model.materials[id];let tx=blank;
    if(m.image>=0){if(!imgs.has(m.image)){const b=await bitmap(model.images[m.image]);imgs.set(m.image,b);resources.push(b);}tx=imgs.get(m.image);}
    matBinds.set(id,materialGroup(m,tx,resources));
   }
   const posed=poseScene(model),b=bounds(posed),records=[];
   posed.forEach((o,i)=>{
    if(o.topology==='triangles'){
     const v=upload(solidArray(o),GPUBufferUsage.VERTEX,'mesh vertex data'),ix=upload(o.indices,GPUBufferUsage.INDEX,'mesh indices');
     resources.push(v,ix);records.push({id:i,topology:o.topology,v,ix,len:o.indices.length,bind:matBinds.get(o.material)});
    }else{
     const v=upload(hairArray(o,model.materials[o.material]),GPUBufferUsage.STORAGE,'source line segments');
     resources.push(v);const bind=d.createBindGroup({layout:hair.getBindGroupLayout(1),entries:[{binding:3,resource:{buffer:v}}]});
     records.push({id:i,topology:o.topology,v,bind,len:o.indices.length/2});
    }
   });
   return {model,bounds:b,records,setPose:(clip,time)=>{
    const fresh=poseScene(model,clip,time);
    for(const x of records){const o=fresh[x.id];d.queue.writeBuffer(x.v,0,x.topology==='triangles'?solidArray(o):hairArray(o,model.materials[o.material]));}
   },release:()=>{for(const a of resources)a.destroy();}};
  }catch(e){for(const a of resources)a.destroy();throw e;}
 }
 let rt=null;
 function targets(){
  const size=[canvas.width,canvas.height];
  if(rt&&rt.size[0]===size[0]&&rt.size[1]===size[1])return rt;
  if(rt)for(const a of [rt.body,rt.hair,rt.reveal,rt.depth])a.texture.destroy();
  const tex=(fmt)=>{const a=d.createTexture({size,format:fmt,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});return {texture:a,view:a.createView()};};
  const body=tex('rgba16float'),hr=tex('rgba16float'),reveal=tex('rgba16float'),depth=tex('depth24plus');
  const compose=d.createBindGroup({layout:post.getBindGroupLayout(1),entries:[{binding:4,resource:body.view},{binding:5,resource:hr.view},{binding:6,resource:reveal.view}]});
  rt={size,body,hair:hr,reveal,depth,compose};return rt;
 }
 function pixels(){
  const rect=canvas.getBoundingClientRect(),ratio=Math.min(1.60,Math.max(1,window.devicePixelRatio||1));
  const w=Math.min(2560,Math.max(2,Math.round(rect.width*ratio))),h=Math.min(1600,Math.max(2,Math.round(rect.height*ratio)));
  if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
  return ratio;
 }
 function draw(state,asset){
  if(!asset)return;
  const scalePx=pixels(), f=targets(), [w0,h0]=f.size;
  const {center,radius}=asset.bounds,aspect=w0/h0,zoom=Math.max(.1,aim(state.zoom,1));
  const yr=radius*(aspect>=1?1.11:1.11/aspect)/zoom;
  const hairW=Math.max(.06,Math.min(3,aim(state.width,.73)))*scalePx;
  d.queue.writeBuffer(un,0,new Float32Array([aim(state.angle),aim(state.tilt,.11),yr,aspect,...center,1,w0,h0,hairW,aim(state.light,1),state.showHair?1:0,0,0,0]));
  const cmd=d.createCommandEncoder();
  const att=(view,clr)=>({view,loadOp:'clear',storeOp:'store',clearValue:clr});
  const depthAttach={view:f.depth.view,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'};
  const p0=cmd.beginRenderPass({label:'Opaque model',colorAttachments:[att(f.body.view,[0,0,0,0])],depthStencilAttachment:depthAttach});
  p0.setPipeline(solid);p0.setBindGroup(0,group0[0]);
  for(const item of asset.records){
   if(item.topology!=='triangles')continue;
   p0.setBindGroup(1,item.bind);p0.setVertexBuffer(0,item.v);p0.setIndexBuffer(item.ix,'uint32');p0.drawIndexed(item.len);
  }
  p0.end();
  const h=cmd.beginRenderPass({label:'Hair coverage and order-independent transparency',colorAttachments:[att(f.hair.view,[0,0,0,0]),att(f.reveal.view,[1,1,1,1])],depthStencilAttachment:{view:f.depth.view,depthReadOnly:true}});
  h.setPipeline(hair);h.setBindGroup(0,group0[1]);
  if(state.showHair)for(const item of asset.records){if(item.topology!=='lines')continue;h.setBindGroup(1,item.bind);h.draw(6,item.len);}
  h.end();
  const q=cmd.beginRenderPass({label:'Visual preview',colorAttachments:[att(ctx.getCurrentTexture().createView(),[0,0,0,1])]});
  q.setPipeline(post);q.setBindGroup(0,group0[2]);q.setBindGroup(1,f.compose);q.draw(3);q.end();
  d.queue.submit([cmd.finish()]);
 }
 return {scene,draw,meta,png:(asset,state)=>{draw(state,asset);return canvas.toDataURL('image/png');},wait:()=>d.queue.onSubmittedWorkDone()};
}

