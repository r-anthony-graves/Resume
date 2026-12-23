// The private admin page, on this computer only. No sign-in: it answers this PC alone and is
// never uploaded (the published copy leaves out site/admin/).
//
//   node scripts/admin.mjs              open http://localhost:4500/admin/styles/
//   node scripts/admin.mjs --no-open    do not open the browser
//   node scripts/admin.mjs --port 4600  another port
//
// "Apply theme" rewrites site/resume/index.html from the chosen page under site/styles/.
// Nothing is published or committed: look at the result, then run node scripts/deploy.mjs.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STYLES, applyStyle, currentStyle } from './apply-style.mjs';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.pdf': 'application/pdf',
};

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 10000) {
  return new Promise((done, fail) => {
    let text = '';
    req.on('data', (c) => { text += c; if (text.length > limit) { fail(new Error('request too large')); req.destroy(); } });
    req.on('end', () => done(text));
    req.on('error', fail);
  });
}

// A page on another website must not be able to change files here through the visitor's browser:
// the request has to be addressed to this PC by name, and carry a header a plain form cannot send.
function fromThisPage(req) {
  const port = req.socket.localPort;
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  const origin = req.headers.origin;
  return hosts.includes(req.headers.host) && req.headers['x-admin'] === '1'
    && (!origin || hosts.some((h) => origin === `http://${h}`));
}

export function createAdmin({ site = SITE } = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/style') {
        if (req.method === 'GET') return json(res, 200, { style: currentStyle(site), styles: STYLES });
        if (req.method !== 'POST') return json(res, 405, { error: 'Use GET or POST.' });
        if (!fromThisPage(req)) return json(res, 403, { error: 'Refused: the request did not come from this admin page.' });
        let style;
        try { style = JSON.parse(await readBody(req)).style; } catch { return json(res, 400, { error: 'The request was not valid.' }); }
        if (!STYLES.includes(style)) return json(res, 400, { error: `Unknown style: ${String(style).slice(0, 40)}` });
        return json(res, 200, applyStyle(style, site));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      let path = decodeURIComponent(url.pathname);
      if (path === '/admin' || path === '/admin/') { res.writeHead(302, { location: '/admin/styles/' }); return res.end(); }
      if (path.endsWith('/')) path += 'index.html';
      const file = resolve(site, '.' + path);
      const inside = file.startsWith(site + sep) && !path.split('/').some((p) => p.startsWith('.') || ['node_modules', 'tests', 'dist'].includes(p));
      if (inside && existsSync(file) && statSync(file).isDirectory()) { res.writeHead(302, { location: url.pathname + '/' }); return res.end(); }
      if (!inside || !existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
    } catch (e) {
      json(res, 500, { error: e.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--port');
  const port = at >= 0 ? Number(args[at + 1]) : 4500;
  if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error('admin: --port needs a number from 1 to 65535'); process.exit(1); }
  const address = `http://localhost:${port}/admin/styles/`;
  const server = createAdmin();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `admin: port ${port} is in use. Is the admin page already open? Try --port ${port + 1}` : `admin: ${e.message}`);
    process.exit(1);
  });
  // 127.0.0.1 only: other computers on the network cannot reach it.
  server.listen(port, '127.0.0.1', () => {
    console.log(`Admin page: ${address}\nPress Ctrl+C to stop.`);
    if (!args.includes('--no-open')) {
      const [cmd, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', address]]
        : process.platform === 'darwin' ? ['open', [address]] : ['xdg-open', [address]];
      spawn(cmd, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
  });
}
