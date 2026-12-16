// Maintainer: run from a throwaway tooling folder with three@0.187.0 installed.
// Pins the exact downloaded upstream files; no runtime CDN, worker or fetch.
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {createHash} from 'node:crypto';
const path='node_modules/three/examples/jsm/libs/basis/';
const js=read(path+'basis_transcoder.js'),wasm=read(path+'basis_transcoder.wasm');
const want=['8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1','6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a'];
if([js,wasm].some((b,i)=>createHash('sha256').update(b).digest('hex')!==want[i]))throw Error('Basis artifacts differ from the pinned Three.js package.');
const url=n=>new URL('../src/'+n,import.meta.url);
const header='// Bundled Basis Universal (Apache-2.0), see docs/BASIS-LICENSE.txt and docs/BASIS-NOTICE.txt.\n';
let text=js.toString().slice(0,js.toString().lastIndexOf("if (typeof exports === 'object'"));
if(!text.includes('var BASIS ='))throw Error('Unrecognized transcoder wrapper.');
// Strip all fallback URL / filesystem reads from the upstream Emscripten wrapper.
function segment(source,start,end,replacement){
 const a=source.indexOf(start),b=source.indexOf(end,a+1);
 if(a<0||b<a)throw Error('Unexpected Emscripten wrapper; review the new dependency.');
 return source.slice(0,a)+replacement+source.slice(b);
}
text=segment(text,'var ENVIRONMENT_IS_WEB','var out=',
 'var moduleOverrides=Object.assign({},Module),arguments_=[],thisProgram="basis_transcoder",quit_=(status,toThrow)=>{throw toThrow};');
text=segment(text,'var dataURIPrefix=','function getWasmImports','');
text=text.replace('if(!wasmBinaryFile)wasmBinaryFile=findWasmBinary();instantiateAsync(wasmBinary,wasmBinaryFile,info,receiveInstantiationResult).catch(readyPromiseReject);',
 'if(!(wasmBinary instanceof Uint8Array))throw Error("Local WASM bytes required");WebAssembly.instantiate(wasmBinary,info).then(receiveInstantiationResult).catch(readyPromiseReject);');
// Replace the two generated Embind call adapters with normal closures so only WASM, not JS eval, is allowed.
text=segment(text,'function newFunc(','var __embind_register_class_constructor=',[
 'function craftInvokerFunction(humanName,types,classType,invoke,target){',
 ' if(types.length<2)throwBindingError("Invalid argument types");',
 ' const method=types[1]!==null&&classType!==null, arity=types.length-2, stack=usesDestructorStack(types);',
 ' return createNamedFunction(humanName,function(...args){',
 '  if(args.length!==arity)throwBindingError("Invalid number of arguments for "+humanName);',
 '  const destructors=stack?[]:null,wired=[],cleanup=[];',
 '  function bind(type,value){',
 '   const w=type.toWireType(destructors,value);',
 '   if(!stack&&type.destructorFunction)cleanup.push([type.destructorFunction,w]);',
 '   return w;',
 '  }',
 '  let value;',
 '  try{if(method)wired.push(bind(types[1],this));for(let i=0;i<arity;i++)wired.push(bind(types[i+2],args[i]));value=invoke(target,...wired);}',
 '  finally{if(stack)runDestructors(destructors);else for(const [del,w] of cleanup)del(w);}',
 '  if(types[0].name!=="void")return types[0].fromWireType(value);',
 ' });',
 '}'
].join('\n'));
text=segment(text,'var __emval_get_method_caller=','var __emval_get_module_property=',[
 'var __emval_get_method_caller=(argCount,argTypes,kind)=>{',
 ' const [ret,...params]=emval_lookupTypes(argCount,argTypes);',
 ' return emval_addMethodCaller((obj,func,destructorsRef,args)=>{',
 '  const values=[];let off=args;',
 '  for(const p of params){values.push(p.readValueFromPointer(off));off+=p.argPackAdvance;}',
 '  const rv=kind===1?Reflect.construct(func,values):Reflect.apply(func,obj,values);',
 '  if(!ret.isVoid)return emval_returnValue(ret,destructorsRef,rv);',
 ' });',
 '};'
].join('\n'));
text=segment(text,'var emval_get_global=','var __emval_get_global=','var emval_get_global=()=>globalThis;');
if(/\b(?:newFunc|eval|Function)\s*\(/.test(text))throw Error('Dynamic JS compilation remains in transcoder glue.');
if(/(?:fetch\s*\(|XMLHttpRequest|require\s*\(|wasmBinaryFile)/.test(text))throw Error('Non-local WASM load path remains.');
write(url('basis-module.mjs'),header+'// Modified for ESM; URL, filesystem and dynamic JS compilation paths removed. Requires in-memory WASM bytes.\n'+text+'export default BASIS;\n');
const data=wasm.toString('base64'),length=115200,imports=[],pieces=[];
for(let i=0,o=0;o<data.length;i++,o+=length){
 const name='basis-bytes-'+i+'.mjs';
 imports.push('import p'+i+' from "./'+name+'";');
 pieces.push('p'+i);
 write(url(name),header+'export default '+JSON.stringify(data.slice(o,o+length))+';\n');
}
write(url('basis-bytes.mjs'),header+'// Exact original WASM bytes, split for distributable static modules.\n'+imports.join('\n')+'\nexport default '+pieces.join('+')+';\n');
