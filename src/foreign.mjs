import {readOBJ,readFBX,readSTL} from './parsers.mjs';
import {derivedNormals,imageDimensions} from './glb.mjs';
import {mul} from './math.mjs';

const fail=s=>{throw Error(s);};
const clamp=x=>Math.min(1,Math.max(0,x));
const finite=a=>a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8);
const color=x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4);

async function readMaterials(files){
 const result=new Map();
 for(const file of files){
  if(file.size>4*1024*1024)fail('MTL 文件超过 4 MiB。');
  let mat;
  for(const row of (await file.text()).split(/\r?\n/)){
   const line=row.replace(/#.*/,'').trim();
   const op=line.split(/\s/,1)[0],arg=line.slice(op.length).trim();
   if(op==='newmtl'){mat={};result.set(arg,mat);}
   else if(op==='Kd'&&mat){
    const rgb=arg.split(/\s+/).slice(0,3).map(Number);
    if(rgb.length===3&&finite(rgb))mat.rgb=rgb.map(v=>color(clamp(v)));
   }else if(op==='map_Kd'&&mat){
    mat.image={name:arg.replace(/^(-\w+\s+(?:-?[\d.]+\s+)+)+/,'').replace(/^"|"$/g,'')};
   }
  }
 }
 return result;
}

// Convert only standard mesh/line + diffuse + node/skin animation data into
// Fiberbench's own pose and draw pipeline; no external renderer or URL loaders.
export async function convertForeign(type,file,sidecars,local){
 const warnings=new Set(),mtl=type==='obj'?await readMaterials(sidecars):new Map();
 let root;
 try{
  if(type==='obj')root=readOBJ(await file.text());
  else root=(type==='fbx'?readFBX:readSTL)(await file.arrayBuffer());
 }catch{
  fail(type.toUpperCase()+' 解析失败，请检查文件格式、版本及规模。FBX 建议二进制 7.4 或以上。');
 }
 if(type==='obj'&&root.materialLibraries?.length&&!mtl.size)warnings.add('未选择 MTL，先显示几何。要预览颜色，请一并选择 OBJ、MTL 和贴图。');
 const nodes=[],order=[],parentIds=[-1],objects=[root],ids=new Map(),names=new Map();
 for(let i=0;i<objects.length;i++){
  const o=objects[i],n={t:o.position.toArray(),r:o.quaternion.toArray(),s:o.scale.toArray(),matrix:null,children:[]};
  if(!finite([...n.t,...n.s,...n.r]))fail('节点变换超出范围。');
  ids.set(o,i);nodes.push(n);order.push(i);
  if(o.name)names.set(o.name,names.has(o.name)?null:i);
  if(objects.length+o.children.length>65536)fail('节点总数超过 65536。');
  for(const child of o.children){n.children.push(objects.length);objects.push(child);parentIds.push(i);}
 }
 const materials=[],images=[],skins=[],primitives=[],clips=[];
 const materialIds=new Map(),imageIds=new Map();
 let pixels=0,vertices=0,indexCount=0,keyBytes=0,jointCount=0;
 async function diffuse(desc){
  if(!desc)return -1;
  let b;
  if(desc.content?.byteLength)b=new Uint8Array(desc.content);
  else if(typeof desc.content==='string'&&desc.content.length){
   try{b=Uint8Array.from(atob(desc.content),x=>x.charCodeAt(0));}catch{/* try local file */}
  }
  const id=b?desc:desc.name;
  if(imageIds.has(id))return imageIds.get(id);
  if(!b&&desc.name)b=await local(desc.name);
  if(!b){warnings.add('缺少底色贴图；请与 PNG 或 JPEG 一并选择。');return -1;}
  const mime=b[0]===137?'image/png':b[0]===255?'image/jpeg':null;
  if(!mime){warnings.add('不支持该贴图格式，底色只读取 PNG 和 JPEG。');return -1;}
  const [width,height]=imageDimensions(b,mime);
  pixels+=width*height;
  if(!width||!height||width>8192||height>8192||pixels>80_000_000||images.length>=1024)fail('纹理数量或尺寸过大。');
  imageIds.set(id,images.length);
  return images.push({mime,width,height,bytes:b})-1;
 }
 async function material(m){
  if(materialIds.has(m))return materialIds.get(m);
  if(materials.length>=16384)fail('材质超过 16384 项。');
  const override=mtl.get(m?.name);
  const rgb=override?.rgb??m?.color?.toArray()??[.72,.72,.72];
  if(!finite(rgb))fail('材质颜色无效。');
  const image=await diffuse(override?.image??m?.map?.localImage);
  const index=materials.push({factor:[...rgb.map(clamp),1],image,sampler:{},rough:.6,metal:0,alpha:'OPAQUE',unlit:false,cut:.5})-1;
  materialIds.set(m,index);return index;
 }
 for(const [node,o] of objects.entries()){
  if(!o.isMesh&&!o.isLine){if(o.isPoints)warnings.add('暂不显示点云。');continue;}
  const g=o.geometry,a=g.attributes;
  if(!a.position?.count)continue;
  if(g.morphAttributes?.position?.length)warnings.add('变形键只预览基础网格。');
  let skin;
  if(o.isSkinnedMesh&&o.skeleton){
   const s=o.skeleton,joints=s.bones.map(b=>ids.get(b));
   jointCount+=joints.length;
   if(jointCount>131072||joints.includes(undefined)||!a.skinIndex||!a.skinWeight)fail('FBX 骨骼层级不完整或超出限制。');
   const ib=s.boneInverses.map(m=>mul(m.elements,o.bindMatrix.elements));
   skin=skins.push({joints,ib})-1;
  }
  const index=g.getIndex(),n=index?index.count:a.position.count;
  const groups=g.groups.length?g.groups:[{start:0,count:n,materialIndex:0}];
  for(const group of groups){
   const {start,count}=group;
   if(!count)continue;
   const first=index?0:start,size=index?a.position.count:count;
   const total=o.isLine&&!o.isLineSegments?2*(count-1):count;
   vertices+=size;indexCount+=total;
   if(vertices>2_000_000||indexCount>6_000_000||primitives.length>=131072)fail('模型过大，请分批导出（最多 200 万顶点 / 600 万索引）。');
   if(start+count>n||total%(o.isLine?2:3))fail('图元索引范围无效。');
   function take(v,d){
    if(!v)return null;
    const data=v.array.subarray(first*d,(first+size)*d);
    if(v.itemSize!==d||data.length!==size*d||!finite(data))fail('几何属性无效。');
    return data;
   }
   const pos=take(a.position,3),color=take(a.color,3),joints=take(a.skinIndex,4),weights=take(a.skinWeight,4);
   if(skin!==undefined&&joints.some(v=>v>=skins[skin].joints.length))fail('蒙皮关节引用无效。');
   const indices=new Uint32Array(total);
   for(let k=0;k<total;k++){
    const i=total===count?k:Math.floor(k/2)+k%2;
    indices[k]=index?index.getX(start+i):i;
    if(indices[k]>=size)fail('网格索引越界。');
   }
   const normal=take(a.normal,3)??(o.isMesh?derivedNormals(pos,indices):null);
   const uv=take(a.uv,2)?.slice()??null;
   if(uv)for(let i=1;i<uv.length;i+=2)uv[i]=1-uv[i];
   const m=Array.isArray(o.material)?o.material[group.materialIndex]:o.material;
   primitives.push({topology:o.isMesh?'triangles':'lines',node,skin,pos,normal,uv,color,colorComponents:color?3:0,indices,material:await material(m),joints,weights});
  }
 }
 if(!primitives.length)fail('没有可预览的三角网格或线段。');
 for(const c of root.animations??[]){
  const tracks=[];let duration=0;
  for(const t of c.tracks){
   const hit=/^(.*)\.(position|quaternion|scale)$/.exec(t.name);
   const nid=hit?names.get(hit[1]):null;
   if(nid==null){warnings.add('跳过无法匹配或非节点的动画轨道。');continue;}
   const path={position:'translation',quaternion:'rotation',scale:'scale'}[hit[2]];
   const time=t.times,value=t.values,dims=path==='rotation'?4:3;
   keyBytes+=time.byteLength+value.byteLength;
   if(keyBytes>64*1024*1024||clips.length>=1024||tracks.length>=65536)fail('动画数据过大。');
   if(!time.length||!finite(time)||!finite(value)||time.length*dims!==value.length)fail('动画采样无效。');
   duration=Math.max(duration,time.at(-1));
   tracks.push({path,nid,time,value,dims,inter:'LINEAR'});
  }
  if(tracks.length)clips.push({name:c.name.slice(0,100)||'动画 '+(clips.length+1),duration,tracks});
 }
 return {nodes,parents:Int32Array.from(parentIds),order,primitives,materials,images,skins,clips,warnings:[...warnings]};
}
