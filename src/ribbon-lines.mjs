// Optional local-preview representation of a zero-area four-station triangle strip.
// This is not a proprietary-format reader. Never manufacture missing UVs,
// normalise weights, merge unrelated runs, or touch a ribbon with actual width.
export function collapsedFourPointStrips(p,raw,marker){
 const n=p.pos.length/3;if(!raw||n%8||raw.length<n||raw.length>n+n/8)return null;
 const first=new Uint32Array(n/2),used=new Uint8Array(n),vert=(a,i,j,c)=>{for(let k=0;k<c;k++)if(a[i*c+k]!==a[j*c+k])return false;return true;};
 const attrs=[[p.pos,3],[p.uv,2],[p.color,p.colorComponents],[p.joints,4],[p.weights,4]];
 for(const group of p.extra??[])attrs.push([group.joints,4],[group.weights,4]);
 let at=0,points=0;
 while(at<raw.length){
  if(at+8>raw.length)return null;
  const start=points;
  for(let j=0;j<4;j++){
   const a=raw[at++],b=raw[at++];
   if(a>=n||b>=n||a===b||used[a]||used[b])return null;
   if(attrs.some(([attr,c])=>attr&&!vert(attr,a,b,c)))return null;
   for(let k=start;k<points;k++)if(vert(p.pos,first[k],a,3))return null;
   used[a]=used[b]=1;first[points++]=a;
  }
  if(at<raw.length&&raw[at++]!==marker)return null;
 }
 if(points!==n/2)return null;
 const pick=(arr,c)=>{if(!arr)return null;const a=new arr.constructor(points*c);for(let i=0;i<points;i++)for(let k=0;k<c;k++)a[i*c+k]=arr[first[i]*c+k];return a;};
 const indices=new Uint32Array(points/4*6);
 for(let s=0,k=0;s<points;s+=4){indices[k++]=s;indices[k++]=s+1;indices[k++]=s+1;indices[k++]=s+2;indices[k++]=s+2;indices[k++]=s+3;}
 return {...p,topology:'lines',pos:pick(p.pos,3),normal:null,uv:pick(p.uv,2),color:pick(p.color,p.colorComponents),joints:pick(p.joints,4),weights:pick(p.weights,4),indices,extra:p.extra?.map(x=>({joints:pick(x.joints,4),weights:pick(x.weights,4)}))??null};
}