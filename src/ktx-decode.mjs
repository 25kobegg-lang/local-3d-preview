import {decodeKtx1Pixels} from './ktx1.mjs';
import {decodeKtx1BlockCPU} from './block-decoder.mjs';
const rgba32=13;
let basis;
function convertLinear(v){
 const x=v/255;
 return Math.round(255*(x<=.0031308?12.92*x:1.055*Math.pow(x,1/2.4)-.055));
}
const srgb=Uint8Array.from({length:256},(_,i)=>convertLinear(i));
async function initialize(){
 const [{default:instantiate},{default:b64}]=await Promise.all([
  import('./basis-module.mjs'),import('./basis-bytes.mjs')
 ]);
 const wasm=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
 const mod=await instantiate({wasmBinary:wasm,print:()=>{},printErr:()=>{}});
 mod.initializeBasis();return mod;
}
export async function decodeKtx2(x){
 const {width,height,kind,offset,stored,flipX,flipY,linear}=x.ktx;
 const size=width*height*4;
 let pixels;
 if(kind==='ktx1-raw')pixels=decodeKtx1Pixels(x);
 else if(kind==='ktx1-block'){try{pixels=decodeKtx1Pixels(x);}catch(e){pixels=await decodeKtx1BlockCPU(x);}}
 else if(kind==='rgba8')pixels=x.bytes.subarray(offset,offset+stored);
 else{
  basis??=initialize().catch(e=>{basis=null;throw e;});
  const mod=await basis,file=new mod.KTX2File(x.bytes);
  try{
   if(!file.isValid()||(!file.isETC1S()&&!file.isUASTC())||file.getWidth()!==width||file.getHeight()!==height||file.getFaces()!==1||file.getLayers()>1)throw Error('不支持的 KTX2 数据。');
   if(!file.startTranscoding()||file.getImageTranscodedSizeInBytes(0,0,0,rgba32)!==size)throw Error('KTX2 解码尺寸不符。');
   pixels=new Uint8Array(size);
   if(!file.transcodeImage(pixels,0,0,0,rgba32,0,-1,-1))throw Error('KTX2 解码失败。');
  }finally{file.close();file.delete();}
 }
 if(pixels.byteLength!==size)throw Error('KTX2 数据长度不符。');
 if(!flipX&&!flipY&&!linear)return pixels;
 const out=new Uint8Array(size);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const a=((flipY?height-1-y:y)*width+(flipX?width-1-x:x))*4,b=(y*width+x)*4;
  for(let c=0;c<3;c++)out[b+c]=linear?srgb[pixels[a+c]]:pixels[a+c];
  out[b+3]=pixels[a+3];
 }
 return out;
}
