export const sceneShaders = `
struct Camera { basis:vec4f, focus:vec4f, screen:vec4f, flags:vec4f };
@group(0) @binding(0) var<uniform> C:Camera;
struct Material { color:vec4f, misc:vec4f, options:vec4f };
@group(1) @binding(0) var<uniform> M:Material;
@group(1) @binding(1) var MaterialSampler:sampler;
@group(1) @binding(2) var MaterialImage:texture_2d<f32>;
@group(1) @binding(3) var<storage, read> Fibers:array<f32>;
@group(1) @binding(4) var bodyTex:texture_2d<f32>;
@group(1) @binding(5) var hairColor:texture_2d<f32>;
@group(1) @binding(6) var transparency:texture_2d<f32>;
fn clip(p:vec3f)->vec3f {
 let xyz=p-C.focus.xyz;
 let co=cos(C.basis.x);let si=sin(C.basis.x);
 let cp=cos(C.basis.y);let sp=sin(C.basis.y);
 let forward=-si*xyz.x+co*xyz.z;
 let right=co*xyz.x+si*xyz.z;
 let up=cp*xyz.y-sp*forward;
 let depth=sp*xyz.y+cp*forward;
 return vec3f(right/(C.basis.z*C.basis.w),up/C.basis.z,clamp(.5-depth/(C.basis.z*6.),.00001,.99999));
}
struct Solid{
 @builtin(position) coord:vec4f,
 @location(0) norm:vec3f,
 @location(1) uv:vec2f,
 @location(2) pigment:vec4f
};
@vertex fn meshVertex(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) col:vec4f)->Solid{
 return Solid(vec4f(clip(p),1.),n,uv,col);
}
@fragment fn meshPixel(in:Solid,@builtin(front_facing) front:bool)->@location(0) vec4f{
 let tx=textureSample(MaterialImage,MaterialSampler,in.uv);
 let col=M.color*in.pigment*tx;
 if(M.options.y>.5&&col.a<M.misc.z){discard;}
 if(M.options.x>.5){return vec4f(col.rgb,1.);}
 let n=normalize(in.norm+vec3f(0.000001));
 let key=normalize(vec3f(-.64,.82,.87));
 let fill=normalize(vec3f(.80,.24,-.52));
 let v=vec3f(-sin(C.basis.x)*cos(C.basis.y),sin(C.basis.y),cos(C.basis.x)*cos(C.basis.y));
 let hemi=.51+.13*n.y;
 let l=clamp(dot(n,key),0.,1.);
 let f=clamp(dot(n,fill),0.,1.);
 let spec=pow(clamp(dot(n,normalize(key+v)),0.,1.),mix(70.,7.,M.misc.x))*(.037+.10*M.misc.y);
 return vec4f(col.rgb*(hemi+(.62*l+.25*f)*C.screen.w)+vec3f(spec),1.);
}

struct LineDraw{
 @builtin(position) coord:vec4f,
 @location(0) metric:vec2f,
 @location(1) @interpolate(flat) segmentLength:f32,
 @location(2) @interpolate(flat) direction:vec3f,
 @location(3) pigment:vec4f
};
@vertex fn hairVertex(@builtin(vertex_index) v:u32,@builtin(instance_index) edge:u32)->LineDraw{
 let i=edge*14u;
 let a=vec3f(Fibers[i],Fibers[i+1u],Fibers[i+2u]);let b=vec3f(Fibers[i+3u],Fibers[i+4u],Fibers[i+5u]);
 let c0=vec4f(Fibers[i+6u],Fibers[i+7u],Fibers[i+8u],Fibers[i+9u]);let c1=vec4f(Fibers[i+10u],Fibers[i+11u],Fibers[i+12u],Fibers[i+13u]);
 let p=clip(a);let q=clip(b);
 let pixels=.5*C.screen.xy;let xy=(q.xy-p.xy)*pixels;
 let lengthPx=max(length(xy),.0001);let ux=xy/lengthPx;
 let uy=vec2f(-ux.y,ux.x);
 let endpoints=array<vec2f,6>(vec2f(0.,-1.),vec2f(1.,-1.),vec2f(0.,1.),vec2f(0.,1.),vec2f(1.,-1.),vec2f(1.,1.));
 let pt=endpoints[v];let margin=.65+C.screen.z*.5;
 let screenOffset=uy*pt.y*margin+ux*.57*(2.*pt.x-1.);
 return LineDraw(vec4f(mix(p,q,pt.x)+vec3f(screenOffset/pixels,0.),1.),vec2f(pt.y*margin,pt.x*(lengthPx+1.14)-.57),lengthPx,normalize(b-a+vec3f(.00000001)),mix(c0,c1,pt.x));
}
struct HairOut{@location(0) weighted:vec4f,@location(1) coverage:vec4f};
@fragment fn hairPixel(o:LineDraw)->HairOut{
 let h=.5*C.screen.z;
 let cross=max(0.,min(.5,o.metric.x+h)-max(-.5,o.metric.x-h));
 let ends=clamp(o.metric.y+.5,0.,1.)*clamp(o.segmentLength-o.metric.y+.5,0.,1.);
 let ink=cross*ends*o.pigment.a;
 if(ink<.0008){discard;}
 let L=normalize(vec3f(-.63,.82,.85));
 let eye=vec3f(-sin(C.basis.x)*cos(C.basis.y),sin(C.basis.y),cos(C.basis.x)*cos(C.basis.y));
 let dotH=dot(o.direction,normalize(L+eye));
 let softSheen=pow(max(0.,1.-dotH*dotH),1.7);
 let depth=o.coord.z;
 let lit=.52+(.35*softSheen+.27*(1.-depth))*C.screen.w;
 let mass=ink*exp(-11.*(depth-.40));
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


