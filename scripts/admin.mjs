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
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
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
    req.on('data', (c) => {
      text += c;
      if (text.length > limit) {
        const err = new Error('Request is too large.');
        err.status = 413;
        fail(err);
        req.destroy();
      }
    });
    req.on('end', () => done(text));
    req.on('error', fail);
  });
}

export const DEFAULT_PROFILE_PHOTO = 'images/BlackTurtleNeck.jpeg';
const DEFAULT_PHOTO_FILE = 'BlackTurtleNeck.jpeg';
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const SKIP_DIRS = new Set(['dist', 'node_modules', 'tests']);
// The profile photo as the home page names it. The home page is made from a style page, so any of its photos will do.
const HOME_PHOTO_RE = /images\/(?:BlackTurtleNeck\.jpeg|profile-photo\.(?:jpg|jpeg|png|webp))/;
const PROFILE_PHOTO_SRC_RE = /((?:\.\.\/)*images\/)(?:BlackTurtleNeck\.jpeg|profile-photo\.(?:jpg|jpeg|png|webp))/g;

const PHOTO_SIGNATURES = {
  'image/jpeg': { ext: 'jpg', match: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': {
    ext: 'png',
    match: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
      && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  'image/webp': {
    ext: 'webp',
    match: (b) => b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
};

function siteHtmlFiles(site, dir = site) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (dir === site && (SKIP_DIRS.has(name) || name.startsWith('.'))) return [];
    if (statSync(full).isDirectory()) return siteHtmlFiles(site, full);
    return name.endsWith('.html') ? [full] : [];
  });
}

// Replaces every BlackTurtleNeck.jpeg / profile-photo.<ext> reference across site/ HTML files.
export function replaceProfilePhotoRefs(filename, site = SITE) {
  const root = resolve(site);
  const updated = [];
  for (const file of siteHtmlFiles(root)) {
    const html = readFileSync(file, 'utf8');
    const next = html.replace(PROFILE_PHOTO_SRC_RE, `$1${filename}`);
    if (next !== html) {
      writeFileSync(file, next);
      updated.push(relative(root, file).split(sep).join('/'));
    }
  }
  return updated;
}

export function currentProfilePhoto(site = SITE) {
  const html = readFileSync(join(site, 'index.html'), 'utf8');
  const m = html.match(HOME_PHOTO_RE);
  return m ? m[0] : DEFAULT_PROFILE_PHOTO;
}

function removeCustomPhotos(imagesDir) {
  if (!existsSync(imagesDir)) return;
  for (const name of readdirSync(imagesDir)) {
    if (/^profile-photo\.(jpg|jpeg|png|webp)$/i.test(name)) unlinkSync(join(imagesDir, name));
  }
}

export function setProfilePhoto(dataUrl, site = SITE) {
  if (typeof dataUrl !== 'string') throw new Error('No image data was provided.');
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Only JPEG, PNG, and WebP images are supported.');
  const sig = PHOTO_SIGNATURES[m[1]];
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length === 0) throw new Error('The uploaded image file is empty.');
  if (bytes.length > MAX_PHOTO_BYTES) {
    const err = new Error('Photo must be 5 MB or smaller.');
    err.status = 413;
    throw err;
  }
  if (!sig.match(bytes)) throw new Error('The file contents do not match a valid ' + m[1] + ' image.');

  const indexPath = join(site, 'index.html');
  const html = readFileSync(indexPath, 'utf8');
  if (!HOME_PHOTO_RE.test(html)) throw new Error('Could not find the profile photo in index.html.');

  const imagesDir = join(site, 'images');
  const filename = `profile-photo.${sig.ext}`;
  const src = `images/${filename}`;
  removeCustomPhotos(imagesDir);
  writeFileSync(join(imagesDir, filename), bytes);
  const updated = replaceProfilePhotoRefs(filename, site);
  return { src, defaultSrc: DEFAULT_PROFILE_PHOTO, updated };
}

export function resetProfilePhoto(site = SITE) {
  const indexPath = join(site, 'index.html');
  const html = readFileSync(indexPath, 'utf8');
  if (!HOME_PHOTO_RE.test(html)) throw new Error('Could not find the profile photo in index.html.');
  removeCustomPhotos(join(site, 'images'));
  const updated = replaceProfilePhotoRefs(DEFAULT_PHOTO_FILE, site);
  return { src: DEFAULT_PROFILE_PHOTO, defaultSrc: DEFAULT_PROFILE_PHOTO, updated };
}

// A page on another website must not be able to change files here through the visitor's browser:
// the request has to be addressed to this PC by name, and carry a header a plain form cannot send.
export function fromThisPage(req) {
  const port = req.socket.localPort;
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  const origin = req.headers.origin;
  return hosts.includes(req.headers.host) && req.headers['x-admin'] === '1'
    && (!origin || hosts.some((h) => origin === `http://${h}`));
}

export async function handleStyleApi(req, res, { site = SITE, onApplied } = {}) {
  if (req.method === 'GET') return json(res, 200, { style: currentStyle(site), styles: STYLES });
  if (req.method !== 'POST') return json(res, 405, { error: 'Use GET or POST.' });
  if (!fromThisPage(req)) return json(res, 403, { error: 'Refused: the request did not come from this admin page.' });
  let style;
  try { style = JSON.parse(await readBody(req)).style; } catch { return json(res, 400, { error: 'The request was not valid.' }); }
  if (!STYLES.includes(style)) return json(res, 400, { error: `Unknown style: ${String(style).slice(0, 40)}` });
  const result = applyStyle(style, site);
  if (onApplied) onApplied(result);
  return json(res, 200, result);
}

export async function handlePhotoApi(req, res, { site = SITE, onApplied } = {}) {
  if (req.method === 'GET') return json(res, 200, { src: currentProfilePhoto(site), defaultSrc: DEFAULT_PROFILE_PHOTO });
  if (req.method !== 'POST' && req.method !== 'DELETE') return json(res, 405, { error: 'Use GET, POST, or DELETE.' });
  if (!fromThisPage(req)) return json(res, 403, { error: 'Refused: the request did not come from this page.' });
  try {
    if (req.method === 'DELETE') {
      const result = resetProfilePhoto(site);
      if (onApplied) onApplied(result);
      return json(res, 200, result);
    }
    let body;
    try { body = JSON.parse(await readBody(req, 7_500_000)); } catch (e) {
      return json(res, e.status || 400, { error: e.status === 413 ? e.message : 'The request was not valid.' });
    }
    const result = setProfilePhoto(body?.dataUrl, site);
    if (onApplied) onApplied(result);
    return json(res, 200, result);
  } catch (e) {
    return json(res, e.status || 400, { error: e.message });
  }
}

export function createAdmin({ site = SITE } = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/style') return await handleStyleApi(req, res, { site });
      if (url.pathname === '/api/photo') return await handlePhotoApi(req, res, { site });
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
