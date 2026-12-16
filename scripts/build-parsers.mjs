// Maintainer-only build. The end-user zip includes the result and needs neither npm nor a connection.
// Run from a temporary directory containing the pinned packages, not from the distribution.
import {createRequire} from 'node:module';
import {readFileSync as read, writeFileSync as write} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const require=createRequire(resolve('package.json'));
const pins={three:'0.187.0',esbuild:'0.28.2',fflate:'0.8.3',earcut:'3.0.2'};
for(const [name,version] of Object.entries(pins)){
 if(JSON.parse(read('node_modules/'+name+'/package.json')).version!==version)throw Error('Check build dependency: '+name);
}
function splice(src,head,tail,replace){
 const i=src.indexOf(head),j=src.indexOf(tail,i+1);
 if(i<0||j<i)throw Error('Upstream parser changed: '+head);
 return src.slice(0,i)+replace+src.slice(j);
}
const entry = [
 'import {Mesh, MeshPhongMaterial} from "three";',
 ...['OBJ','STL','FBX'].map(f=>'import {'+f+'Loader} from "three/addons/loaders/'+f+'Loader.js";'),
 'export const readFBX=b=>new FBXLoader().parse(b);',
 'export const readOBJ=s=>new OBJLoader().parse(s);',
 'export function readSTL(b){const g=new STLLoader().parse(b);return new Mesh(g,new MeshPhongMaterial({vertexColors:!!g.attributes.color}));}',
].join('\n');
const result=await require('esbuild').build({
 stdin:{contents:entry,resolveDir:process.cwd()}, bundle:true,format:'esm',treeShaking:true,
 define:{window:'undefined',__THREE_DEVTOOLS__:'undefined'},
 write:false,minify:true,target:'es2022',legalComments:'none',drop:['console'],
 plugins:[{name:'parse-byte-arrays-only',setup(build){
  build.onResolve({filter:/^three$/},()=>({path:resolve('node_modules/three/src/Three.Core.js')}));
  build.onLoad({filter:/\/(FBX|OBJ|STL)Loader\.js$/},({path})=>{
   const f=path.match(/(OBJ|STL|FBX)Loader\.js$/)[1];
   let s=read(path,'utf8');
   s=splice(s,'class '+f+'Loader extends Loader {','\n\tparse( ','class '+f+'Loader { '+(f==='OBJ'?'materials=null;':''));
   if(f==='FBX'){
    s=s.replace('parse( FBXBuffer, path ) {','parse( FBXBuffer, path ) {try {');
    s=splice(s,'const textureLoader = new TextureLoader','\n\t}\n\n}',[
     'return new FBXTreeParser(null,null,false).parse(fbxTree);',
     '} finally {fbxTree=connections=sceneGraph=null;}'
    ].join('\n'));
    s=splice(s,'\n\tparseImages() {','// Parse nodes in FBXTree.Objects.Texture',[
     '\nparseImages(){const images=Object.create(null);',
     'for(const [id,v] of Object.entries(fbxTree.Objects.Video??{}))',
     'images[id]={name:v.RelativeFilename||v.Filename||"",content:v.Content};',
     'return images;}\n'
    ].join('\n'));
    s=splice(s,'\n\tloadTexture( textureNode, images ) {','// Parse nodes in FBXTree.Objects.Material',[
     '\nloadTexture(n,imgs){const t=new Texture();',
     't.localImage=imgs[connections.get(n.id)?.children[0]?.ID]??{name:n.FileName};return t;}\n'
    ].join('\n'));
    s=s.replace('const arrayLength = reader.getUint32();',[
     'const arrayLength = reader.getUint32();',
     'const size=arrayLength*({d:8,f:4,i:4,l:8,b:1,c:1}[type]);',
     'if(arrayLength>12000000||(this.total=(this.total||0)+size)>168*1024*1024)throw Error("FBX array limit");'
    ].join('\n')).replace('reader.getArrayBuffer( compressedLength ) ) );','reader.getArrayBuffer( compressedLength ) ), {out:new Uint8Array(size)} );')
     .replace('if ( endOffset === 0 ) return null;', 'if ( endOffset === 0 ) return null; if (endOffset>reader.size() || endOffset<reader.getOffset()) throw Error("FBX length");');
   }
   return {contents:s,resolveDir:dirname(path)};
  });
 }}]
});
const text=result.outputFiles[0].text;
if(/(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|import)\s*\(/.test(text))throw Error('Unexpected network dependency in parser bundle');
write(resolve(root,'src/parsers.mjs'),'// Three.js byte parsers only. Notices: docs/THIRD_PARTY.md. See scripts/build-parsers.mjs.\n'+text);
const names=['three','fflate','earcut'];
write(resolve(root,'docs/THIRD_PARTY.md'),'# Third-party notices\n\n'+
 'src/parsers.mjs bundles a modified subset of Three.js: OBJ/FBX/STL in-memory parsers, math and data structures. The FBX parser has bounded arrays and uses local image descriptors instead of loaders. No network loader is exposed. The included Three.js sources incorporate fflate and Earcut. Versions below identify the packages used to obtain notices.\n\n'+
 names.map(n=>'## '+n+' '+pins[n]+'\n\n~~~\n'+read('node_modules/'+n+'/LICENSE','utf8').trim()+'\n~~~\n').join('\n'));
