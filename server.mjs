import http from 'node:http';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root=path.dirname(fileURLToPath(import.meta.url)),host='127.0.0.1';
const launch = process.argv[2] === '--open';
const quiet = launch && process.argv[3] === '--quiet';
// Let the OS allocate an unused loopback port atomically in double-click mode.
const p=launch ? 0 : Number(process.env.FIBERBENCH_PORT ?? process.argv[2] ?? 8765);
if(!launch && (!Number.isInteger(p)||p<1024||p>65535)){
  console.error('指定端口须在 1024–65535 之间；也可运行 node server.mjs --open 自动选择。');
  process.exit(1);
}
const csp="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; connect-src 'none'; worker-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'; manifest-src 'none'";
const addonZip='/downloads/strandlight-baker-0.1.0.zip';
const allowed=new Map([
 [addonZip,'application/zip'],['/strandlight.html','text/html; charset=utf-8'],
 ['/index.html','text/html; charset=utf-8'],['/diagnostics.html','text/html; charset=utf-8'],['/styles.css','text/css; charset=utf-8'],
 ...['app','camera','camera-stage','view-controls','math','glb','demo','render','shaders','batches','import','foreign','parsers','ktx-info','ktx-decode','ktx1','block-decoder','block-astc','block-etc','block-bcn','ribbon-lines','basis-module','basis-bytes','strand-sim','line-texture',...Array.from({length:7},(_,i)=>'basis-bytes-'+i)].map(s=>['/src/'+s+'.mjs','text/javascript; charset=utf-8'])
]);
const diagnosticCsp=csp.replace("'wasm-unsafe-eval'","'sha256-1ey6fr2FmY/ArII53hIgnMvy6+XxVwWAJSZlR6oLLEg='").replace("style-src 'self'","style-src 'unsafe-inline'");
const heads={'Content-Security-Policy':csp,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','Cache-Control':'no-store','X-Frame-Options':'DENY'};
const server = http.createServer((req,res)=>{
 Object.entries(heads).forEach(([k,v])=>res.setHeader(k,v));
 if(req.headers.host!==host+':'+req.socket.localPort){res.writeHead(421);res.end('Loopback origin only.');return;}
 if(req.method!=='GET'&&req.method!=='HEAD'){res.setHeader('Allow','GET, HEAD');res.writeHead(405);res.end('Read-only local preview.');return;}
 const u=req.url==='/'?'/index.html':req.url;
 if(u==='/diagnostics.html')res.setHeader('Content-Security-Policy',diagnosticCsp);
 if(u===addonZip)res.setHeader('Content-Disposition','attachment; filename="strandlight-baker-0.1.0.zip"');
 const type=allowed.get(u);
 if(!type){res.writeHead(404);res.end('Not served.');return;}
 const full=path.join(root,u.slice(1));
 const b=fs.createReadStream(full);
 b.on('error',()=>{if(!res.headersSent)res.writeHead(404);res.end();});
 b.on('open',()=>{res.writeHead(200,{'Content-Type':type});if(req.method==='HEAD'){b.destroy();res.end();}else b.pipe(res);});
});
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE'
    ? '端口已被占用。运行 node server.mjs --open 可自动选择空闲端口。'
    : '本机服务无法启动：' + e.message);
  process.exitCode=1;
});
server.listen(p, host, () => {
  const url = 'http://' + host + ':' + server.address().port + '/';
  console.log('Fiberbench · 仅限本机打开 / Local preview: ' + url);
  if (!launch) return;
  console.log('若未自动打开，请把上面的网址复制到这台电脑的 Chrome 或 Edge。');
  console.log('请保留此窗口。按 Enter 停止本机服务。');
  // A file-browser launch has no terminal. Keep the static host bounded when
  // idle; the application holds its private model inside its browser tab only.
  if(quiet){
    const idle=setTimeout(()=>{server.close();server.closeAllConnections();},2*60*60*1000);
    idle.unref(); server.on('request',()=>idle.refresh());
  }else process.stdin.once('data', () => {
    process.stdin.pause();
    server.close();
    server.closeAllConnections();
  });
  if (process.env.FIBERBENCH_NO_OPEN === '1') return;
  // The browser only receives the numeric URL of the listening socket.
  // No shell, user-provided path or asset name is involved.
  const [program, ...args] = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), 'url.dll,FileProtocolHandler', url]
    : process.platform === 'darwin' ? ['/usr/bin/open', url] : ['xdg-open', url];
  const opener = spawn(program, args, {stdio:'ignore', windowsHide:true});
  const note = () => console.warn('未能打开默认浏览器，请手动复制本机网址。');
  opener.once('error', note);
  opener.once('exit', code => { if (code) note(); });
  opener.unref();
});

