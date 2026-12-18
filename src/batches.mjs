// Avoid one GPU storage allocation and draw call per exported hair strand.
// Build the same groups once, then stream only the posed vertex data.
export function drawBatches(posed){
 const batches=[],current=new Map();
 for(let i=0;i<posed.length;i++){
  const p=posed[i],mesh=p.topology==='triangles';
  // Textured lines share a sampler only when they use the same material.
  const key=(mesh?'mesh:':'lines:')+(p.uv?'uv:':'no-uv:')+p.material;
  let batch=current.get(key);
  const floats=mesh?p.pos.length*4:p.indices.length*7;
  if(!batch||batch.floats+floats>4_000_000||batch.count+p.indices.length>2_000_000){
   batch={topology:p.topology,material:p.material,ids:[],floats:0,count:0};
   current.set(key,batch);batches.push(batch);
  }
  batch.ids.push(i);batch.floats+=floats;batch.count+=p.indices.length;
 }
 return batches;
}
const clamp=x=>Math.min(1,Math.max(0,x));
function channel(o,i,j){
 return o.color&&j<o.colorComponents?clamp(o.color[i*o.colorComponents+j]):1;
}
export function packBatch(batch,posed,materials,withIndices=true,target=null){
 const vertices=target&&target.length===batch.floats?target:new Float32Array(batch.floats);
 const indices=withIndices&&batch.topology==='triangles'?new Uint32Array(batch.count):null;
 let v=0,ix=0;
 for(const id of batch.ids){
  const o=posed[id];
  if(batch.topology==='triangles'){
   const base=v/12;
   if(indices)for(const index of o.indices)indices[ix++]=base+index;
   for(let i=0;i<o.pos.length/3;i++,v+=12){
    for(let j=0;j<3;j++){
     vertices[v+j]=o.pos[3*i+j];vertices[v+3+j]=o.normal?o.normal[3*i+j]:(j===2?1:0);
    }
    if(o.uv){vertices[v+6]=o.uv[2*i];vertices[v+7]=o.uv[2*i+1];}
    for(let j=0;j<4;j++)vertices[v+8+j]=channel(o,i,j);
   }
  }else{
   const factor=materials[o.material].factor;
   for(let i=0;i<o.indices.length;i+=2,v+=14){
    for(let k=0;k<2;k++){
     const n=o.indices[i+k];
     for(let j=0;j<3;j++)vertices[v+3*k+j]=o.pos[3*n+j];
     for(let j=0;j<4;j++)vertices[v+6+4*k+j]=channel(o,n,j)*factor[j];
    }
   }
  }
 }
 return {vertices,indices};
}
