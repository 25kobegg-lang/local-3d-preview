import {deflateSync} from 'node:zlib';
function crc(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return (c^0xffffffff)>>>0;}
function chunk(name,bytes){let head=Buffer.alloc(8),tail=Buffer.alloc(4),key=Buffer.from(name);head.writeUInt32BE(bytes.length);key.copy(head,4);tail.writeUInt32BE(crc(Buffer.concat([key,bytes])));return Buffer.concat([head,bytes,tail]);}
export function checker(a=[244,171,61,255],b=[67,184,176,255]){
 const hd=Buffer.alloc(13);hd.writeUInt32BE(4,0);hd.writeUInt32BE(4,4);hd[8]=8;hd[9]=6;
 let raw=[];for(let j=0;j<4;j++){raw.push(0);for(let i=0;i<4;i++)raw.push(...((i+j)%2?a:b));}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hd),chunk('IDAT',deflateSync(Buffer.from(raw))),chunk('IEND',Buffer.alloc(0))]);
}
export function makeFixture(opt={}){
 const blocks=[],views=[],accessors=[];let end=0;
 function view(a){const b=Buffer.from(a.buffer,a.byteOffset,a.byteLength),pad=(4-b.length%4)%4,i=views.length;views.push({buffer:0,byteOffset:end,byteLength:b.length});blocks.push(b,Buffer.alloc(pad));end+=b.length+pad;return i;}
 function get(a,type,n,componentType=5126,extra={}){const i=accessors.length;accessors.push({bufferView:view(a),componentType,count:n,type,...extra});return i;}
 const f=(a,...x)=>get(new Float32Array(a),...x);
 const a=f([-.8,-.55,0,.8,-.55,0,.8,.7,0,-.8,.7,0],'VEC3',4);
 const normal=f([0,0,1,0,0,1,0,0,1,0,0,1],'VEC3',4);
 const uv=f([0,1,1,1,1,0,0,0],'VEC2',4);
 const j=get(new Uint8Array([0,0,0,0,0,0,0,0,1,0,0,0,1,0,0,0]),'VEC4',4,5121);
 const w=get(new Uint8Array([255,0,0,0,255,0,0,0,255,0,0,0,255,0,0,0]),'VEC4',4,5121,{normalized:true});
 const p=f([-.65,.72,.02,-.75,1.17,.12, .18,.72,.03,.28,1.35,.11],'VEC3',4);
 const hp=f([.23,.75,.72,.18,.45,.74,.23,.75,.72,.18,.45,.74],'VEC3',4);
 const tr=get(new Uint16Array([0,1,2,0,2,3]),'SCALAR',6,5123);
 const li=get(new Uint8Array([0,1,2,3]),'SCALAR',4,5121);
 const tm=f([0,1,2],'SCALAR',3,5126,{min:[0],max:[2]});
 const a1=f([0,0,0,0,.45,0,0,0,0],'VEC3',3);
 const iden=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const ib=f([...iden,...iden],'MAT4',2);
 const doc={asset:{version:'2.0',generator:'Fiberbench synthetic test generator'},scene:0,scenes:[{nodes:[0,2]}],
  nodes:[{name:'Synthetic fixture base',children:[1]},{name:'Lift joint'},{name:'Imported color checker',mesh:0,skin:0}],
  meshes:[{primitives:[{attributes:{POSITION:a,NORMAL:normal,TEXCOORD_0:uv,JOINTS_0:j,WEIGHTS_0:w},indices:tr,material:0},
  {mode:1,attributes:{POSITION:p,COLOR_0:hp,JOINTS_0:j,WEIGHTS_0:w},indices:li,material:1}]}],
  skins:[{joints:[0,1],inverseBindMatrices:ib,skeleton:0}],
  animations:[{name:'Synthetic lift',samplers:[{input:tm,output:a1,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:1,path:'translation'}}]}],
  materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},roughnessFactor:.55,metallicFactor:0},doubleSided:true},{pbrMetallicRoughness:{baseColorFactor:[1,.94,.67,1],metallicFactor:0}}],
  images:[{bufferView:view(checker()),mimeType:'image/png'}],textures:[{source:0}],accessors,bufferViews:views,buffers:[{byteLength:end}]};
 // A four-point UV strand in front of the checker. Each test action moves the
 // whole strand with a different joint transform and a different duration.
 if(opt.animatedStrand){
  const hair=doc.meshes[0].primitives[1];
  hair.indices=get(new Uint8Array([0,1,1,2,2,3]),'SCALAR',6,5121);
  hair.attributes={
   POSITION:f([-.64,.075,.16,-.42,.075,.16,-.2,.075,.16,0,.075,.16].map((v,i)=>opt.motion&&i%3===0?v+.27:v),'VEC3',4),
   TEXCOORD_0:f([.125,.125,.125,.125,.375,.125,.375,.125],'VEC2',4),
   JOINTS_0:get(new Uint8Array(Array.from({length:4},()=>[1,0,0,0]).flat()),'VEC4',4,5121),
   WEIGHTS_0:w
  };
  doc.images.push({bufferView:view(checker([0,255,0,255],[255,0,255,255])),mimeType:'image/png'});
  doc.textures.push({source:1});
  doc.materials[1]={pbrMetallicRoughness:{baseColorTexture:{index:1}}};
  doc.animations.push({name:'Synthetic glide',
   samplers:[{input:f([0,.5,1],'SCALAR',3,5126,{min:[0],max:[1]}),output:f([0,0,0,.32,0,0,0,0,0],'VEC3',3)}],
   channels:[{sampler:0,target:{node:1,path:'translation'}}]
  });
  doc.buffers[0].byteLength=end;
 }
 if(opt.motion){
  const names=['Translate strand','Rotate strand','Discrete strand','Open seam','Stationary strand'];
  const ts=[0,.5,1,1.5,2],q=a=>[0,0,Math.sin(a*.5),Math.cos(a*.5)];
  const offset=y=>[0,y,0];
  const paths=['translation','rotation','translation','translation','rotation'];
  const values=[
   [0,.34,.34,-.21,0].flatMap(offset),[0,.7,0,-.7,0].flatMap(q),
   [0,.55,.55,-.55,0].flatMap(offset),[0,.15,.30,.45,.55].flatMap(offset),
   [...q(0),...q(0),...q(0),...q(0),0,0,0,-1]
  ];
  names.forEach((name,index)=>{
   const path=paths[index],interpolation=index===2?'STEP':'LINEAR';
   doc.animations.push({name,samplers:[{input:f(ts,'SCALAR',5,5126,{min:[0],max:[2]}),
    output:f(values[index],path==='rotation'?'VEC4':'VEC3',5),interpolation}],
    channels:[{sampler:0,target:{node:1,path}}]});
  });
  doc.buffers[0].byteLength=end;
 }
 if(opt.weightSets){
  const attrs=doc.meshes[0].primitives[0].attributes;
  for(const [k,{joint,weight}] of opt.weightSets.entries()){
   const repeat=value=>Array.from({length:4},()=>[value,0,0,0]).flat();
   attrs['JOINTS_'+k]=get(new Uint8Array(repeat(joint)),'VEC4',4,5121);
   attrs['WEIGHTS_'+k]=f(repeat(weight),'VEC4',4);
  }
  doc.buffers[0].byteLength=end;
 }
 if(opt.texture){
  const v={bufferView:view(opt.texture),mimeType:opt.mime??'image/ktx2'};
  doc.buffers[0].byteLength=end;
  if(opt.basis){
   const source=doc.images.push(v)-1;
   doc.textures=[{...(opt.backup?{source:0}:{}),extensions:{KHR_texture_basisu:{source}}}];
   doc.extensionsUsed=['KHR_texture_basisu'];
   if(!opt.backup)doc.extensionsRequired=['KHR_texture_basisu'];
  }else doc.images=[v];
 }
 if(opt.imageUri)doc.images[0]={uri:opt.imageUri};
 if(opt.bufferUri)doc.buffers[0].uri=opt.bufferUri;
 if(opt.badAccessor)doc.accessors[0].count=123456;
 if(opt.extension)doc.extensionsRequired=[opt.extension];
 if(opt.custom)doc.extras={fiberbenchHair:{version:999}};
 if(opt.strip){
  const {mode,source}=opt.strip,prim=doc.meshes[0].primitives[mode>=4?0:1];
  const component=source instanceof Uint8Array?5121:source instanceof Uint16Array?5123:5125;
  prim.mode=mode;prim.indices=get(source,'SCALAR',source.length,component);
  doc.buffers[0].byteLength=end;
 }
 if(opt.modify){const before=end;opt.modify(doc,f);if(end!==before)doc.buffers[0].byteLength=end;}
 let jb=Buffer.from(JSON.stringify(doc)),jp=Buffer.alloc((4-jb.length%4)%4,0x20),bn=Buffer.concat(blocks),header=Buffer.alloc(12),jhead=Buffer.alloc(8),bhead=Buffer.alloc(8);
 header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+jb.length+jp.length+8+bn.length,8);
 jhead.writeUInt32LE(jb.length+jp.length,0);jhead.writeUInt32LE(0x4e4f534a,4);bhead.writeUInt32LE(bn.length,0);bhead.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([header,jhead,jb,jp,bhead,bn]);
}

// Synthetic geometry only. No downloadable examples and no user files.
export const asciiFBX = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXVersion: 7400
}
Objects:  {
	Geometry: 1, "Geometry::Triangle", "Mesh" {
		Vertices: *9 {
			a: -1,-1,0,1,-1,0,0,1,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
	}
	Model: 2, "Model::Triangle", "Mesh" {
		Version: 232
	}
}
Connections:  {
	C: "OO",1,2
	C: "OO",2,0
}
`;
export const asciiOBJ = 'mtllib color.mtl\nv -1 -1 0\nv 1 -1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0.5 1\nusemtl A\nf 1/1 2/2 3/3\n';
export const asciiSTL = 'solid example\nfacet normal 0 0 1\nouter loop\nvertex -1 -1 0\nvertex 1 -1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid example\n';
