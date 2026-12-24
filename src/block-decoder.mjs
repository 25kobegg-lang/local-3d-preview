// Pinned tex-decoder 2.0.0 (MIT), local pure JS fallback; no dynamic eval or network.
export async function decodeKtx1BlockCPU({bytes,ktx:k}){
 const {gl,width,height,offset,stored}=k,src=bytes.subarray(offset,offset+stored);let rgba;
 if(gl>=0x9274&&gl<=0x9279||gl===0x8d64){
  const dec=await import('./block-etc.mjs'),profile=dec.ETC_PROFILE.RGBA;
  const fn=gl===0x8d64?dec.decodeETC1RGB:gl===0x9274||gl===0x9275?dec.decodeETC2RGB:gl===0x9276||gl===0x9277?dec.decodeETC2RGBA1:dec.decodeETC2RGBA;
  rgba=fn(src,width,height,profile);
 }else if([0x83f0,0x83f1,0x8c4c,0x8c4d,0x83f2,0x8c4e,0x83f3,0x8c4f].includes(gl)){
  const dec=await import('./block-bcn.mjs');const fn=[0x83f0,0x83f1,0x8c4c,0x8c4d].includes(gl)?dec.decodeBC1:[0x83f2,0x8c4e].includes(gl)?dec.decodeBC2:dec.decodeBC3;
  rgba=fn(src,width,height);
 }else{
  const i=gl>=0x93d0&&gl<=0x93dd?gl-0x93d0:gl>=0x93b0&&gl<=0x93bd?gl-0x93b0:-1;
  if(i<0)throw Error('KTX1 不支持：CPU 备用解码器没有内部格式 0x'+gl.toString(16).toUpperCase());
  const {decodeASTC}=await import('./block-astc.mjs'),[bw,bh]=[[4,4],[5,4],[5,5],[6,5],[6,6],[8,5],[8,6],[8,8],[10,5],[10,6],[10,8],[10,10],[12,10],[12,12]][i];
  rgba=decodeASTC(src,width,height,bw,bh);
 }
 if(!rgba||rgba.length!==4*width*height)throw Error('KTX1 CPU 解码失败');
 return rgba;
}
