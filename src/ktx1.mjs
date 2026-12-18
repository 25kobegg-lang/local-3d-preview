// Offline 2D KTX 1.1 reader; specification:
// https://registry.khronos.org/KTX/specs/1.0/ktxspec.v1.html
// No URI, external decoder, private extension or raw asset data ever reported.
const RGB=0x1907,RGBA=0x1908,glFormats=new Map();
const add=(gl,bw,bh,size,base,extension,rawGL,srgb=false)=>glFormats.set(gl,{bw,bh,size,base,extension,rawGL,srgb});
for(const [lin,srgb,size,base] of [[0x83f0,0x8c4c,8,RGB],[0x83f1,0x8c4d,8,RGBA],[0x83f2,0x8c4e,16,RGBA],[0x83f3,0x8c4f,16,RGBA]]){
 add(lin,4,4,size,base,'WEBGL_compressed_texture_s3tc',lin);add(srgb,4,4,size,base,'WEBGL_compressed_texture_s3tc',lin,true);
}
for(const [lin,size,base] of [[0x9274,8,RGB],[0x9276,8,RGBA],[0x9278,16,RGBA]]){
 add(lin,4,4,size,base,'WEBGL_compressed_texture_etc',lin);add(lin+1,4,4,size,base,'WEBGL_compressed_texture_etc',lin,true);
}
add(0x8d64,4,4,8,RGB,'WEBGL_compressed_texture_etc1',0x8d64);
[[4,4],[5,4],[5,5],[6,5],[6,6],[8,5],[8,6],[8,8],[10,5],[10,6],[10,8],[10,10],[12,10],[12,12]].forEach(([w,h],i)=>{
 add(0x93b0+i,w,h,16,RGBA,'WEBGL_compressed_texture_astc',0x93b0+i);add(0x93d0+i,w,h,16,RGBA,'WEBGL_compressed_texture_astc',0x93b0+i,true);
});
const bad=t=>{throw Error('KTX1 数据无效：'+t);},no=t=>{throw Error('KTX1 不支持：'+t);};
const align=n=>Math.ceil(n/4)*4;
export function readKtx1(bytes){
 if(bytes.length<68||bytes.length>64*1024*1024||![171,75,84,88,32,49,49,187,13,10,26,10].every((x,i)=>bytes[i]===x))bad('文件头或长度');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),e=v.getUint32(12,true);
 if(e!==0x04030201&&e!==0x01020304)bad('字节序');
 const u=p=>v.getUint32(p,e===0x04030201),type=u(16),ts=u(20),fmt=u(24),gl=u(28),base=u(32),width=u(36),height=u(40),kv=u(60);
 if(!width||!height||width>8192||height>8192||width*height>16777216)no('单张二维贴图最多 1600 万像素、单边最多 8192');
 if(u(44)||u(48)||u(52)!==1)no('仅处理非数组二维单面颜色纹理');
 const n=u(56)||1;
 if(n>1+Math.floor(Math.log2(Math.max(width,height)))||kv%4||kv>bytes.length-68)bad('层数或元数据长度');
 const c=glFormats.get(gl),rgb=base===RGB;
 const raw=(type===0x1401&&ts===1&&fmt===base&&((rgb&&[RGB,0x8051,0x8c41].includes(gl))||(base===RGBA&&[RGBA,0x8058,0x8c43].includes(gl))));
 if(!raw&&(!c||type!==0||fmt!==0||ts!==1||base!==c.base))no('内部格式 0x'+gl.toString(16).toUpperCase()+' 或通道/类型组合');
 let flipX=false,flipY=false,seenOrientation=false;const dec=new TextDecoder();
 for(let p=64,end=64+kv;p<end;){
  if(end-p<4)bad('键值长度');
  const len=u(p);p+=4;if(!len||len>end-p||align(len)>end-p)bad('键值超出范围');
  const entry=bytes.subarray(p,p+len),nul=entry.indexOf(0);
  if(nul<=0)bad('键名');
  if(nul===14&&dec.decode(entry.subarray(0,nul))==='KTXorientation'){
   if(seenOrientation||len-nul>40)bad('方向字段');
   const ori=/^S=([rl]),T=([du])(?:,R=[io])?\0?$/.exec(dec.decode(entry.subarray(nul+1)));
   if(!ori)no('方向字段不能解释');seenOrientation=true;flipX=ori[1]==='l';flipY=ori[2]==='u';
  }
  p+=align(len);
 }
 let p=64+kv,offset=0,stored=0;
 const channels=raw?(rgb?3:4):0;
 for(let i=0;i<n;i++){
  if(p+4>bytes.length)bad('缺少纹理层数据');
  const count=u(p);p+=4;
  const w=Math.max(1,width>>i),h=Math.max(1,height>>i),expected=raw?align(w*channels)*h:Math.ceil(w/c.bw)*Math.ceil(h/c.bh)*c.size;
  if(count!==expected||align(count)>bytes.length-p)bad('层 '+i+' 长度与尺寸不符');if(!i){offset=p;stored=count;}p+=align(count);
 }
 if(p!==bytes.length)bad('尾部长度不符');
 return {kind:raw?'ktx1-raw':'ktx1-block',gl,width,height,offset,stored,channels,flipX,flipY,linear:raw?![0x8c41,0x8c43].includes(gl):!c.srgb};
}
let workerGL;
function context(){
 if(workerGL&&!workerGL.gl.isContextLost())return workerGL;
 if(typeof OffscreenCanvas==='undefined')no('此环境无离线纹理解码画布');
 const gl=new OffscreenCanvas(1,1).getContext('webgl2',{depth:false,stencil:false,antialias:false,premultipliedAlpha:false});
 if(!gl)no('此设备没有 WebGL2 块解码支持');
 const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);no('离线块解码着色器不可用');}return s;};
 const prog=gl.createProgram();
 const vs=compile(gl.VERTEX_SHADER,'#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}');
 const fs=compile(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float;uniform highp sampler2D src;out vec4 col;void main(){col=texelFetch(src,ivec2(gl_FragCoord.xy),0);}');
 gl.attachShader(prog,vs);gl.attachShader(prog,fs);gl.linkProgram(prog);gl.deleteShader(vs);gl.deleteShader(fs);
 if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){gl.deleteProgram(prog);no('离线解码程序不可用');}
 workerGL={gl,prog};return workerGL;
}
function blocks(bytes,k){
 const {width:w,height:h}=k,{gl,prog}=context(),c=glFormats.get(k.gl);
 let fmt=c.rawGL;if(!gl.getExtension(c.extension)){
  if(fmt===0x8d64&&gl.getExtension('WEBGL_compressed_texture_etc'))fmt=0x9274;
  else no('本机 GPU 不支持 0x'+k.gl.toString(16).toUpperCase()+' 的块解码');
 }
 if(w>gl.getParameter(gl.MAX_TEXTURE_SIZE)||h>gl.getParameter(gl.MAX_TEXTURE_SIZE))no('超出本机 GPU 尺寸');
 const src=gl.createTexture(),dst=gl.createTexture(),fbo=gl.createFramebuffer();
 try{
  gl.bindTexture(gl.TEXTURE_2D,dst);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,dst,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)no('离屏解码缓冲区不可用');
  gl.bindTexture(gl.TEXTURE_2D,src);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.compressedTexImage2D(gl.TEXTURE_2D,0,fmt,w,h,0,bytes.subarray(k.offset,k.offset+k.stored));
  if(gl.getError()!==gl.NO_ERROR)no('本机不接受该块格式或尺寸 0x'+k.gl.toString(16).toUpperCase());
  gl.viewport(0,0,w,h);gl.useProgram(prog);gl.disable(gl.DITHER);gl.drawArrays(gl.TRIANGLES,0,3);
  const out=new Uint8Array(4*w*h);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,out);
  if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)no('离线 GPU 解码失败');return out;
 }finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);gl.deleteFramebuffer(fbo);gl.deleteTexture(src);gl.deleteTexture(dst);}
}
export function decodeKtx1Pixels({bytes,ktx:k}){
 if(k.kind==='ktx1-block')return blocks(bytes,k);
 const {width:w,height:h,channels:c,offset}=k,stride=align(w*c);
 if(c===4)return bytes.subarray(offset,offset+k.stored);
 const out=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const a=offset+y*stride+x*3,b=(y*w+x)*4;out[b]=bytes[a];out[b+1]=bytes[a+1];out[b+2]=bytes[a+2];out[b+3]=255;
 }
 return out;
}