// The private admin page, on this computer only. No sign-in: the page is served to this PC alone
// and is never uploaded to raygraves.com.
//
//   node scripts/admin.mjs              open http://localhost:4500/admin/styles/
//   node scripts/admin.mjs --no-open    do not open the browser
//
// "Set as site style" (and "Save and publish" on /admin/) writes site/src/content/resume.json,
// runs deploy-ionos.mjs to build and upload the site, then commits the change to master.
// If the build or the upload fails, the files are put back as they were.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent } from './validate-content.mjs';
import { withStyle } from '../site/src/lib/set-style.mjs';
import { STYLES } from '../site/src/lib/settings.mjs';
import { CONTENT_PATH, PUBLIC_PATH, FILE_FOLDERS, FILE_NAME, MAX_UPLOAD_BYTES } from '../site/src/lib/admin/config.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BODY_BYTES = 100 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2', '.pdf': 'application/pdf',
};

export const version = (text) => createHash('sha256').update(text).digest('hex');

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Runs a command, showing its output here as it goes. Resolves to { ok, output, errors }.
function run(cmd, args, opts = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', errors = '';
    child.stdout.on('data', (c) => { output += c; process.stdout.write(c); });
    child.stderr.on('data', (c) => { errors += c; process.stderr.write(c); });
    child.on('error', (e) => done({ ok: false, output, errors: e.message }));
    child.on('close', (code) => done({ ok: code === 0, output, errors }));
  });
}

const lastLines = (text, n = 3) => text.trim().split(/\r?\n/).slice(-n).join(' ').slice(0, 400);

function git(root, ...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
}

// Commits just these files and pushes master, so GitHub matches the live site. Returns '' or a
// sentence saying what was not done; the site itself is already published by then.
export function saveToGit(root, paths, message) {
  const branch = git(root, 'rev-parse', '--abbrev-ref', 'HEAD').out;
  if (branch !== 'master') return `Not saved to GitHub: this copy is on the branch ${branch}, not master.`;
  // "Publish again" uploads the site without changing a file: there is nothing to record then.
  if (!git(root, 'status', '--porcelain', '--', ...paths).out) return '';
  const ahead = git(root, 'rev-list', '--count', 'origin/master..HEAD');
  git(root, 'add', '--', ...paths);
  const commit = git(root, 'commit', '-m', message, '--', ...paths);
  if (!commit.ok) return `Not saved to GitHub: ${lastLines(commit.err || commit.out)}`;
  if (ahead.out !== '0') return 'Committed on this PC but not pushed, because this copy has other commits GitHub does not have.';
  const push = git(root, 'push', 'origin', 'master');
  return push.ok ? '' : `Committed on this PC, but the push to GitHub failed: ${lastLines(push.err)}`;
}

function checkUploads(uploads) {
  if (!Array.isArray(uploads)) throw new Refused(400, 'The uploads are not a list.');
  return uploads.map((u) => {
    if (!Object.hasOwn(FILE_FOLDERS, u?.folder) || typeof u.name !== 'string' || !FILE_NAME.test(u.name) || /[\0:]/.test(u.name)) {
      throw new Refused(400, 'A file must be a PDF, PNG or JPEG in a known folder.');
    }
    const bytes = Buffer.from(String(u.base64), 'base64');
    if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) throw new Refused(400, `${u.name} is empty or too large.`);
    return { path: `${PUBLIC_PATH}/${u.folder}/${u.name}`, bytes };
  });
}

// deploy() uploads the site; save(paths, message) records it in git; rebuild() refreshes the pages
// shown here. siteDir() is the folder with those pages. All are passed in so tests can replace them.
export function createAdmin({ root = ROOT, siteDir, deploy, save, rebuild }) {
  const contentFile = join(root, CONTENT_PATH);
  let busy = false;

  async function publish(text, uploads, message) {
    if (busy) throw new Refused(409, 'Another change is still being published. Wait for it to finish.');
    busy = true;
    try {
      const files = [{ path: CONTENT_PATH, bytes: Buffer.from(text) }, ...uploads];
      const before = files.map((f) => (existsSync(join(root, f.path)) ? readFileSync(join(root, f.path)) : null));
      const putBack = () => files.forEach((f, i) => {
        if (before[i]) writeFileSync(join(root, f.path), before[i]); else rmSync(join(root, f.path), { force: true });
      });
      let problem = '';
      try {
        for (const f of files) {
          mkdirSync(dirname(join(root, f.path)), { recursive: true });
          writeFileSync(join(root, f.path), f.bytes);
        }
        const errors = validateContent({
          contentPath: contentFile, publicDir: join(root, PUBLIC_PATH),
          schemaPath: join(root, 'site/src/content/resume.schema.json'),
        });
        if (errors.length) throw new Refused(400, errors.join('; '));
        const r = await deploy();
        if (!r.ok) problem = lastLines(r.errors || r.output, 2) || 'the upload failed';
      } catch (e) { putBack(); throw e; }
      if (problem) { putBack(); throw new Refused(502, problem); }
      const note = save(files.map((f) => f.path), message);
      const shown = await rebuild();
      return { ok: true, note: [note, shown.ok ? '' : 'These pages could not be refreshed; restart the admin page.'].filter(Boolean).join(' ') };
    } finally { busy = false; }
  }

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY_BYTES) throw new Refused(413, 'Too much data in one save.');
      chunks.push(c);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* handled below */ }
    if (!body || typeof body !== 'object') throw new Refused(400, 'Not JSON.');
    return body;
  }

  async function api(req, path) {
    const text = readFileSync(contentFile, 'utf8');
    if (req.method === 'GET' && path === '/api/admin') {
      const folders = Object.fromEntries(Object.keys(FILE_FOLDERS).map((f) => {
        const dir = join(root, PUBLIC_PATH, f);
        return [f, existsSync(dir) ? readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile()).sort() : []];
      }));
      return { local: true, text, version: version(text), folders };
    }
    if (req.method !== 'POST') throw new Refused(404, 'Not found.');
    const body = await readJson(req);
    if (path === '/api/admin/style') {
      if (!STYLES.includes(body.style)) throw new Refused(400, 'Unknown style.');
      // Publishes even when the file already says this style: the live site may still be behind it.
      return publish(withStyle(text, body.style), [], `content: set the résumé style to ${body.style}`);
    }
    if (path === '/api/admin/content') {
      if (body.version !== version(text)) throw new Refused(409, 'The content changed on this PC since the page was opened. Reload the page and make the edit again.');
      if (typeof body.content !== 'string') throw new Refused(400, 'There is no content to save.');
      const title = String(body.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Admin: update content';
      return publish(body.content, checkUploads(body.uploads ?? []), title);
    }
    throw new Refused(404, 'Not found.');
  }

  // Only this PC can connect (see listen below). These checks also stop another website open in the
  // browser from calling the page: it cannot send this Host, this Origin and a JSON body together.
  function checkCaller(req) {
    const port = req.socket.localPort;
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    if (!hosts.includes(req.headers.host)) throw new Refused(403, 'Open this page at localhost.');
    if (req.method === 'POST' && (req.headers.origin !== `http://${req.headers.host}`
      || !/^application\/json\b/.test(req.headers['content-type'] || ''))) throw new Refused(403, 'Refused.');
  }

  function sendFile(res, path) {
    const base = resolve(siteDir());
    let file = resolve(base, `.${path}`);
    if (file !== base && !file.startsWith(base + sep)) throw new Refused(404, 'Not found.');
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!path.endsWith('/')) { res.writeHead(302, { Location: `${encodeURI(path).replace(/^\/+/, '/')}/` }); return res.end(); }
      file = join(file, 'index.html');
    }
    if (!existsSync(file)) throw new Refused(404, 'Not found.');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
    res.end(readFileSync(file));
  }

  return createServer(async (req, res) => {
    try {
      checkCaller(req);
      let path;
      try { path = decodeURIComponent(req.url.split('?')[0]); } catch { throw new Refused(400, 'Bad address.'); }
      if (path.includes('\0')) throw new Refused(400, 'Bad address.');
      if (path === '/') { res.writeHead(302, { Location: '/admin/styles/' }); return res.end(); }
      if (!path.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refused(405, 'Not allowed.');
        return sendFile(res, path);
      }
      const out = await api(req, path);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(out));
    } catch (e) {
      if (!e.status) console.error(e);
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: e.message }));
    }
  });
}

async function main(argv) {
  const port = Number(process.env.ADMIN_PORT || 4500);
  const url = `http://localhost:${port}/admin/styles/`;

  const branch = git(ROOT, 'rev-parse', '--abbrev-ref', 'HEAD').out;
  if (branch !== 'master') console.log(`Note: this copy is on the branch ${branch}. Publishing uploads this branch, and changes are not saved to GitHub.`);
  else {
    const pull = git(ROOT, 'pull', '--ff-only', 'origin', 'master');
    if (!pull.ok) console.log(`Note: could not get the latest version from GitHub: ${lastLines(pull.err)}`);
  }

  // The pages shown here go to a temp folder, so site/dist only ever holds full builds for upload.
  const pages = mkdtempSync(join(tmpdir(), 'resume-admin-'));
  process.on('exit', () => rmSync(pages, { recursive: true, force: true }));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
  const astro = join(ROOT, 'site', 'node_modules', 'astro', 'astro.js');
  const rebuild = () => run(process.execPath, [astro, 'build', '--outDir', pages], { cwd: join(ROOT, 'site') });
  console.log('Preparing the admin page...');
  if (!(await rebuild()).ok) {
    console.error('The site did not build. If packages are missing, run "npm ci" in site and in scripts.');
    return 1;
  }

  const server = createAdmin({
    siteDir: () => pages, rebuild,
    deploy: () => run(process.execPath, [join(ROOT, 'scripts', 'deploy-ionos.mjs')], { cwd: ROOT }),
    save: (paths, message) => saveToGit(ROOT, paths, message),
  });
  return new Promise((done) => {
    server.on('error', (e) => {
      console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. The admin page may already be open: ${url}` : e.message);
      done(1);
    });
    server.listen(port, '127.0.0.1', () => {
      console.log(`\nAdmin page: ${url}\nLeave this window open while you use it. Ctrl+C stops it.`);
      if (argv.includes('--no-open')) return;
      const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
      spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    });
  });
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(1); });
}
