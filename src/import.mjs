import {imageFormat} from './ktx-info.mjs';
import {MAX_BYTES,MAX_META,parseGLB,parseDocument} from './glb.mjs';
import {convertForeign} from './foreign.mjs';

const extension=f=>f.name.toLowerCase().match(/\.(\w+)$/)?.[1];
const mainTypes=['glb','gltf','fbx','obj','stl'];
const key=s=>s.normalize('NFC').toLowerCase();
const fail=message=>{throw Error(message);};
const magic=b=>b[0]===103&&b[1]===108&&b[2]===84&&b[3]===70;
const checkSize=n=>{if(n>MAX_BYTES)fail('本次文件总计超过 120 MiB，请减小模型或贴图。');};

// This is a lookup in a map of user-selected files, never a filesystem or network path.
function resolver(files){
 const entries=new Map(),cache=new Map();
 for(const f of files){
  const name=key(f.name);
  if(entries.has(name))fail('选择了重名文件，请先移除重复项。');
  entries.set(name,f);
 }
 return async (uri,required=false)=>{
  if(typeof uri!=='string')fail('资源路径格式无效。');
  let path=uri;
  try{path=decodeURIComponent(path);}catch{/* A literal percent is valid in some filenames. */}
  path=path.trim().replaceAll('\\','/');
  if(/^(?:\/\/|(?![A-Za-z]:\/)[a-z][a-z0-9+.-]*:)/i.test(path))fail('已拒绝外部链接。请改用本地相对路径并一并选择资源。');
  const name=key(path.split('/').at(-1)), f=entries.get(name);
  if(!f){if(required)fail('缺少本地 .bin 或图片，请将主模型和配套文件一并选择。');return null;}
  if(!cache.has(f))cache.set(f,new Uint8Array(await f.arrayBuffer()));
  return cache.get(f);
 };
}
async function gltf(file,local){
 if(file.size>MAX_META)fail('glTF 文档超过 48 MiB，请导出二进制 GLB。');
 let j;
 try{j=JSON.parse(await file.text());}catch{fail('glTF JSON 无法解析。');}
 if(!j||j.asset?.version!=='2.0')fail('需要 glTF 2.0 文件。');
 const blocks=[],origins=[];
 let bytes=0;
 function append(block){
  const start=bytes;bytes=(bytes+block.length+3)&~3;checkSize(bytes);
  blocks.push({block,start});return start;
 }
 const views=j.bufferViews??=[];
 for(const [field,cap] of [['buffers',4096],['bufferViews',262144],['images',1024]]){
  const v=j[field]??[];
  if(!Array.isArray(v))fail(field+' 必须是数组。');
  if(v.length>cap)fail(field+' 有 '+v.length+' 项，超过 '+cap+' 项上限。');
 }
 for(const buf of j.buffers??[]){
  const {uri,byteLength}=buf;
  let contents;
  const data=/^data:application\/(?:octet-stream|gltf-buffer);base64,/i.exec(uri);
  if(data){
   try{contents=Uint8Array.from(atob(uri.slice(data[0].length)),c=>c.charCodeAt(0));}
   catch{fail('内嵌 BIN 数据无效。');}
  }else contents=await local(uri,true);
  if(!Number.isInteger(byteLength)||byteLength<0||byteLength>contents.length)fail('BIN 数据不完整，请重新选择同一份导出的配套文件。');
  origins.push({start:append(contents.subarray(0,byteLength)),size:byteLength});
 }
 for(const v of views){
  const o=origins[v.buffer],n=v.byteLength,a=v.byteOffset??0;
  if(!Number.isInteger(v.buffer)||!o||!Number.isInteger(n)||n<0||!Number.isInteger(a)||a<0||a+n>o.size)fail('glTF 缓冲区范围越界。');
  v.buffer=0;v.byteOffset=o.start+a;
 }
 for(const im of j.images??[]){
  if(im.uri===undefined||im.uri.startsWith('data:'))continue;
  const b=await local(im.uri,true);
  im.mimeType=imageFormat(b)??'application/octet-stream';
  im.bufferView=views.push({buffer:0,byteOffset:append(b),byteLength:b.length})-1;
  delete im.uri;
 }
 j.buffers=[{byteLength:bytes}];
 const b=new Uint8Array(bytes);
 for(const {block,start} of blocks)b.set(block,start);
 return parseDocument({j,b});
}
export async function importLocal(input){
 const files=Array.from(input);
 if(!files.length||files.length>1024)fail('请一次选择一个主模型，含附件不超过 1024 项。');
 checkSize(files.reduce((n,f)=>n+f.size,0));
 const candidates=files.filter(f=>mainTypes.includes(extension(f)));
 // Some mobile file providers return an extensionless or .bin GLB with generic MIME.
 if(!candidates.length&&files.length===1&&magic(new Uint8Array(await files[0].slice(0,4).arrayBuffer())))candidates.push(files[0]);
 if(candidates.length!==1)fail('请一次选择一个主模型（GLB、glTF、FBX、OBJ、STL），可以附带贴图、MTL 或 BIN。');
 const file=candidates[0],type=extension(file),local=resolver(files.filter(f=>f!==file));
 let model;
 if(!file.size)fail('文件为空，请先确认文件已完整下载。');
 if(type==='gltf')model=await gltf(file,local);
 else if(['fbx','obj','stl'].includes(type))model=await convertForeign(type,file,files.filter(f=>extension(f)==='mtl'),local);
 // This compatibility pass is for local GLB preview only, not the strict
 // glTF parser or the standalone structure report.
 else model=parseGLB(await file.arrayBuffer(),{allowStripRestart:true});
 return {model,name:file.name};
}
