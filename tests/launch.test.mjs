import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function launcherEnv() {
  const env = { ...process.env, FIBERBENCH_NO_OPEN:'1' };
  delete env.FIBERBENCH_PORT;
  // Windows may preserve the spelling "Path"; do not give a child two competing keys.
  const pathKey = Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = dirname(process.execPath) + delimiter + (env[pathKey] || '');
  return env;
}

function start(t, executable = process.execPath, args = ['server.mjs', '--open']) {
  const env = launcherEnv();
  const child = spawn(executable, args, { env, cwd: root, windowsHide: true });
  t.after(() => {
    if (child.exitCode === null && !child.killed) {
      child.stdin.end('\n');
      if (executable === process.execPath) child.kill();
    }
  });
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(Error('No local URL: ' + output)), 8000);
    const append = (buf) => {
      output += buf;
      const url = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (url) { clearTimeout(timeout); resolve({ url: url[0], child }); }
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', () => { clearTimeout(timeout); reject(Error(output)); });
  });
}

function status(url, options = {}) {
  return new Promise((resolve, reject) => {
    request(url, { timeout: 2500, ...options }, res => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject).on('timeout', function () { this.destroy(Error('Timeout')); }).end();
  });
}

test('launchers allocate distinct loopback ports and reject non-local Host, writes and private paths', async t => {
  const first = await start(t);
  const second = await start(t);
  assert.notEqual(first.url, second.url);
  for (const {url} of [first, second]) {
    assert.equal(await status(url), 200);
    assert.equal(await status(url + 'diagnostics.html', {method:'HEAD'}), 200);
    assert.equal(await status(url, {headers:{ Host:'example.invalid' }}), 421);
    assert.equal(await status(url, {method:'POST'}), 405);
    assert.equal(await status(url + 'sample.glb'), 404);
    assert.equal(await status(url + 'server.mjs'), 404);
    assert.equal(await status(url + 'tools/'), 404);
    assert.equal(await status(url + 'tools/fiberbench_hair_uv_bridge/hair_uv_bridge.py'), 404);
  }
});

test('double-click launchers use their own folder, include Node guidance and leave macOS with LF', () => {
  const cmd = readFileSync(new URL('../Start-Fiberbench.cmd', import.meta.url),'utf8');
  const mac = readFileSync(new URL('../Start-Fiberbench.command', import.meta.url),'utf8');
  assert.match(cmd, /%~dp0/);
  assert.doesNotMatch(cmd, /(^|[^\r])\n/);
  assert.match(mac, /dirname "\$0"/);
  assert.doesNotMatch(mac, /\r/);
  for (const text of [cmd,mac]) {
    assert.match(text, /Node\.js 22/);
    assert.match(text, /server\.mjs --open/);
    assert.doesNotMatch(text, /npm (install|ci)|https?:\/\/127\.0\.0\.1/);
  }
});

test('Windows launcher shows the prerequisite instead of silently failing without Node', {skip:process.platform!=='win32'}, () => {
  const env = launcherEnv();
  for (const k of Object.keys(env)) if (k.toUpperCase()==='PATH') env[k] = root;
  const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d','/c','Start-Fiberbench.cmd'], {
    env, cwd:root, windowsHide:true, timeout:4000, encoding:'utf8'
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /requires Node\.js 22/);
});

test('native launcher starts its own server and stops when Enter is pressed', {timeout:15000}, async t => {
  const {url,child} = process.platform === 'win32'
    ? await start(t, process.env.ComSpec || 'cmd.exe', ['/d','/c','Start-Fiberbench.cmd'])
    : await start(t, '/bin/sh', ['./Start-Fiberbench.command']);
  assert.equal(await status(url), 200);
  const closed = once(child, 'close');
  child.stdin.end('\n');
  assert.deepEqual(await closed,[0,null]);
  await assert.rejects(status(url));
});

test('offline companion entry serves an exact ZIP attachment and never exposes its source directory', async t => {
  const {url}=await start(t);
  const home=await (await fetch(url)).text();
  const zipPath='downloads/strandlight-baker-0.1.0.zip';
  assert.ok(home.includes('href="/'+zipPath+'" download'));
  assert.match(home,/href="\/strandlight\.html"/);
  const res=await fetch(url+zipPath);
  assert.equal(res.status,200);assert.equal(res.headers.get('Content-Type'),'application/zip');
  assert.match(res.headers.get('Content-Disposition'),/^attachment;/);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),readFileSync(new URL('../'+zipPath,import.meta.url)));
  assert.equal(await status(url+'strandlight.html'),200);
  assert.equal(await status(url+zipPath,{method:'POST'}),405);
  assert.equal(await status(url+'blender/strandlight_baker/core.py'),404);
});
