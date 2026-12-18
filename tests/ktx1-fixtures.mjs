// Small public synthetic image and geometry; no recorded export data.
import {makeFixture} from './fixture.mjs';

export function ktx1({w=2,h=2,gl=0x8c43,fmt=0x1908,type=0x1401,base=fmt,little=true,
  orientation,levels=1,payload=Uint8Array.of(255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255)}={}){
 const row=orientation?Buffer.from('KTXorientation\0'+orientation+'\0'):null,kv=row?4+Math.ceil(row.length/4)*4:0;
 const b=Buffer.alloc(68+kv+Math.ceil(payload.length/4)*4),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 b.set([171,75,84,88,32,49,49,187,13,10,26,10]);
 [0x04030201,type,1,fmt,gl,base,w,h,0,0,1,levels,kv].forEach((x,i)=>v.setUint32(12+4*i,x,little));
 if(row){v.setUint32(64,row.length,little);b.set(row,68);}
 v.setUint32(64+kv,payload.length,little);b.set(payload,68+kv);return b;
}
export function pairFixture({separate=false,splitUV=false,missingUV=false,unknown=false,emissive=false}={}){
 const head=makeFixture({texture:ktx1(),mime:'application/octet-stream'}),jLen=head.readUInt32LE(12);
 const j=JSON.parse(head.subarray(20,20+jLen));const data=[head.subarray(28+jLen)];let size=data[0].length;
 function add(array,type,componentType,count){
  const buf=Buffer.from(array.buffer,array.byteOffset,array.byteLength),bi=j.bufferViews.push({buffer:0,byteOffset:size,byteLength:buf.length})-1;
  data.push(buf,Buffer.alloc((4-buf.length%4)%4));size+=Math.ceil(buf.length/4)*4;
  return j.accessors.push({bufferView:bi,type,componentType,count})-1;
 }
 const pos=[],uv=[],js=[],ws=[],ix=[];
 for(let k=0;k<2;k++){for(let t=0;t<4;t++)for(let side=0;side<2;side++){
  pos.push(-.4+k*.7+(separate?.07*side:0),-.2+t*.2,.2);
  uv.push(k*.8+.1+(splitUV?side*.1:0),t/3);js.push(0,0,0,0);ws.push(1,0,0,0);
  ix.push(k*8+t*2+side);
 }ix.push(0xffffffff);}
 const p=j.meshes[0].primitives[1];
 p.attributes={POSITION:add(Float32Array.from(pos),'VEC3',5126,16),
   JOINTS_0:add(Uint16Array.from(js),'VEC4',5123,16),WEIGHTS_0:add(Float32Array.from(ws),'VEC4',5126,16)};
 if(!missingUV)p.attributes.TEXCOORD_0=add(Float32Array.from(uv),'VEC2',5126,16);
 p.mode=5;p.indices=add(Uint32Array.from(ix),'SCALAR',5125,ix.length);
 if(unknown)p.extensions={SYNTHETIC_unknown_geometry:{}};
 j.materials[1]=emissive?{emissiveTexture:{index:0},emissiveFactor:[1,1,1]}:{pbrMetallicRoughness:{baseColorTexture:{index:0}}};
 j.buffers[0].byteLength=size;const text=Buffer.from(JSON.stringify(j)),jl=Math.ceil(text.length/4)*4;
 const b=Buffer.alloc(28+jl+size);b.writeUInt32LE(0x46546c67,0);b.writeUInt32LE(2,4);b.writeUInt32LE(b.length,8);b.writeUInt32LE(jl,12);b.writeUInt32LE(0x4e4f534a,16);
 b.fill(0x20,20,20+jl);b.set(text,20);b.writeUInt32LE(size,20+jl);b.writeUInt32LE(0x004e4942,24+jl);b.set(Buffer.concat(data),28+jl);
 return b;
}