'use strict';
// Local-only binary stdin/stdout. No URL reads. No writing to disk.
const fs=require('node:fs'),path=require('node:path');
const side=Number(process.argv[2]),points=Number(process.argv[3]);
if(![256,512,1024,2048].includes(side)||!Number.isSafeInteger(points)||points<1||points>side*side) throw Error('Unsupported atlas size.');
const input=fs.readFileSync(0), stride=side*side;
if(input.length!==stride*4) throw Error('Expected tightly packed top-first RGBA.');
const vendor=path.join(__dirname,'vendor');
const factory=require(path.join(vendor,'basis_encoder.cjs'));
(async()=>{
 const m=await factory({wasmBinary:fs.readFileSync(path.join(vendor,'basis_encoder.wasm')),print:()=>{},printErr:()=>{}});
 m.initializeBasis();
 const e=new m.BasisEncoder();
 let out;
 try{
  e.setCreateKTX2File(true); e.setUASTC(true);e.setPackUASTCFlags(m.cPackUASTCLevelSlower);
  e.setKTX2UASTCSupercompression(true);e.setKTX2AndBasisSRGBTransferFunc(true);
  e.setPerceptual(true);e.setMipGen(false);e.setYFlip(false);e.setCheckForAlpha(false);e.setForceAlpha(false);e.setDebug(false);
  e.setSliceSourceImage(0,new Uint8Array(input),side,side,false);
  const buf=new Uint8Array(4*stride+65536),len=e.encode(buf);
  if(!len)throw Error('Basis Universal UASTC encoder failed.');
  out=buf.slice(0,len);
 }finally{e.delete();}
 const f=new m.KTX2File(out);
 try{
  if(!f.isValid()||!f.isUASTC_LDR_4x4()||!f.isSRGB()||f.getWidth()!==side||f.getHeight()!==side||f.getLevels()!==1||!f.startTranscoding())throw Error('Invalid encoded KTX2 / wrong transfer function or dimensions.');
  const fmt=m.transcoder_texture_format.cTFRGBA32.value;
  const rgba=new Uint8Array(f.getImageTranscodedSizeInBytes(0,0,0,fmt));
  if(rgba.length!==input.length||!f.transcodeImage(rgba,0,0,0,fmt,0,-1,-1))throw Error('Decode check failed.');
  let err=0,mx=0,usedErr=0,usedMax=0;
  for(let i=0;i<rgba.length;i++){if((i&3)===3){if(rgba[i]!==255) throw Error('Transparency found.'); continue;}const delta=Math.abs(rgba[i]-input[i]);err+=delta;mx=Math.max(mx,delta);const k=i>>2,slot=(side-1-Math.floor(k/side))*side+(k%side);if(slot<points){usedErr+=delta;usedMax=Math.max(usedMax,delta);}}
  process.stderr.write('SL_KTX_OK '+JSON.stringify({mae:err/(stride*3),max_channel_err:mx,occupied_rgb_mae:usedErr/(points*3),occupied_rgb_max:usedMax,bytes:out.length})+'\n');
 } finally {f.close();f.delete();}
 process.stdout.write(Buffer.from(out));
})().catch(err=>{process.stderr.write(String(err)+'\n');process.exitCode=1;});
