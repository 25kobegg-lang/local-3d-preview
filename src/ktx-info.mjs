// Minimal KTX2 reader, based on the Khronos KTX 2 container specification.
// Read only 2D, single-face, single-layer textures for the viewport's base-color input.
const sig=[171,75,84,88,32,50,48,187,13,10,26,10];
const is=(b,s)=>s.every((v,i)=>b[i]===v);
export const imageFormat=b=>is(b,sig)?'image/ktx2':
 is(b,[171,75,84,88,32,49,49,187,13,10,26,10])?'image/ktx':
 is(b,[137,80,78,71,13,10,26,10])?'image/png':is(b,[255,216,255])?'image/jpeg':
 is(b,[68,68,83,32])?'image/vnd-ms.dds':is(b,[82,73,70,70])&&is(b.subarray(8),[87,69,66,80])?'image/webp':null;
const fail=s=>{throw Error('KTX2 '+s);};
export function readKtx2(bytes){
 if(!is(bytes,sig)||bytes.length<104||bytes.length>64*1024*1024)fail('文件头错误或超过 64 MiB。');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u=p=>d.getUint32(p,true);
 const n=p=>{const x=d.getBigUint64(p,true);if(x>BigInt(Number.MAX_SAFE_INTEGER))fail('数据偏移超出范围。');return Number(x);};
 const format=u(12),typeSize=u(16),width=u(20),height=u(24),depth=u(28),layers=u(32),faces=u(36),levels=u(40)||1,supercompression=u(44);
 if(!width||!height||width>8192||height>8192)fail('尺寸无效或超过 8192。');
 if(depth||layers||faces!==1)fail('只支持二维非数组纹理。');
 if(levels>1+Math.floor(Math.log2(Math.max(width,height)))||80+levels*24>bytes.length)fail('级别索引无效。');
 const base=80+levels*24,ranges=[];
 function block(offset,size,label){
  if(!size)return;
  if(offset<base||offset>bytes.length||size>bytes.length-offset)fail(label+'数据超出范围。');
  ranges.push([offset,offset+size]);
 }
 const dfd=u(48),dfdLength=u(52),kvd=u(56),kvdLength=u(60),sgd=n(64),sgdLength=n(72);
 block(dfd,dfdLength,'格式');block(kvd,kvdLength,'方向');block(sgd,sgdLength,'全局');
 if(dfdLength<24||u(dfd)>dfdLength)fail('缺少有效格式描述。');
 let offset=0,stored=0,resolved=0,mipTotal=0;
 for(let i=0;i<levels;i++){
  const p=80+24*i,a=n(p),b=n(p+8),c=n(p+16);
  if(!b)fail('缺少纹理级别内容。');
  block(a,b,'级别');
  mipTotal+=c;
  if(mipTotal>352*1024*1024)fail('声明的解码尺寸过大。');
  if(!i){offset=a;stored=b;resolved=c;}
 }
 ranges.sort((a,b)=>a[0]-b[0]);
 for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])fail('数据范围重叠。');
 let flipX=false,flipY=false;
 for(let p=kvd;p+4<=kvd+kvdLength;){
  const len=u(p);p+=4;
  const end=p+len;
  if(end>kvd+kvdLength)fail('方向数据超出范围。');
  const row=bytes.subarray(p,end),nullIndex=row.indexOf(0);
  if(nullIndex===14&&String.fromCharCode(...row.subarray(0,14))==='KTXorientation'){
   flipX=row[15]===108;flipY=row[16]===117;
  }
  p=end+((4-len%4)%4);
 }
 const model=bytes[dfd+12];
 let kind;
 if(format===0&&typeSize===1&&((model===163&&supercompression===1)||(model===166&&(supercompression===0||supercompression===2))))kind='basis';
 else if([37,43].includes(format)&&typeSize===1&&supercompression===0){
  if(stored!==width*height*4||resolved!==stored)fail('RGBA8 数据长度错误。');
  kind='rgba8';
 }else fail('编码暂不支持（仅 ETC1S、UASTC LDR 和无超级压缩 RGBA8）。');
 // 1 = LINEAR; 2 = SRGB, per Khronos Data Format qualifiers.
 const linear=kind==='rgba8'?format===37:bytes[dfd+14]===1;
 return {width,height,kind,offset,stored,flipX,flipY,linear};
}
