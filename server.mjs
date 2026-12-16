import http from 'node:http';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.dirname(fileURLToPath(import.meta.url)),host='127.0.0.1';
const p=Number(process.env.FIBERBENCH_PORT ?? process.argv[2] ?? 8765);
if(!Number.isInteger(p)||p<1024||p>65535)throw Error('端口须在 1024–65535 之间。');
const csp="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; connect-src 'none'; worker-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'; manifest-src 'none'";
const allowed=new Map([
 ['/index.html','text/html; charset=utf-8'],['/diagnostics.html','text/html; charset=utf-8'],['/styles.css','text/css; charset=utf-8'],
 ...['app','math','glb','demo','render','shaders','batches','import','foreign','parsers','ktx-info','ktx-decode','basis-module','basis-bytes',...Array.from({length:7},(_,i)=>'basis-bytes-'+i)].map(s=>['/src/'+s+'.mjs','text/javascript; charset=utf-8'])
]);
const diagnosticCsp=csp.replace("'wasm-unsafe-eval'","'sha256-Y+HfkHwa/lFPPgTMjaQ0sE3VxqnneEby103lUtfaDHQ='").replace("style-src 'self'","style-src 'unsafe-inline'");
const heads={'Content-Security-Policy':csp,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','Cache-Control':'no-store','X-Frame-Options':'DENY'};
http.createServer((req,res)=>{
 Object.entries(heads).forEach(([k,v])=>res.setHeader(k,v));
 if(req.headers.host!==host+':'+p){res.writeHead(421);res.end('Loopback origin only.');return;}
 if(req.method!=='GET'&&req.method!=='HEAD'){res.setHeader('Allow','GET, HEAD');res.writeHead(405);res.end('Read-only local preview.');return;}
 const u=req.url==='/'?'/index.html':req.url;
 if(u==='/diagnostics.html')res.setHeader('Content-Security-Policy',diagnosticCsp);
 const type=allowed.get(u);
 if(!type){res.writeHead(404);res.end('Not served.');return;}
 const full=path.join(root,u.slice(1));
 const b=fs.createReadStream(full);
 b.on('error',()=>{if(!res.headersSent)res.writeHead(404);res.end();});
 b.on('open',()=>{res.writeHead(200,{'Content-Type':type});if(req.method==='HEAD'){b.destroy();res.end();}else b.pipe(res);});
}).on('error',e=>{console.error('无法启动：',e.message);process.exitCode=1;}).listen(p,host,()=>console.log('Fiberbench is local: http://'+host+':'+p+'/'));

