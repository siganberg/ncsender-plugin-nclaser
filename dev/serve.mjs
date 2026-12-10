// Dev harness: serves the plugin the way ncSender's dialog does, with a fake
// API (laser mode on, 400 x 300 mm bed). node dev/serve.mjs [port]
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';

const port = +(process.argv[2] || 8778);
const json = (res, v) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
const saved = new Map();
const sent = [];
let mpos = [-260, -180], wco = [-380, -290];
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(readFileSync('dev/harness.html')); }
  if (p.startsWith('/fixtures/')) { res.writeHead(200); return res.end(readFileSync('tests' + p)); }
  if (p === '/api/plugins/com.ncsender.nclaser/config-ui') return json(res, { configUI: readFileSync('config.html', 'utf8').replace('__SERVER_PORT__', String(port)) });
  if (p === '/api/plugins/com.ncsender.nclaser/icon') {
    const f = url.searchParams.get('file');
    if (!f || f.includes('..') || !existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('js') ? 'text/javascript' : 'application/octet-stream' }); return res.end(readFileSync(f));
  }
  if (p === '/api/settings') return json(res, { unitsPreference: process.env.UNITS || 'metric' });
  if (p === '/api/firmware') return json(res, { settings: { 30: { value: process.env.S30 || '1000' }, 32: { value: process.env.LASER === '0' ? '0' : '1' }, 110: { value: '6000' }, 111: { value: '6000' }, 730: { value: process.env.PWM2 || '' }, 130: { value: '400' }, 131: { value: '300' } } });
  if (p === '/api/server-state') {
    const w = [mpos[0] - wco[0], mpos[1] - wco[1]];
    return json(res, { machineState: { connected: true, status: 'Idle', MPos: `${mpos[0]},${mpos[1]},0`, WPos: `${w[0]},${w[1]},0`, WCO: `${wco[0]},${wco[1]},0` } });
  }
  if (p === '/api/gcode-files') return json(res, { tree: [{ type: 'folder', path: 'ncLaser', children: [...saved.keys()].map((k) => ({ type: 'file', path: k })) }] });
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (p === '/api/send-command') {
      const b = JSON.parse(body);
      sent.push(b.command); console.log('send', b.command);
      const m = /G[01] X(-?[\d.]+) Y(-?[\d.]+)/.exec(b.command);
      if (m) mpos = [+m[1] + wco[0], +m[2] + wco[1]];
      return json(res, { success: true });
    }
    if (p === '/api/dev/sent') return json(res, sent);
    if (p === '/api/gcode-files/load-temp' || p === '/api/gcode-files/file/save') {
      const b = JSON.parse(body);
      mkdirSync('dist', { recursive: true });
      writeFileSync(`dist/${p.endsWith('save') ? 'saved' : 'loaded'}.nc`, b.content);
      if (b.path) saved.set(b.path, true);
      console.log(p, b.filename || b.path, b.content.length, 'bytes');
      return json(res, { success: true });
    }
    res.writeHead(404); res.end();
  });
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
