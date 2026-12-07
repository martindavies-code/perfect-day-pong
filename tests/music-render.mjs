// Offline render of the chiptune arrangement (2 loops) via OfflineAudioContext in headless Chromium.
// Usage: node tests/music-render.mjs OUT.pcm [query]   (writes interleaved s16le stereo 44.1 kHz + OUT.json)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { applySilence } from './test-silence.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
const out = process.argv[2] || path.join(os.tmpdir(), 'render.pcm');
const query = process.argv[3] || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const findChrome = () => [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p)) || '/usr/bin/google-chrome';
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdp-music-'));
const port = 9300 + Math.floor(Math.random() * 400);
const chrome = spawn(findChrome(), ['--headless=new', '--mute-audio', '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); wsUrl = l.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(150); }
  const sock = new WebSocket(wsUrl);
  await new Promise((r) => { sock.onopen = r; });
  let id = 1; const pend = new Map();
  sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = id++; pend.set(i, { res, rej }); sock.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  await applySilence(send);
  await send('Page.navigate', { url: `${base}/tests/music-render.html?${query}` });
  let text = '';
  for (let i = 0; i < 240; i++) {
    await sleep(500);
    const r = await send('Runtime.evaluate', { expression: 'document.title === "done" ? document.getElementById("out").textContent : ""', returnByValue: true });
    if (r.result.value) { text = r.result.value; break; }
  }
  if (!text) throw new Error('render did not finish');
  const j = JSON.parse(text);
  fs.writeFileSync(out, Buffer.from(j.b64, 'base64'));
  const { b64, ...meta } = j;
  fs.writeFileSync(out.replace(/\.pcm$/, '') + '.json', JSON.stringify(meta));
  console.log('rendered', meta.secs.toFixed(1), 's ->', out);
} finally { chrome.kill(); server.close(); }
