import {decodeKtx2} from './ktx-decode.mjs';
import {sceneShaders} from './shaders.mjs';
import {poseScene} from './glb.mjs';
import {bounds,framePose} from './math.mjs';
import {projection,orbitView} from './camera.mjs';

import {drawBatches,packBatch} from './batches.mjs';
import {lineBuffers,linePositions,readLinePNG} from './line-texture.mjs';
import {createStrandSimulation} from './strand-sim.mjs';
const aim=(v,d=0)=>Number.isFinite(v)?v:d;
export async function createRenderer(canvas,{onError=()=>{},editorCanvas=null}={}){
 if(!navigator.gpu)throw Error('此浏览器没有可用的 WebGPU。请在本机 Chrome 或 Edge 打开 localhost 页面。');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
 if(!adapter)throw Error('浏览器未找到 WebGPU 适配器。请检查硬件加速或公司浏览器策略。');
 const d=await adapter.requestDevice(),info=adapter.info??{};
 const meta={api:'WebGPU',vendor:info.vendor??'',architecture:info.architecture??'',device:info.device??'',fallback:info.isFallbackAdapter??null};
 const format=navigator.gpu.getPreferredCanvasFormat();
 function context(c){
  const ctx=c.getContext('webgpu');if(!ctx)throw Error('不能初始化 WebGPU 画布。');
  ctx.configure({device:d,format,alphaMode:'opaque',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
  return ctx;
 }
 const primary={canvas,ctx:context(canvas),rt:null,limits:[2560,1600,1.60]};
 // Both views share the GPU, scene records, textures and pose/physics upload.
 const surfaces=new Map();
 function editorSurface(c){if(!surfaces.has(c))surfaces.set(c,{canvas:c,ctx:null,rt:null,limits:[1280,900,1.25]});return surfaces.get(c);}
 d.addEventListener('uncapturederror',e=>onError(e.error.message));
 d.lost.then(e=>onError('GPU 已断开：'+e.message+'。刷新后重试。'));
 const w=d.createShaderModule({label:'Fiberbench | local preview',code:sceneShaders});
 const log=await w.getCompilationInfo(),bad=log.messages.find(v=>v.type==='error');
 if(bad)throw Error('着色器验证失败：第 '+bad.lineNum+' 行 '+bad.message);
 const cfg={format:'depth32float',depthCompare:'greater',depthWriteEnabled:true};
 const vAt=[['float32x3',0],['float32x3',12],['float32x2',24],['float32x4',32]].map(([format,offset],shaderLocation)=>({format,offset,shaderLocation}));
 const add={operation:'add',srcFactor:'one',dstFactor:'one'},rev={operation:'add',srcFactor:'zero',dstFactor:'one-minus-src-alpha'};
 const [solid,hair,post]=await Promise.all([
  d.createRenderPipelineAsync({label:'Standard triangle mesh preview',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'meshVertex',buffers:[{arrayStride:48,attributes:vAt}]},fragment:{module:w,entryPoint:'meshPixel',targets:[{format:'rgba16float'}]},depthStencil:cfg}),
  d.createRenderPipelineAsync({label:'Subpixel antialiased strand preview',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'hairVertex'},fragment:{module:w,entryPoint:'hairPixel',targets:[{format:'rgba16float',blend:{color:add,alpha:add}},{format:'rgba16float',blend:{color:rev,alpha:rev}}]},depthStencil:{...cfg,depthWriteEnabled:false,depthCompare:'greater-equal'}}),
  d.createRenderPipelineAsync({label:'Preview canvas composite',layout:'auto',primitive:{topology:'triangle-list'},vertex:{module:w,entryPoint:'screenVertex'},fragment:{module:w,entryPoint:'screenPixel',targets:[{format}]}})
 ]);
 const un=d.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const group0=[solid,hair,post].map(p=>d.createBindGroup({layout:p.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:un}}]}));
 function upload(a,use,name){if(a.byteLength>d.limits.maxBufferSize||((use&GPUBufferUsage.STORAGE)!==0&&a.byteLength>d.limits.maxStorageBufferBindingSize))throw Error('此 GPU 缓冲区上限不足，试试较小的模型。');
  const p=d.createBuffer({label:name,size:a.byteLength,usage:use|GPUBufferUsage.COPY_DST});d.queue.writeBuffer(p,0,a);return p;}
 const blank=d.createTexture({size:[1,1],format:'rgba8unorm-srgb',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
 d.queue.writeTexture({texture:blank},new Uint8Array([255,255,255,255]),{bytesPerRow:4,rowsPerImage:1},[1,1]);
 async function bitmap(x){
  if(x.ktx){
   const {width,height}=x;if(width>d.limits.maxTextureDimension2D||height>d.limits.maxTextureDimension2D)throw Error('超出 GPU 纹理尺寸上限。');
   const rgba=await decodeKtx2(x),size=[width,height];
   const tex=d.createTexture({size,format:'rgba8unorm-srgb',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
   try{d.queue.writeTexture({texture:tex},rgba,{bytesPerRow:4*width,rowsPerImage:height},size);return tex;}
   catch(e){tex.destroy();throw e;}
  }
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
 function imageSampler(s={}){
  const nearest=x=>[9728,9984,9986].includes(x)?'nearest':'linear';
  return d.createSampler({addressModeU:wrap(s.wrapS),addressModeV:wrap(s.wrapT),magFilter:nearest(s.magFilter),minFilter:nearest(s.minFilter)});
 }
 function materialGroup(m,tx,manage){
  const u=upload(new Float32Array([...m.factor,m.rough,m.metal,m.alpha==='BLEND'?.5:m.cut,0,m.unlit?1:0,m.alpha==='OPAQUE'?0:1,0,0]),GPUBufferUsage.UNIFORM,'material settings');
  manage.push(u);
  const s=imageSampler(m.sampler);
  return d.createBindGroup({layout:solid.getBindGroupLayout(1),entries:[{binding:0,resource:{buffer:u}},{binding:1,resource:s},{binding:2,resource:tx.createView()}]});
 }
 async function scene(model){
  const resources=[];
  try{
   const imgs=new Map(),matBinds=new Map();
   let decodedTextures=0,ktxTextures=0,ktx1Textures=0,textureFallback=0;const textureIssues=[];
   async function getImage(index){
    if(index===undefined||index<0)return null;
    if(!imgs.has(index)){
     let tex=null;
     try{tex=await bitmap(model.images[index]);resources.push(tex);decodedTextures++;if(model.images[index].ktx)ktxTextures++;if(model.images[index].mime==='image/ktx')ktx1Textures++;}
     catch(e){textureFallback++;if(model.images[index]?.mime==='image/ktx'&&textureIssues.length<8)textureIssues.push('图像 '+index+'：'+(e.message.startsWith('KTX1')?e.message:'KTX1 解码失败'));}
     imgs.set(index,tex);
    }
    return imgs.get(index);
   }
   for(const p of model.primitives){
    if(p.topology!=='triangles')continue;
    const key=p.material+':'+!!p.uv;if(matBinds.has(key))continue;
    const m=model.materials[p.material];
    const tx=p.uv?((await getImage(m.image))??(await getImage(m.fallbackImage))??blank):blank;
    matBinds.set(key,materialGroup(m,tx,resources));
   }
   const posed=poseScene(model),b=bounds(posed),records=[];
   const store=(a,usage,label)=>{
    const buffer=upload(a,usage,label);
    resources.push(buffer);
    return buffer;
   };
   let texturedLines=0,uvLines=0,totalLines=0;
   for(const batch of drawBatches(posed)){
    const {topology,material}=batch;
    if(topology==='triangles'){
     const {vertices,indices}=packBatch(batch,posed,model.materials);
     const v=store(vertices,GPUBufferUsage.VERTEX,'mesh vertex data');
     const ix=store(indices,GPUBufferUsage.INDEX,'mesh indices');
     records.push({batch,topology,v,ix,len:indices.length,bind:matBinds.get(material+':'+!!posed[batch.ids[0]].uv),scratch:vertices});
     continue;
    }
    const m=model.materials[material];
    const {positions,indices,attributes,hasUV}=lineBuffers(batch,posed,model.materials);
    const v=store(positions,GPUBufferUsage.STORAGE,'line positions');
    const attr=store(attributes,GPUBufferUsage.STORAGE,'line colors and UV');
    const ix=store(indices,GPUBufferUsage.STORAGE,'line indices');
    const mode=store(new Float32Array([+hasUV,m.alpha==='MASK'?2:m.alpha==='BLEND'?1:0,m.cut??.5,m.unlit?1:0]),GPUBufferUsage.UNIFORM,'line sampling');
    const sampler=imageSampler(m.sampler);
    const tx=hasUV?((await getImage(m.image))??(await getImage(m.fallbackImage))):null;
    totalLines+=batch.count/2;
    if(hasUV)uvLines+=batch.count/2;
    if(tx)texturedLines+=batch.count/2;
    const bindTexture=texture=>d.createBindGroup({layout:hair.getBindGroupLayout(1),entries:[
     {binding:1,resource:sampler},{binding:2,resource:texture.createView()},{binding:3,resource:{buffer:v}},
     {binding:7,resource:{buffer:attr}},{binding:8,resource:{buffer:ix}},{binding:9,resource:{buffer:mode}}
    ]});
    const original=bindTexture(tx??blank);
    records.push({batch,topology,v,len:indices.length/2,scratch:positions,bind:original,original,bindTexture,hasUV});
   }
   let current=posed,simulation=null,replacement=null,generation=0,revision=0,released=false;
   let framedClip=-1,anchor=null,follow=false;
   const writeLines=p=>{
    revision++;
    for(const x of records)if(x.topology==='lines')
     d.queue.writeBuffer(x.v,0,linePositions(x.batch,p,x.scratch));
   };
   function restoreLines(){
    generation++;revision++;
    for(const x of records)if(x.hasUV)x.bind=x.original;
    replacement?.destroy();replacement=null;
   }
   async function replaceLines(file){
    if(!uvLines)throw Error('毛发线段没有 TEXCOORD_0，无法替换贴图。');
    const request=++generation,src=await readLinePNG(file);
    if(released||request!==generation)return;
    const next=await bitmap(src);
    if(released||request!==generation){next.destroy();return;}
    // Keep the previous image and all bind groups valid until the new set is ready.
    try{
     const groups=records.filter(x=>x.hasUV).map(x=>[x,x.bindTexture(next)]);
     for(const [x,bind] of groups)x.bind=bind;
    }catch(err){next.destroy();throw err;}
    replacement?.destroy();replacement=next;revision++;
    return {width:src.width,height:src.height};
   }
   return {model,bounds:b,records,textureStats:{imageResults:[...imgs].map(([index,tx])=>({index,status:tx?'decoded':'failed'})),decodedTextures,ktxTextures,ktx1Textures,textureIssues,textureFallback,totalLines,uvLines,texturedLines},
    get revision(){return revision;},get hasReplacement(){return replacement!==null;},replaceLines,restoreLines,
    setFollow:enabled=>{
     follow=!!enabled;revision++;
     if(anchor)framePose(b,current,anchor,follow);
    },
    setPose:(clip,time)=>{
     revision++;current=poseScene(model,clip,time,current);
     anchor=framePose(b,current,clip===framedClip?anchor:null,follow);
     framedClip=clip;
     for(const x of records)if(x.topology==='triangles')
      d.queue.writeBuffer(x.v,0,packBatch(x.batch,current,model.materials,false,x.scratch).vertices);
     if(!simulation)writeLines(current);
    },
    setSimulation:enabled=>{
     if(!enabled){if(simulation){simulation=null;writeLines(current);}return {enabled:false,count:0};}
     const s=createStrandSimulation(current);
     simulation=s.count?s:null;
     return {enabled:!!simulation,count:s.count,points:s.points,skipped:s.skipped,reason:s.reason};
    },
    stepSimulation:(dt,opts)=>{
     if(!simulation)return null;
     const {posed,...result}=simulation.step(current,dt,opts);writeLines(posed);
     return result;
    },
    release:()=>{released=true;simulation=null;restoreLines();for(const a of resources)a.destroy();}
   };
  }catch(e){for(const a of resources)a.destroy();throw e;}
 }
 function releaseTargets(surface){
  const f=surface.rt;
  if(f)for(const target of [f.body,f.hair,f.reveal,f.depth])target.texture.destroy();
  surface.rt=null;
 }
 function targets(surface){
  const size=[surface.canvas.width,surface.canvas.height],rt=surface.rt;
  if(rt&&rt.size[0]===size[0]&&rt.size[1]===size[1])return rt;
  releaseTargets(surface);
  const tex=fmt=>{const a=d.createTexture({size,format:fmt,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});return {texture:a,view:a.createView()};};
  const body=tex('rgba16float'),hr=tex('rgba16float'),reveal=tex('rgba16float'),depth=tex('depth32float');
  const compose=d.createBindGroup({layout:post.getBindGroupLayout(1),entries:[{binding:4,resource:body.view},{binding:5,resource:hr.view},{binding:6,resource:reveal.view}]});
  return surface.rt={size,body,hair:hr,reveal,depth,compose};
 }
 function pixels({canvas,limits}){
  const [maxW,maxH,maxRatio]=limits,rect=canvas.getBoundingClientRect();
  const ratio=Math.min(maxRatio,Math.max(1,window.devicePixelRatio||1),maxW/rect.width,maxH/rect.height);
  const w=Math.min(maxW,Math.max(2,Math.round(rect.width*ratio))),h=Math.min(maxH,Math.max(2,Math.round(rect.height*ratio)));
  if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
  return ratio;
 }
 function draw(state,asset,surface=primary,viewBounds=asset?.bounds){
  if(!asset||!surface)return;
  const ctx=surface.ctx??=context(surface.canvas);
  const scalePx=pixels(surface), f=targets(surface), [w0,h0]=f.size;
  const aspect=w0/h0,hairW=Math.max(.06,Math.min(3,aim(state.width,.73)))*scalePx;
  const cam=state.camera?projection(state.camera,aspect):null;
  const {position,right,up,back,halfX,halfY}=cam??orbitView(state,viewBounds,aspect);
  const depth=cam?back.reduce((sum,n,i)=>sum+n*(position[i]-asset.bounds.center[i]),0):0;
  // Keep hair shading tied to model depth rather than non-linear device Z.
  const unit=halfY*(cam?.perspective?Math.max(cam.near,Math.abs(depth)):1);
  d.queue.writeBuffer(un,0,new Float32Array([
   aim(state.angle),aim(state.tilt),unit,aspect, ...position,depth, w0,h0,hairW,aim(state.light,1),
   +state.showHair,+asset.hasReplacement,+!!cam,+!!cam?.perspective,
   ...right,halfX, ...up,halfY, ...back,cam?.depthFactor??1,
   ...(cam?.shift??[0,0]),cam?.near??0,cam?.far??1
  ]));
  const cmd=d.createCommandEncoder();
  const att=(view,clr)=>({view,loadOp:'clear',storeOp:'store',clearValue:clr});
  const depthAttach={view:f.depth.view,depthClearValue:0,depthLoadOp:'clear',depthStoreOp:'store'};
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
 function clearEditor(c=editorCanvas){
  const editor=surfaces.get(c);if(!editor)return;surfaces.delete(c);
  releaseTargets(editor);editor.ctx?.unconfigure();editor.ctx=null;
  editor.canvas.width=editor.canvas.height=2;
 }
 function clear(){
  releaseTargets(primary);canvas.width=canvas.height=2;for(const c of [...surfaces.keys()])clearEditor(c);
 }
 return {scene,draw,meta,clear,clearEditor,drawEditor:(state,asset,b,c=editorCanvas)=>draw(state,asset,editorSurface(c),b),
  png:(asset,state,c=canvas)=>{const surface=c===canvas?primary:editorSurface(c);draw(state,asset,surface);return c.toDataURL('image/png');},wait:()=>d.queue.onSubmittedWorkDone()};

}
