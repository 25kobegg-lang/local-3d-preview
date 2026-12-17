import {imageDimensions} from './glb.mjs';

// Static point attributes never travel through the solver. Only positions are
// refreshed during animation. A single-primitive batch can be uploaded as-is.
export function linePositions(batch,posed,scratch){
 if(batch.ids.length===1)return posed[batch.ids[0]].pos;
 const result=scratch??new Float32Array(batch.ids.reduce((n,id)=>n+posed[id].pos.length,0));
 let offset=0;
 for(const id of batch.ids){
  const src=posed[id].pos;
  result.set(src,offset);
  offset+=src.length;
 }
 return result;
}

export function lineBuffers(batch,posed,materials){
 const positions=linePositions(batch,posed);
 const hasUV=!!posed[batch.ids[0]].uv;
 const attributes=new Float32Array(positions.length*2);
 const indices=new Uint32Array(batch.count);
 let base=0,cursor=0;
 for(const id of batch.ids){
  const {pos,color,colorComponents,uv,material,indices:source}=posed[id];
  const factor=materials[material].factor;
  for(let i=0;i<pos.length/3;i++){
   const v=(base+i)*6;
   for(let j=0;j<4;j++){
    const value=color&&j<colorComponents?color[i*colorComponents+j]:1;
    attributes[v+j]=factor[j]*Math.max(0,Math.min(1,value));
   }
   if(uv){
    attributes[v+4]=uv[2*i];
    attributes[v+5]=uv[2*i+1];
   }
  }
  for(const index of source)indices[cursor++]=base+index;
  base+=pos.length/3;
 }
 return {positions,attributes,indices,hasUV};
}

// Check type from bytes, not the filename or MIME supplied by the picker.
export async function readLinePNG(file){
 if(!file||file.size>16*1024*1024)throw Error('毛发贴图不能超过 16 MiB。');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const mime='image/png';
 const [width,height]=imageDimensions(bytes,mime);
 if(!width||!height||width>4096||height>4096)throw Error('毛发贴图尺寸须在 1 至 4096 像素之间。');
 return {bytes,mime,width,height};
}
