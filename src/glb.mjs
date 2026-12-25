import {collapsedFourPointStrips} from './ribbon-lines.mjs';
import {readKtx1} from './ktx1.mjs';
import {imageFormat,readKtx2} from './ktx-info.mjs';
import {I,mul,trs,slerp,normalMatrix,unit} from './math.mjs';

export const MAX_BYTES=120*1024*1024;
const MAX_DECODED=168*1024*1024,MAX_ELEMENTS=12_000_000,MAX_DRAW_INDICES=6_000_000;
const INDEX_MAX={5121:0xff,5123:0xffff,5125:0xffffffff};
const TYPES={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
const FORMATS={5120:[1,'getInt8'],5121:[1,'getUint8'],5122:[2,'getInt16'],5123:[2,'getUint16'],5125:[4,'getUint32'],5126:[4,'getFloat32']};
const E=x=>{throw Error(x)};
const int=(x,n)=>Number.isInteger(x)&&x>=0&&x<=n;
const slot=(a,i,what)=>int(i,a.length-1)?a[i]:E(what+'引用无效。');
const checkNumber=(x,limit=1e8)=>Number.isFinite(x)&&Math.abs(x)<=limit;
const vec=(x,n,def)=>x===undefined?[...def]:Array.isArray(x)&&x.length===n&&x.every(v=>checkNumber(v))?[...x]:E('变换或材质的向量无效。');
// Collection ceilings are independent from cumulative decoded data / draw budgets.
const list=(x,n,path)=>{
 if(x===undefined)return [];
 if(!Array.isArray(x))E(path+' 必须是数组，实际类型为 '+(x===null?'null':typeof x)+'。');
 if(x.length>n)E(path+' 有 '+x.length+' 项，超过 '+n+' 项上限。请合并同材质网格或分批导出。');
 return x;
};
const MAX_NODES=65536,MAX_RECORDS=262144,MAX_PARTS=131072;
export const MAX_META=48*1024*1024;
const clamp01=x=>Math.min(1,Math.max(0,x));
const matscale=(x,def)=>x===undefined?def:checkNumber(x)?clamp01(x):E('材质参数无效。');
const normalize=(x,t)=>{
 switch(t){case 5120:return Math.max(x/127,-1);case 5121:return x/255;case 5122:return Math.max(x/32767,-1);case 5123:return x/65535;default:E('不支持的归一化属性类型。');}
};

function unpack(payload){
 const raw=payload instanceof ArrayBuffer?new Uint8Array(payload):ArrayBuffer.isView(payload)?new Uint8Array(payload.buffer,payload.byteOffset,payload.byteLength):E('需要 GLB 文件字节。');
 if(raw.length<20||raw.length>MAX_BYTES)E('GLB 文件无效或超出 120 MiB 上限。');
 const d=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
 if(d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==raw.length)E('GLB 文件头不正确：要求 glTF 二进制 2.0。');
 let off=12,j=null,b=null,count=0;
 while(off<raw.length){
  if(off+8>raw.length||count>128)E('GLB 数据块头损坏。');
  const size=d.getUint32(off,true),type=d.getUint32(off+4,true);off+=8;
  if(size%4||off+size>raw.length)E('GLB 数据块长度错误。');
  let bytes=raw.subarray(off,off+size);
  if(count===0&&type!==0x4e4f534a)E('GLB 第一个数据块必须是 JSON。');
  if(type===0x4e4f534a){
   if(j)E('GLB JSON 数据块重复。');
   if(size>MAX_META)E('GLB JSON 元数据过大：'+size+' 字节，限 '+MAX_META+' 字节。');
   try{j=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{E('GLB JSON 无法解析。');}
  }
  if(type===0x004e4942){if(b||count!==1)E('GLB 二进制数据块顺序错误。');b=bytes;}
  off+=size;count++;
 }
 if(!j||typeof j!=='object'||typeof j.asset?.version!=='string'||j.asset.version.split('.')[0]!=='2')E('GLB 缺少有效 glTF 2.0 资产版本。');
 return {j,b:b??new Uint8Array(0)};
}
export function imageDimensions(b,mime){
 const u=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(mime==='image/png'){
  if(b.length<33||u.getUint32(0)!==0x89504e47||u.getUint32(4)!==0x0d0a1a0a||u.getUint32(12)!==0x49484452)E('内嵌 PNG 格式不正确。');
  return [u.getUint32(16),u.getUint32(20)];
 }
 if(mime==='image/jpeg'){
  if(b[0]!==255||b[1]!==216)E('内嵌 JPEG 格式不正确。');
  for(let p=2,steps=0;p+9<b.length&&steps<4096;steps++){
   if(b[p++]!==255)break;while(p<b.length&&b[p]===255)p++;
   const mark=b[p++];if(mark===0xd9||mark===0xda)break;
   if(mark===0x01||(mark>=0xd0&&mark<=0xd7))continue;
   if(p+2>b.length)break;
   const len=u.getUint16(p);if(len<2||p+len>b.length)break;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(mark)&&len>=8)return [u.getUint16(p+5),u.getUint16(p+3)];
   p+=len;
  }
  E('无法读取内嵌 JPEG 尺寸。');
 }
 E('无法按 PNG 或 JPEG 读取图像尺寸。');
}
function makeIndices(raw,mode,n,budget,marker,allowRestart){
 const ix=raw??Uint32Array.from({length:n},(_,i)=>i);
 const invalid=()=>E('网格索引越界。');
 let restarted=false;
 for(const i of ix){
  if(allowRestart&&i===marker&&i>=n)restarted=true;
  else if(!int(i,n-1)||i===marker)invalid();
 }
 const checkBudget=size=>{if(size>budget)E('绘制索引过多。');};
 if(mode===4||mode===1){
  if(ix.length%(mode===4?3:2))E('网格索引长度和拓扑不匹配。');
  checkBudget(ix.length);return {indices:ix,restarted:false};
 }
 const arity=mode>=4?3:2;
 const runSize=length=>Math.max(0,length-arity+1)*arity+(mode===2&&length>=2?2:0);
 // Validate every run and compute the bounded allocation before writing anything.
 // A single terminator is permitted at the end; leading/empty/short runs are not.
 function runs(visit){
  let start=0,count=0;
  for(let end=0;end<=ix.length;end++){
   if(end<ix.length&&ix[end]!==marker)continue;
   if(end===ix.length&&start===end)break;
   if(end-start<arity)invalid();
   visit(start,end);count++;start=end+1;
  }
  // One trailing max value alone isn't evidence of multiple strips.
  if(count<2)invalid();
 }
 let size=0;
 if(restarted)runs((a,b)=>{size+=runSize(b-a);checkBudget(size);});
 else{size=runSize(ix.length);checkBudget(size);}
 const indices=new Uint32Array(size);
 let cursor=0;
 function expand(from,to){
  if(to-from<arity)return;
  if(arity===2){
   for(let j=from;j+1<to;j++){indices[cursor++]=ix[j];indices[cursor++]=ix[j+1];}
   if(mode===2){indices[cursor++]=ix[to-1];indices[cursor++]=ix[from];}
  }else{
   for(let j=from;j+2<to;j++){
    const odd=(j-from)&1;
    indices[cursor++]=mode===6?ix[from]:ix[j+odd];
    indices[cursor++]=mode===6?ix[j+1]:ix[j+1-odd];
    indices[cursor++]=ix[j+2];
   }
  }
 }
 if(restarted)runs(expand);else expand(0,ix.length);
 return {indices,restarted};
}
export function derivedNormals(p,ix){
 const out=new Float32Array(p.length);
 for(let j=0;j<ix.length;j+=3){
  const a=ix[j]*3,b=ix[j+1]*3,c=ix[j+2]*3,x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2],u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
  for(const k of [a,b,c]){out[k]+=y*w-z*v;out[k+1]+=z*u-x*w;out[k+2]+=x*v-y*u;}
 }
 for(let j=0;j<out.length;j+=3){let d=Math.hypot(out[j],out[j+1],out[j+2]);if(d>1e-9){out[j]/=d;out[j+1]/=d;out[j+2]/=d;}else out[j+2]=1;}
 return out;
}
export function parseGLB(payload,{hairAdapters={},allowStripRestart=false}={}){
 return parseDocument(unpack(payload),{hairAdapters,allowStripRestart});
}
export function parseDocument({j,b},{hairAdapters={},allowStripRestart=false}={}){
 if(!j||typeof j!=='object'||j.asset?.version!=='2.0')E('需要有效的 glTF 2.0 文件。');
 if(!(b instanceof Uint8Array)||b.length>MAX_BYTES)E('无效或过大的模型缓冲区。');
 const warnings=new Set();let decoded=0;
 const supported=['KHR_materials_unlit','KHR_texture_basisu','KHR_texture_transform'];
 for(const n of list(j.extensionsRequired,128,'extensionsRequired'))if(!supported.includes(n))E('未支持的必需扩展：'+String(n).slice(0,70)+'。请导出标准无压缩 GLB。');
 for(const n of list(j.extensionsUsed,128,'extensionsUsed'))if(!supported.includes(n))warnings.add('非必需扩展未应用：'+String(n).slice(0,70));
 const buffs=list(j.buffers,1,'buffers');
 if(buffs.some(x=>x.uri!==undefined))E('发现外部缓冲区链接；仅支持 GLB 内嵌二进制。');
 if(buffs.length&&!int(buffs[0].byteLength,b.length))E('GLB 内嵌缓冲区长度无效。');
 const viewDefs=list(j.bufferViews,MAX_RECORDS,'bufferViews'),accDefs=list(j.accessors,MAX_RECORDS,'accessors'),cache=new Map();
 const getView=i=>{
  const v=slot(viewDefs,i,'缓冲区');const start=v.byteOffset??0,L=v.byteLength;
  if(v.buffer!==0||!int(start,b.length)||!int(L,b.length-start)||start+L>(buffs[0]?.byteLength??0))E('缓冲区范围越界。');
  return {v,data:new DataView(b.buffer,b.byteOffset+start,L),bytes:b.subarray(start,start+L)};
 };
 function readAt(reader,type,arity,count,offset,stride,out){
  const fmt=FORMATS[type], [unit,fn]=fmt;
  if(!int(offset,reader.byteLength)||!int(stride,252)||stride<arity*unit||stride%unit||
   (count&&offset+(count-1)*stride+arity*unit>reader.byteLength))E('访问器数据长度越界。');
  for(let r=0;r<count;r++)for(let c=0;c<arity;c++)out[r*arity+c]=reader[fn](offset+r*stride+c*unit,true);
 }
 function acc(i,expected,mode='float'){
  const d=slot(accDefs,i,'访问器'),key=i+':'+mode;
  if(expected&&d.type!==expected)E('访问器属性维度不符：'+expected+'。');
  if(cache.has(key))return cache.get(key);
  const arity=TYPES[d.type],fmt=FORMATS[d.componentType],len=arity*d.count,t=d.componentType;
  if(!arity||!fmt||!int(d.count,MAX_ELEMENTS)||!d.count||len>MAX_ELEMENTS||decoded+len*4>MAX_DECODED)E('访问器属性类型或长度超限。');
  if(mode==='uint'&&(![5121,5123,5125].includes(t)||d.normalized))E('索引属性必须是未归一化的无符号整数。');
  const out=mode==='uint'?new Uint32Array(len):new Float32Array(len); decoded+=len*4;
  if(d.bufferView!==undefined){const q=getView(d.bufferView);readAt(q.data,t,arity,d.count,d.byteOffset??0,q.v.byteStride??arity*fmt[0],out);}
  if(d.sparse){
   const s=d.sparse,n=s.count,it=s.indices?.componentType;
   if(!int(n,d.count)||!n||![5121,5123,5125].includes(it))E('稀疏访问器无效。');
   const ib=getView(s.indices.bufferView),vb=getView(s.values?.bufferView);
   const ix=new Uint32Array(n),vals=mode==='uint'?new Uint32Array(n*arity):new Float32Array(n*arity);
   readAt(ib.data,it,1,n,s.indices.byteOffset??0,FORMATS[it][0],ix);
   readAt(vb.data,t,arity,n,s.values.byteOffset??0,arity*fmt[0],vals);
   for(let k=0,last=-1;k<n;k++){if(ix[k]<=last||ix[k]>=d.count)E('稀疏访问器索引顺序或范围无效。');last=ix[k];out.set(vals.subarray(k*arity,(k+1)*arity),arity*last);}
  }
  if(d.normalized)for(let j=0;j<out.length;j++)out[j]=normalize(out[j],t);
  if(mode!=='uint')for(const x of out)if(!checkNumber(x))E('模型包含无效或超范围的浮点数。');
  cache.set(key,out);return out;
 }
 let totalPixels=0,skippedImages=0;
 const images=list(j.images,1024,'images').map((o,i)=>{
  let bytes,declared=o?.mimeType;
  if(o?.uri!==undefined){
   if(typeof o.uri!=='string')E('图像链接无效。');
   const p=/^data:([A-Za-z0-9/+.-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(o.uri);
   if(!p){
    if(!o.uri.startsWith('data:'))E('发现外部图像链接；GLB 只读取内嵌图像。');
    skippedImages++;return null;
   }
   if(p[2].length>92*1024*1024){warnings.add('内嵌图像数据过大，已跳过。');return null;}
   declared=p[1];
   try{bytes=Uint8Array.from(atob(p[2]),c=>c.charCodeAt(0));}catch{skippedImages++;return null;}
  }else{
   try{bytes=getView(o?.bufferView).bytes;}catch{skippedImages++;return null;}
  }
  const mime=imageFormat(bytes);
  if(!['image/png','image/jpeg','image/ktx','image/ktx2'].includes(mime)){
   skippedImages++;return null;
  }
  let width,height,ktx;
  try{
   if(mime==='image/ktx'||mime==='image/ktx2'){ktx=mime==='image/ktx'?readKtx1(bytes):readKtx2(bytes);({width,height}=ktx);}
   else [width,height]=imageDimensions(bytes,mime);
  }catch(err){
   if(mime==='image/ktx')warnings.add('图像 '+i+'：'+err.message+'；图像格式不支持或数据无效，未应用此纹理。');
   else if(mime==='image/ktx2')warnings.add('存在不受支持或无效的 KTX2 纹理，未应用到预览。');
   else skippedImages++;
   return null;
  }
  if(!width||!height||width>8192||height>8192||totalPixels+width*height>80_000_000){
   warnings.add('部分纹理超过单图 8192 / 总计 8000 万像素上限，已跳过。');return null;
  }
  if(declared&&declared!==mime)warnings.add('部分图像 MIME 与文件头不同，已按本机文件头识别。');
  totalPixels+=width*height;
  return {mime,bytes,width,height,...(ktx?{ktx}:{})};
 });
 if(skippedImages)warnings.add(skippedImages+' 张图像格式不支持或数据无效；对应表面使用底色或备用图。');
 const samplers=list(j.samplers,8192,'samplers'),textures=list(j.textures,8192,'textures');
 const materials=list(j.materials,16384,'materials').map(o=>{
  let p=o.pbrMetallicRoughness??{},image=-1,fallbackImage=-1,sampler={},alpha=o.alphaMode??'OPAQUE';
  const emission=vec(o.emissiveFactor,3,[0,0,0]).map(clamp01);
  const baked=!p.baseColorTexture&&!o.extensions?.KHR_materials_unlit&&!!o.emissiveTexture&&emission.some(v=>v>0);
  const info=p.baseColorTexture??(baked?o.emissiveTexture:null),tr=info?.extensions?.KHR_texture_transform,texCoord=tr?.texCoord??info?.texCoord??0;
  const uvTransform=tr?{offset:vec(tr.offset,2,[0,0]),scale:vec(tr.scale,2,[1,1]),rotation:tr.rotation??0}:null;
  if(uvTransform&&!checkNumber(uvTransform.rotation))E('纹理 UV 旋转无效。');
  if(!int(texCoord,255))E('纹理 UV 集编号无效。');
  if(info){
   const t=slot(textures,info.index,'纹理');
   const alternate=int(t?.source,images.length-1)&&images[t.source]?t.source:-1;
   const compressed=t?.extensions?.KHR_texture_basisu?.source;
   if(int(compressed,images.length-1)&&images[compressed]?.mime==='image/ktx2'){
    image=compressed;fallbackImage=alternate===image?-1:alternate;
   }else image=alternate;
   if(image<0)warnings.add('有底色贴图不可用；对应表面仍可用材质本色预览。');
   if(t.sampler!==undefined)sampler=slot(samplers,t.sampler,'采样器');
  }
  if(uvTransform)warnings.add('已按材质 KHR_texture_transform 应用原始 UV 变换。');
  if(baked)warnings.add('没有底色贴图；已用材质明确引用的自发光纹理作烘焙颜色预览。');
  if(p.metallicRoughnessTexture||o.normalTexture||o.occlusionTexture||o.emissiveTexture&&!baked)warnings.add('此预览重点是底色与毛发；法线、金属粗糙、AO、发光纹理不渲染。');
  if(alpha==='BLEND')warnings.add('BLEND 材质在此版本近似按 0.5 阈值显示。');
  const factor=vec(p.baseColorFactor,4,[1,1,1,1]).map(clamp01);
  if(baked)factor.splice(0,3,...emission);
  return {factor,image,fallbackImage,texCoord,uvTransform,declaredTextureIndex:info?.index??-1,sampler,unlit:baked||!!o.extensions?.KHR_materials_unlit,rough:matscale(p.roughnessFactor,1),metal:matscale(p.metallicFactor,1),alpha,cut:matscale(o.alphaCutoff,.5)};
 });
 const defaultMat=materials.length;
 materials.push({factor:[.68,.71,.77,1],image:-1,sampler:{},rough:.6,metal:0,alpha:'OPAQUE',unlit:false,cut:.5});
 const nodes=list(j.nodes,MAX_NODES,'nodes').map((o,i)=>({children:list(o?.children,MAX_NODES,'nodes['+i+'].children'),mesh:o.mesh,skin:o.skin,
  t:vec(o.translation,3,[0,0,0]),r:vec(o.rotation,4,[0,0,0,1]),s:vec(o.scale,3,[1,1,1]),matrix:o.matrix===undefined?null:vec(o.matrix,16,[])}));
 const parents=new Int32Array(nodes.length).fill(-1);
 nodes.forEach((n,p)=>n.children.forEach(i=>{slot(nodes,i,'节点');if(parents[i]>=0)E('节点多父级或循环引用。');parents[i]=p;}));
 const rootsSeen=new Uint8Array(nodes.length),order=[];
 const enter=[];
 parents.forEach((p,i)=>{if(p<0)enter.push(i);});
 for(let at=0;at<enter.length;at++){const x=enter[at];if(rootsSeen[x])E('节点重复。');rootsSeen[x]=1;order.push(x);for(const i of nodes[x].children)enter.push(i);}
 if(order.length!==nodes.length)E('节点存在循环引用。');
 const scenes=list(j.scenes,1024,'scenes'),scene=scenes.length?slot(scenes,j.scene??0,'场景'):null,active=new Set(scene?list(scene.nodes,MAX_NODES,'scenes['+(j.scene??0)+'].nodes'):order.filter(i=>parents[i]<0));
 for(const n of active){for(const c of slot(nodes,n,'场景节点').children)active.add(c);}
 let jointTotal=0,trackTotal=0;
 const skins=list(j.skins,2048,'skins').map((s,i)=>{
  const joints=list(s.joints,8192,'skins['+i+'].joints');
  jointTotal+=joints.length;if(jointTotal>131072)E('关节引用总量超过 131072。');
  if(!joints.length)E('蒙皮缺少骨骼。');
  for(const i of joints)slot(nodes,i,'蒙皮关节');
  let a=s.inverseBindMatrices===undefined?null:acc(s.inverseBindMatrices,'MAT4');
  if(a&&a.length!==joints.length*16)E('逆绑定矩阵与关节数量不一致。');
  return {joints,ib:joints.map((_,i)=>a?a.subarray(i*16,i*16+16):I())};
 });
 const meshes=list(j.meshes,MAX_NODES,'meshes'),primitives=[];let numPos=0,numIndex=0,parts=0,restartedStrips=false;
 const parsePrimitive=(o,ni,si)=>{
  if(++parts>MAX_PARTS)E('绘制分段合计超过 '+MAX_PARTS+'，请合并同材质零件。');
  let a=o.attributes??{},tag=o.mode??4;
  if(!int(tag,6))E('未知绘制拓扑。');
  if(tag===0){warnings.add('POINTS 目前不显示。');return;}
  if(o.targets?.length)warnings.add('变形键仍为初始形态；动画仅支持节点和蒙皮。');
  if(a.POSITION===undefined)E('网格没有标准 POSITION；压缩属性或私有数据不会被猜测解析。');
  const pos=acc(a.POSITION,'VEC3'),n=pos.length/3,mode=tag>=4?'triangles':'lines';
  numPos+=n;if(numPos>2_000_000)E('用于预览的顶点总数超出 200 万上限。');
  const indexDef=o.indices===undefined?null:slot(accDefs,o.indices,'索引访问器');
  const raw=o.indices===undefined?null:acc(o.indices,'SCALAR','uint');
  const view=indexDef&&viewDefs[indexDef.bufferView],component=indexDef?.componentType;
  // glTF forbids this maximum. The local preview can recognize it as a
  // restart marker only in ordinary, tightly packed strip index accessors.
  const allow=allowStripRestart&&(tag===3||tag===5)&&view&&!indexDef.sparse&&view.byteStride===undefined&&
   !view.extensions?.EXT_meshopt_compression&&!o.extensions?.KHR_draco_mesh_compression&&
   ((view.byteOffset??0)+(indexDef.byteOffset??0))%FORMATS[component][0]===0;
  const {indices,restarted}=makeIndices(raw,tag,n,MAX_DRAW_INDICES-numIndex,INDEX_MAX[component],allow);
  numIndex+=indices.length;restartedStrips||=restarted;
  if(!indices.length)return;
  const normal=a.NORMAL!==undefined?acc(a.NORMAL,'VEC3'):mode==='triangles'?derivedNormals(pos,indices):null;
  const material=o.material??defaultMat,mat=slot(materials,material,'材质'),key='TEXCOORD_'+(mat.texCoord??0);
  let uv=a[key]!==undefined?acc(a[key],'VEC2'):null;
  if(uv&&mat.uvTransform){const {offset,scale,rotation}=mat.uvTransform,cs=Math.cos(rotation),sn=Math.sin(rotation),t=new Float32Array(uv.length);for(let i=0;i<uv.length;i+=2){const x=uv[i]*scale[0],y=uv[i+1]*scale[1];t[i]=offset[0]+cs*x-sn*y;t[i+1]=offset[1]+sn*x+cs*y;}uv=t;}
  if(mat.image>=0&&!uv)warnings.add('材质 '+material+' 的贴图缺少 '+key+' 原始 UV；未重排或生成坐标。');
  let color=null,cn=0;if(a.COLOR_0!==undefined){const g=slot(accDefs,a.COLOR_0,'顶点颜色');if(g.type!=='VEC3'&&g.type!=='VEC4')E('顶点颜色维度无效。');cn=TYPES[g.type];color=acc(a.COLOR_0,g.type);}
  for(const [v,c] of [[normal,3],[uv,2],[color,cn]])if(v&&v.length!==n*c)E('网格属性长度不一致。');
  let joints=null,weights=null,extra=null;
  if(si!==undefined){
   const skin=slot(skins,si,'蒙皮');
   for(let group=0;group<3;group++){
    const j=a['JOINTS_'+group],w=a['WEIGHTS_'+group];
    if(group&&j===undefined&&w===undefined)continue;
    if(j===undefined||w===undefined||(group===2&&!extra))E('蒙皮网格缺少配对且连续的 JOINTS_'+group+'/WEIGHTS_'+group+'。');
    const ids=acc(j,'VEC4','uint'),values=acc(w,'VEC4');
    if(ids.length!==n*4||values.length!==n*4||ids.some(x=>x>=skin.joints.length)||values.some(x=>x<0))E('蒙皮关节索引或权重无效。');
    if(!group){joints=ids;weights=values;}
    else (extra??=[]).push({joints:ids,weights:values});
   }
   if(a.JOINTS_3!==undefined||a.WEIGHTS_3!==undefined)warnings.add('每顶点只应用前 3 组（12 个）蒙皮权重。');
  }
  const original={topology:mode,node:ni,skin:si,pos,normal,uv,color,colorComponents:cn,indices,material,joints,weights,extra};
  // Never guess from vertex count alone. This path is local GLB preview only.
  const candidate=tag===5&&restarted&&!o.targets?.length&&!Object.keys(o.extensions??{}).length;
  const recovered=candidate?collapsedFourPointStrips(original,raw,INDEX_MAX[component]):null;
  if(recovered)warnings.add('零宽三角带的左右顶点和采样属性完全一致；本机按四点线束显示，未改写源文件。');
  else if(candidate)warnings.add('检测到分段三角带；不满足四对重合顶点和相同属性，保留三角网格，不推测毛发。');
  primitives.push(recovered??original);
 };
 for(const ni of active){const v=nodes[ni];if(v.mesh!==undefined)for(const o of list(slot(meshes,v.mesh,'网格').primitives,MAX_PARTS,'meshes['+v.mesh+'].primitives'))parsePrimitive(o,ni,v.skin);}
 const meta=j.extras?.fiberbenchHair;
 if(meta){
  const k=meta.adapter;
  if(typeof k==='string'&&Object.hasOwn(hairAdapters,k)&&typeof hairAdapters[k]==='function'){
   // Only an explicitly supplied local module callback can translate well-documented extras.
   // The GLB never supplies executable code. The callback returns validated glTF primitive descriptors.
   const jobs=hairAdapters[k]({meta,document:j});
   for(const v of list(jobs,MAX_PARTS,'hairAdapter.primitives')){slot(nodes,v.node,'适配节点');parsePrimitive({...v.primitive,mode:v.primitive.mode??1},v.node,nodes[v.node].skin);}
  }else warnings.add('发现自定义毛发数据；没有注册支持该格式的适配器，仅显示标准网格/线段。');
 }
 const componentNames=new Set([...list(j.nodes,MAX_NODES,'nodes').filter(n=>n.mesh!==undefined).map(n=>n.name),...list(j.meshes,MAX_NODES,'meshes').map(n=>n.name)].filter(n=>typeof n==='string'&&n.trim()).map(n=>n.trim()));
 // Hide only a component-named track that leaves the original rest pose unchanged.
 const constantTrack=t=>{
  const {value,dims,inter,path,time,nid}=t;
  const cubic=inter==='CUBICSPLINE',stride=dims*(cubic?3:1),offset=cubic?dims:0;
  const rest=nodes[nid][{translation:'t',rotation:'r',scale:'s'}[path]];
  for(let k=0;k<time.length;k++){
   const i=k*stride+offset;let same=true,opposite=path==='rotation'&&(!cubic||time.length===1);
   for(let d=0;d<dims;d++){same&&=Math.abs(value[i+d]-rest[d])<1e-6;opposite&&=Math.abs(value[i+d]+rest[d])<1e-6;}
   if(!same&&!opposite)return false;
   if(cubic)for(let d=0;d<dims;d++)if(Math.abs(value[k*stride+d])>1e-6||Math.abs(value[k*stride+2*dims+d])>1e-6)return false;
  }return true;
 };
 const clips=list(j.animations,1024,'animations').map((a,i)=>{
  const sam=list(a.samplers,MAX_NODES,'animations['+i+'].samplers'),tracks=[];let duration=0,unsupported=false;
  for(const c of list(a.channels,MAX_NODES,'animations['+i+'].channels')){
   if(++trackTotal>131072)E('动画通道合计超过 131072。');
   const path=c.target?.path;
   if(!['translation','rotation','scale'].includes(path)){unsupported=true;warnings.add('变形权重动画尚不播放。');continue;}
   const nid=c.target.node;const n=slot(nodes,nid,'动画目标');
   if(n.matrix)E('动画目标必须用 TRS，而不是静态矩阵。');
   const sp=slot(sam,c.sampler,'动画采样器'),inter=sp.interpolation??'LINEAR',dims=path==='rotation'?4:3;
   if(!['LINEAR','STEP','CUBICSPLINE'].includes(inter))E('动画插值类型未知。');
   const time=acc(sp.input,'SCALAR'),value=acc(sp.output,dims===4?'VEC4':'VEC3');
   if(value.length!==time.length*dims*(inter==='CUBICSPLINE'?3:1))E('动画采样长度不一致。');
   for(let k=0;k<time.length;k++)if(time[k]<0||(k&&time[k]<=time[k-1]))E('动画时间戳不是严格递增。');
   duration=Math.max(duration,time.at(-1));tracks.push({nid,path,inter,dims,time,value});
  }
  const name=typeof a.name==='string'?a.name.slice(0,100):'动画 '+(i+1);
  return {name,duration,tracks,staticComponent:!unsupported&&componentNames.has(name.trim())&&tracks.length>0&&tracks.every(constantTrack)};
 }).filter(x=>x.tracks.length);
 if(!primitives.length){
  const base=skins.length?'读到骨架，但没有可显示的标准三角网格或线段。':'没有可显示的标准三角网格或线段。';
  E(base+'请核对默认场景是否引用网格，或用本机结构检查查看。');
 }
 if(!primitives.some(x=>x.topology==='lines'))warnings.add('当前场景没有可绘制线段。普通网格、点和未说明的扩展不会按顶点数量猜成毛发。');
 const actionClipIndices=clips.map((c,i)=>c.staticComponent?-1:i).filter(i=>i>=0);
 if(actionClipIndices.length<clips.length)warnings.add((clips.length-actionClipIndices.length)+' 条与部件同名且全程静止的轨道已从动作选择栏隐藏，原 GLB 未修改。');
 const notes=[...warnings];
 if(restartedStrips)notes.unshift('检测到非标准条带分隔符；已在本机分段预览，未改写源文件。');
 return {nodes,parents,order,primitives,materials,images,skins,clips,actionClipIndices,warnings:notes};
}
// Report only anonymous counts and numeric format identifiers, never asset names, paths, coordinates, pixels or keyframes.
export function describeImport(model,imageResults=[]){
 const status=new Map(imageResults.map(({index,status})=>[index,status==='decoded'?'decoded':'failed']));
 const mats=new Map();
 for(const pr of model.primitives){
  const id=pr.material,m=model.materials[id];let a=mats.get(id);
  if(!a){const img=model.images[m.image];a={material:id,texture:m.declaredTextureIndex??-1,image:m.image??-1,fallback:m.fallbackImage??-1,uvSet:m.texCoord??0,uvTransform:!!m.uvTransform,imageFormat:img?.mime??null,ktxFormat:img?.ktx?.gl===undefined?null:'0x'+img.ktx.gl.toString(16).toUpperCase(),imageStatus:m.image<0?'unavailable':status.get(m.image)??'not-requested',fallbackStatus:status.get(m.fallbackImage)??'not-requested',triangleUV:0,triangleNoUV:0,lineUV:0,lineNoUV:0};mats.set(id,a);}
  const key=(pr.topology==='triangles'?'triangle':'line')+(pr.uv?'UV':'NoUV');a[key]++;
 }
 return {version:1,materials:[...mats.values()],images:model.images.map((im,i)=>({image:i,format:im?.mime??null,ktxFormat:im?.ktx?.gl===undefined?null:'0x'+im.ktx.gl.toString(16).toUpperCase(),status:im?status.get(i)??'not-requested':'unavailable'})),clips:model.clips.map((c,i)=>({clip:i,duration:c.duration,trackCount:c.tracks.length,staticComponent:!!c.staticComponent,listed:(model.actionClipIndices??model.clips.map((_,i)=>i)).includes(i)})),unrecognizedKtxFormats:[...new Set((model.warnings??[]).flatMap(w=>w.includes('KTX1')?(w.match(/0x[0-9a-fA-F]{1,8}/g)??[]):[]))]};
}
function sample(r,t){
 const {time,value,dims,inter,path}=r;let left=0,right=time.length-1;
 if(t<=time[0])right=0;else if(t>=time.at(-1))left=right;
 else{let low=0,high=time.length-1;while(high-low>1){const mid=(low+high)>>1;if(time[mid]<=t)low=mid;else high=mid;}left=low;right=high;}
 const cubic=inter==='CUBICSPLINE',i=left*dims*(cubic?3:1)+(cubic?dims:0),j=right*dims*(cubic?3:1)+(cubic?dims:0),a=Array.from(value.subarray(i,i+dims)),b=Array.from(value.subarray(j,j+dims));
 if(left===right||inter==='STEP')return a;
 const dt=time[right]-time[left],u=(t-time[left])/dt;
 if(cubic){
  const q=u*u,p=q*u;
  const v=a.map((x,k)=>(2*p-3*q+1)*x+(p-2*q+u)*dt*value[i+dims+k]+(-2*p+3*q)*b[k]+(p-q)*dt*value[j-dims+k]);
  return path==='rotation'?unit(v,[0,0,0,1]):v;
 }
 return path==='rotation'?slerp(a,b,u):a.map((x,i)=>x+(b[i]-x)*u);
}
// Most hair vertices have four or fewer influences and no normals. Keep the
// hot loop limited to positions; extra weight sets retain the general path.
function skinPositions({pos,joints,weights},palette,out){
 for(let i=0,j=0;i<pos.length;i+=3,j+=4){
  const x=pos[i],y=pos[i+1],z=pos[i+2];
  let X=0,Y=0,Z=0,sum=0;
  for(let k=j;k<j+4;k++){
   const weight=weights[k];if(weight===0)continue;
   const m=palette[joints[k]];
   X+=(m[0]*x+m[4]*y+m[8]*z+m[12])*weight;
   Y+=(m[1]*x+m[5]*y+m[9]*z+m[13])*weight;
   Z+=(m[2]*x+m[6]*y+m[10]*z+m[14])*weight;
   sum+=weight;
  }
  if(sum<1e-9){out[i]=x;out[i+1]=y;out[i+2]=z;continue;}
  out[i]=X/sum;out[i+1]=Y/sum;out[i+2]=Z/sum;
 }
}
// Playback can recycle an earlier posed copy; never write into the imported geometry.
export function poseScene(model,clip=-1,t=0,reuse=null){
 const alt=new Map(),c=model.clips[clip];
 if(c)for(const r of c.tracks){if(!alt.has(r.nid))alt.set(r.nid,{});alt.get(r.nid)[r.path]=sample(r,Math.min(Math.max(0,t),c.duration));}
 const worlds=[];
 for(const i of model.order){
  const z=model.nodes[i],a=alt.get(i)??{},local=z.matrix??trs(a.translation??z.t,a.rotation??z.r,a.scale??z.s);
  worlds[i]=model.parents[i]>=0?mul(worlds[model.parents[i]],local):local;
 }
 const jMat=model.skins.map(s=>s.joints.map((i,j)=>mul(worlds[i],s.ib[j])));
 const jNormal=jMat.map(a=>a.map(normalMatrix));
 return model.primitives.map((o,i)=>{
  const meshWorld=worlds[o.node],normalWorld=normalMatrix(meshWorld),old=reuse?.[i];
  const buffer=(source,target)=>target&&target!==source&&target.length===source.length?target:new Float32Array(source.length);
  const p=buffer(o.pos,old?.pos),nv=o.normal?buffer(o.normal,old?.normal):null;
  const single=o.skin===undefined,influences=single?1:4*(1+(o.extra?.length??0));
  if(!single&&!nv&&!o.extra?.length){
   skinPositions(o,jMat[o.skin],p);
   return {...o,pos:p,normal:nv};
  }
  for(let k=0;k<p.length;k+=3){
   const x=o.pos[k],y=o.pos[k+1],z=o.pos[k+2],nx=o.normal?.[k]??0,ny=o.normal?.[k+1]??0,nz=o.normal?.[k+2]??0,j0=k/3*4;
   let X=0,Y=0,Z=0,V=0,W=0,U=0,sum=0;
   for(let j=0;j<influences;j++){
    const group=j<4?o:o.extra[(j>>2)-1],index=j0+(j&3);
    const w=single?1:group.weights[index];if(w<=0)continue;
    const joint=single?0:group.joints[index];
    const m=single?meshWorld:jMat[o.skin][joint],n=single?normalWorld:jNormal[o.skin][joint];
    X+=(m[0]*x+m[4]*y+m[8]*z+m[12])*w;Y+=(m[1]*x+m[5]*y+m[9]*z+m[13])*w;Z+=(m[2]*x+m[6]*y+m[10]*z+m[14])*w;sum+=w;
    if(nv){V+=(n[0]*nx+n[3]*ny+n[6]*nz)*w;W+=(n[1]*nx+n[4]*ny+n[7]*nz)*w;U+=(n[2]*nx+n[5]*ny+n[8]*nz)*w;}
   }
   if(sum<1e-9){p.set([x,y,z],k);if(nv)nv.set([nx,ny,nz],k);continue;}
   p[k]=X/sum;p[k+1]=Y/sum;p[k+2]=Z/sum;
   if(nv){const f=Math.hypot(V,W,U)||1;nv[k]=V/f;nv[k+1]=W/f;nv[k+2]=U/f;}
  }
  return {...o,pos:p,normal:nv};
 });
}
