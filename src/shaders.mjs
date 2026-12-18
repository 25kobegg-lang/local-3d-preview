export const sceneShaders = `
struct Camera {
 basis:vec4f, focus:vec4f, screen:vec4f, flags:vec4f,
 right:vec4f, up:vec4f, back:vec4f, lens:vec4f
};
@group(0) @binding(0) var<uniform> C:Camera;
struct Material { color:vec4f, misc:vec4f, options:vec4f };
@group(1) @binding(0) var<uniform> M:Material;
@group(1) @binding(1) var MaterialSampler:sampler;
@group(1) @binding(2) var MaterialImage:texture_2d<f32>;
@group(1) @binding(3) var<storage, read> Fibers:array<f32>;
@group(1) @binding(4) var bodyTex:texture_2d<f32>;
@group(1) @binding(5) var hairColor:texture_2d<f32>;
@group(1) @binding(6) var transparency:texture_2d<f32>;
@group(1) @binding(7) var<storage, read> FiberAttributes:array<f32>;
@group(1) @binding(8) var<storage, read> FiberIndices:array<u32>;
@group(1) @binding(9) var<uniform> LineMode:vec4f;
fn viewDepth(p:vec3f)->f32{return dot(C.focus.xyz-p,C.back.xyz);}
fn shadeDepth(p:vec3f)->f32{return clamp(.5+(viewDepth(p)-C.focus.w)/(C.basis.z*6.),.00001,.99999);}
fn clip(p:vec3f)->vec4f {
 let v=p-C.focus.xyz;
 let depth=viewDepth(p);
 let w=select(1.,depth,C.flags.w>.5);
 let xy=vec2f(dot(v,C.right.xyz),dot(v,C.up.xyz))-C.lens.xy*w;
 // Reverse-Z, evaluated directly (not 1 minus a nearly-one depth).
 let range=max(C.lens.w-C.lens.z,1e-9);
 let z=select(1.-shadeDepth(p),(C.lens.w-depth)*select(1.,C.lens.z,C.flags.w>.5)/range,C.flags.z>.5);
 return vec4f(xy/vec2f(C.right.w,C.up.w),z,w);
}
struct Solid{
 @builtin(position) coord:vec4f,
 @location(0) norm:vec3f,
 @location(1) uv:vec2f,
 @location(2) pigment:vec4f
};
@vertex fn meshVertex(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) col:vec4f)->Solid{
 return Solid(clip(p),n,uv,col);
}
@fragment fn meshPixel(in:Solid,@builtin(front_facing) front:bool)->@location(0) vec4f{
 let tx=textureSample(MaterialImage,MaterialSampler,in.uv);
 let col=M.color*in.pigment*tx;
 if(M.options.y>.5&&col.a<M.misc.z){discard;}
 if(M.options.x>.5){return vec4f(col.rgb,1.);}
 let n=normalize(in.norm+vec3f(0.000001));
 let key=normalize(vec3f(-.64,.82,.87));
 let fill=normalize(vec3f(.80,.24,-.52));
 let v=C.back.xyz;
 let hemi=.51+.13*n.y;
 let l=clamp(dot(n,key),0.,1.);
 let f=clamp(dot(n,fill),0.,1.);
 let spec=pow(clamp(dot(n,normalize(key+v)),0.,1.),mix(70.,7.,M.misc.x))*(.037+.10*M.misc.y);
 return vec4f(col.rgb*(hemi+(.62*l+.25*f)*C.screen.w)+vec3f(spec),1.);
}

struct LineDraw{
 @builtin(position) coord:vec4f,
 @location(0) @interpolate(linear) metric:vec2f,
 @location(1) @interpolate(flat) segmentLength:f32,
 @location(2) @interpolate(flat) direction:vec3f,
 @location(3) pigment:vec4f,
 @location(4) distanceShade:f32
};
@vertex fn hairVertex(@builtin(vertex_index) v:u32,@builtin(instance_index) edge:u32)->LineDraw{
 let ia=FiberIndices[edge*2u]; let ib=FiberIndices[edge*2u+1u];
 let i=ia*3u; let j=ib*3u;
 let a=vec3f(Fibers[i],Fibers[i+1u],Fibers[i+2u]);
 let b=vec3f(Fibers[j],Fibers[j+1u],Fibers[j+2u]);
 // Trim in camera depth before dividing by W. A strand crossing the near
 // plane must not fan out behind the camera or reverse its screen direction.
 var lo=0.;var hi=1.;
 if(C.flags.z>.5){
  let da=viewDepth(a);let db=viewDepth(b);
  if(max(da,db)<C.lens.z || min(da,db)>C.lens.w){
   return LineDraw(vec4f(0.,0.,2.,1.),vec2f(0.),0.,vec3f(0.),vec4f(0.),0.);
  }
  if(da!=db){
   let t=(C.lens.zw-da)/(db-da);
   lo=max(lo,min(t.x,t.y));hi=min(hi,max(t.x,t.y));
  }
 }
 let start=mix(a,b,lo);let end=mix(a,b,hi);
 let p=clip(start);let q=clip(end);
 let pixels=.5*C.screen.xy;let xy=(q.xy/max(q.w,1e-7)-p.xy/max(p.w,1e-7))*pixels;
 let lengthPx=length(xy);let ux=select(vec2f(1.,0.),xy/max(lengthPx,1e-6),lengthPx>1e-6);
 let uy=vec2f(-ux.y,ux.x);
 let endpoints=array<vec2f,6>(vec2f(0.,-1.),vec2f(1.,-1.),vec2f(0.,1.),vec2f(0.,1.),vec2f(1.,-1.),vec2f(1.,1.));
 let pt=endpoints[v];let margin=.65+C.screen.z*.5;
 // Fetch the endpoint before interpolation: adjacent vertices may occupy
 // unrelated texels on an atlas. The UV stays fixed as the point moves.
 let k=6u*select(ia,ib,pt.x>.5);
 var pigment=vec4f(FiberAttributes[k],FiberAttributes[k+1u],FiberAttributes[k+2u],FiberAttributes[k+3u]);
 if(LineMode.x>.5){
  let uv=vec2f(FiberAttributes[k+4u],FiberAttributes[k+5u]);
  let tx=textureSampleLevel(MaterialImage,MaterialSampler,uv,0.);
  if(C.flags.y>.5){pigment=vec4f(tx.rgb,1.);}
  else{
   pigment*=tx;
   if(LineMode.y<.5){pigment.a=1.;}
   if(LineMode.y>1.5){pigment.a=select(0.,1.,pigment.a>=LineMode.z);}
  }
 }
 let screenOffset=uy*pt.y*margin+ux*.57*(2.*pt.x-1.);
 let pos=select(p,q,pt.x>.5);
 let projected=vec4f(pos.xy+screenOffset/pixels*pos.w,pos.zw);
 return LineDraw(projected,vec2f(pt.y*margin,pt.x*(lengthPx+1.14)-.57),lengthPx,
  normalize(b-a+vec3f(.00000001)),pigment,shadeDepth(select(start,end,pt.x>.5)));
}
struct HairOut{@location(0) weighted:vec4f,@location(1) coverage:vec4f};
@fragment fn hairPixel(o:LineDraw)->HairOut{
 let h=.5*C.screen.z;
 let cross=max(0.,min(.5,o.metric.x+h)-max(-.5,o.metric.x-h));
 let ends=clamp(min(o.metric.y,o.segmentLength-o.metric.y)+.5,0.,1.);
 let ink=cross*ends*o.pigment.a;
 if(ink<.0008){discard;}
 let L=normalize(vec3f(-.63,.82,.85));
 let eye=C.back.xyz;
 let dotH=dot(o.direction,normalize(L+eye));
 let softSheen=pow(max(0.,1.-dotH*dotH),1.7);
 let depth=o.distanceShade;
 let lit=select(.52+(.35*softSheen+.27*(1.-depth))*C.screen.w,1.,LineMode.w>.5);
 // Constant normalization leaves the weighted mean unchanged and reduces FP16 overflow.
 let mass=ink*exp(-11.*depth);
 return HairOut(vec4f(o.pigment.rgb*lit*mass,mass),vec4f(ink));
}

@vertex fn screenVertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.,0.,1.);
}
fn srgb(x:vec3f)->vec3f{
 return select(1.055*pow(max(x,vec3f(0.)),vec3f(1./2.4))-.055,12.92*x,x<=vec3f(.0031308));
}
@fragment fn screenPixel(@builtin(position) cur:vec4f)->@location(0) vec4f{
 let point=vec2i(cur.xy);let base=textureLoad(bodyTex,point,0);let h=textureLoad(hairColor,point,0);
 let hairAlpha=1.-clamp(textureLoad(transparency,point,0).r,0.,1.);
 let uv=cur.xy/C.screen.xy;
 let centre=clamp(1.-length((uv-vec2f(.5,.46))*vec2f(1.,1.15))*1.11,0.,1.);
 let grid=pow(clamp(1.-length(fract(cur.xy/30.)-.5)*5.,0.,1.),2.4);
 let backdrop=mix(vec3f(.017,.025,.032),vec3f(.032,.052,.065),centre)+vec3f(grid*.015);
 let composite=mix(mix(backdrop,base.rgb,base.a),h.rgb/max(h.a,1e-6),hairAlpha);
 return vec4f(clamp(srgb(composite),vec3f(0.),vec3f(1.)),1.);
}
`;
