// Local staging server: builds the site exactly as the server does (npm run build in site/, plus
// resume.pdf when a Chrome or Edge is found) and serves site/dist on this computer, so a version can be checked before it
// goes live. Your own working folder is never touched unless you pass --here.
//
//   node scripts/staging.mjs                 build origin/master (fetched first) and serve it
//   node scripts/staging.mjs --ref my-branch build a branch, tag or commit instead
//   node scripts/staging.mjs --here          build this folder as it is, uncommitted changes included
//   node scripts/staging.mjs --serve-only    serve the last staging build again without rebuilding
//   --port 4400 (default)   --lan  also answer other devices on the home network
//
// Run it from inside the repository. See scripts/README.md, "staging.mjs".
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlePhotoApi, handleStyleApi } from './admin.mjs';


export function parseArgs(argv) {
  const opts = { ref: 'origin/master', here: false, serveOnly: false, port: 4400, lan: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--ref') opts.ref = value();
    else if (a === '--here') opts.here = true;
    else if (a === '--serve-only') opts.serveOnly = true;
    else if (a === '--lan') opts.lan = true;
    else if (a === '--port') {
      const p = Number(value());
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('--port must be a number from 1 to 65535');
      opts.port = p;
    } else if (a === '--pdf') opts.pdf = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`unknown option ${a} (try --help)`);
  }
  if (opts.here && opts.serveOnly) throw new Error('--here and --serve-only cannot be used together');
  return opts;
}

// A Chrome or Edge for the resume.pdf step, unless PUPPETEER_EXECUTABLE_PATH already names one.
export function findBrowser(env = process.env, exists = existsSync, platform = process.platform) {
  if (env.PUPPETEER_EXECUTABLE_PATH) return env.PUPPETEER_EXECUTABLE_PATH;
  const candidates = platform === 'win32'
    ? [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean).flatMap((base) => [
        join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ])
    : platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
         '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return candidates.find((p) => exists(p)) || '';
}

const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim();

function run(cmd, cwd, env) {
  console.log(`staging: ${cmd}  (in ${cwd})`);
  const r = spawnSync(cmd, { cwd, env, stdio: 'inherit', shell: true });
  if (r.status !== 0) throw new Error(`"${cmd}" failed (exit code ${r.status ?? r.signal})`);
}

// npm ci only when package-lock.json changed since the last install in that folder.
function install(dir, env) {
  const lock = join(dir, 'package-lock.json');
  const stamp = join(dir, 'node_modules', '.staging-lock-hash');
  const hash = createHash('sha256').update(readFileSync(lock)).digest('hex');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash) return;
  run('npm ci', dir, env);
  writeFileSync(stamp, `${hash}\n`);
}

// The checkout that gets built: this folder (--here) or a separate git worktree kept inside .git.
function prepareSource(repo, opts) {
  if (opts.here) return repo;
  const tree = resolve(repo, git(repo, ['rev-parse', '--git-common-dir']), 'staging-worktree');
  if (opts.serveOnly) {
    if (!existsSync(join(tree, 'site', 'dist', 'index.html'))) {
      throw new Error('there is no staging build yet; run without --serve-only first');
    }
    return tree;
  }
  if (opts.ref.startsWith('origin/')) {
    console.log(`staging: fetching ${opts.ref}`);
    git(repo, ['fetch', '--quiet', 'origin', opts.ref.slice('origin/'.length)]);
  }
  const sha = git(repo, ['rev-parse', '--verify', `${opts.ref}^{commit}`]);
  if (existsSync(join(tree, '.git'))) git(tree, ['checkout', '--quiet', '--force', '--detach', sha]);
  else {
    git(repo, ['worktree', 'prune']);
    git(repo, ['worktree', 'add', '--quiet', '--force', '--detach', tree, sha]);
  }
  console.log(`staging: building ${opts.ref} at ${sha.slice(0, 8)}: ${git(tree, ['log', '-1', '--format=%s'])}`);
  return tree;
}

// True when resume.pdf is missing or older than resume-print/index.html (skips slow headless browser launch otherwise).
export function needsPdfRebuild(site, stat = (p) => { try { return statSync(p); } catch { return null; } }) {
  const pdf = stat(join(site, 'resume.pdf'));
  if (!pdf) return true;
  const print = stat(join(site, 'resume-print', 'index.html'));
  return Boolean(print && print.mtimeMs > pdf.mtimeMs);
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 11).join('\n'));
    return;
  }
  // The repository the command is run from (so a copy of this file kept elsewhere works too).
  const repo = git(process.cwd(), ['rev-parse', '--show-toplevel']);
  const src = prepareSource(repo, opts);
  const site = join(src, 'site');

  if (!opts.serveOnly) {
    const env = { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' };
    if (opts.pdf || needsPdfRebuild(site)) {
      const browser = findBrowser();
      if (browser) {
        env.PUPPETEER_EXECUTABLE_PATH = browser;
        install(join(src, 'scripts'), env);   // puppeteer, for resume.pdf
      } else {
        delete env.PUPPETEER_EXECUTABLE_PATH;
        console.log('staging: no Chrome or Edge found; serving the committed resume.pdf');
      }
    } else {
      delete env.PUPPETEER_EXECUTABLE_PATH;
      console.log('staging: resume.pdf is up to date; skipping PDF rebuild (pass --pdf to force)');
    }
    run('npm run build', site, env);
  }

  const host = opts.lan ? '0.0.0.0' : '::';
  const dist = join(site, 'dist');
  const styleSite = opts.here && !opts.lan ? site : null;
  serve(dist, opts.port, host, () => {
    console.log(`\nstaging: serving ${dist}`);
    console.log(`staging: open http://localhost:${opts.port}/${opts.lan ? `  (other devices: http://<this PC's IP>:${opts.port}/)` : ''}`);
    if (styleSite) console.log(`staging: theme switching enabled on http://localhost:${opts.port}/styles/`);
    console.log('staging: press Ctrl+C to stop\n');
  }, { styleSite });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

// Which file answers a URL path: { file } to send, { redirect } for a folder without its trailing
// slash (as nginx does), or {} for not found. Never a file outside root.
export function resolveRequest(dir, urlPath, stat = (p) => { try { return statSync(p); } catch { return null; } }) {
  const root = resolve(dir);
  let path;
  try { path = decodeURIComponent(urlPath.split('?')[0]); } catch { return {}; }
  if (path.includes('\0')) return {};
  const full = normalize(join(root, path));
  if (full !== root && !full.startsWith(root.endsWith(sep) ? root : root + sep)) return {};
  const st = stat(full);
  if (!st) return {};
  if (st.isDirectory()) {
    if (!path.endsWith('/')) return { redirect: `${path}/` };
    const index = join(full, 'index.html');
    return stat(index)?.isFile() ? { file: index } : {};
  }
  return st.isFile() ? { file: full } : {};
}

// Injected into other HTML pages on local preview only, so open tabs refresh when /styles/ changes theme or photo.
export const PREVIEW_RELOAD_SCRIPT = `<script>
if (typeof BroadcastChannel !== 'undefined') {
  new BroadcastChannel('resume-preview').addEventListener('message', (e) => {
    if (e.data === 'refresh') window.location.reload();
  });
}
</script>`;

// Injected into /styles/ on local preview only, so the published site/styles/index.html stays static.
export const PREVIEW_STYLES_SCRIPT = `<script type="module">
const grid = document.querySelector('.style-grid');
const cards = [...document.querySelectorAll('.style-card[data-style]')];
if (grid && cards.length) {
  function notifyAndReload() {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('resume-preview');
      ch.postMessage('refresh');
      ch.close();
    }
    window.location.reload();
  }

  const status = document.createElement('p');
  status.className = 'admin-status';
  status.id = 'styleStatus';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Checking which style is in use…';
  grid.before(status);

  const buttons = cards.map((card) => {
    const style = card.dataset.style;
    const h2 = card.querySelector('h2');
    const name = h2 ? h2.childNodes[0].textContent.trim() : style;
    let acts = card.querySelector('.acts');
    if (!acts) { acts = document.createElement('div'); acts.className = 'acts'; card.querySelector('.body')?.append(acts); }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'use';
    btn.dataset.apply = style;
    btn.dataset.name = name;
    btn.textContent = 'Apply theme';
    btn.disabled = true;
    acts.append(btn);
    return btn;
  });

  const nameOf = (style) => buttons.find((b) => b.dataset.apply === style)?.dataset.name ?? style;

  function show(style) {
    for (const b of buttons) {
      const on = b.dataset.apply === style;
      const card = b.closest('.style-card');
      card.classList.toggle('is-picked', on);
      b.disabled = on;
      b.textContent = on ? 'In use' : 'Apply theme';
    }
  }

  async function call(options) {
    const res = await fetch('/api/style', options);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The preview server answered ' + res.status + '.');
    return body;
  }

  for (const btn of buttons) {
    btn.addEventListener('click', async () => {
      const style = btn.dataset.apply;
      for (const b of buttons) b.disabled = true;
      status.textContent = 'Applying ' + nameOf(style) + '…';
      try {
        await call({
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-admin': '1' },
          body: JSON.stringify({ style }),
        });
        status.textContent = 'Applied ' + nameOf(style) + '. Refreshing…';
        notifyAndReload();
      } catch (e) {
        status.textContent = 'Not applied: ' + e.message;
        try { show((await call()).style); } catch { for (const b of buttons) b.disabled = false; }
      }
    });
  }

  try {
    const { style } = await call();
    show(style);
    status.textContent = style ? 'In use now: ' + nameOf(style) + '. Applying a style updates the local site and refreshes.' : 'The Résumé page uses a style this page does not know.';
  } catch (e) {
    status.textContent = 'Could not load current style: ' + e.message;
  }

  // Profile photo uploader (updates the photo across all pages, headers, and themes).
  const photoCard = document.createElement('section');
  photoCard.className = 'photo-panel';
  photoCard.setAttribute('aria-label', 'Profile photo');
  photoCard.innerHTML =
    '<img class="photo-thumb" id="photoThumb" alt="Current profile photo" width="72" height="72" />' +
    '<div class="photo-meta">' +
      '<h2>Profile photo</h2>' +
      '<p id="photoStatus" role="status" aria-live="polite">JPEG, PNG, or WebP, up to 5 MB. Updates the home page, résumé, header, and all themes.</p>' +
    '</div>' +
    '<div class="photo-acts">' +
      '<input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" hidden />' +
      '<button type="button" class="photo-btn" id="photoPick">Choose photo</button>' +
      '<button type="button" class="use" id="photoUpload" disabled>Upload &amp; replace</button>' +
      '<button type="button" class="photo-btn photo-reset" id="photoReset" hidden>Reset</button>' +
    '</div>';
  status.after(photoCard);

  const thumb = photoCard.querySelector('#photoThumb');
  const photoStatus = photoCard.querySelector('#photoStatus');
  const photoInput = photoCard.querySelector('#photoInput');
  const photoPick = photoCard.querySelector('#photoPick');
  const photoUpload = photoCard.querySelector('#photoUpload');
  const photoReset = photoCard.querySelector('#photoReset');
  let selectedDataUrl = null;
  let defaultPhotoSrc = 'images/BlackTurtleNeck.jpeg';

  function showPhoto(src, bust = false) {
    thumb.src = '../' + src + (bust ? '?v=' + Date.now() : '');
    photoReset.hidden = src === defaultPhotoSrc;
  }

  async function callPhoto(options) {
    const res = await fetch('/api/photo', options);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The preview server answered ' + res.status + '.');
    return body;
  }

  photoPick.addEventListener('click', () => photoInput.click());

  photoInput.addEventListener('change', () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      selectedDataUrl = null;
      photoUpload.disabled = true;
      photoStatus.textContent = 'Photo must be 5 MB or smaller.';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      selectedDataUrl = reader.result;
      thumb.src = selectedDataUrl;
      photoUpload.disabled = false;
      photoStatus.textContent = 'Ready to upload: ' + file.name;
    };
    reader.onerror = () => {
      selectedDataUrl = null;
      photoUpload.disabled = true;
      photoStatus.textContent = 'Could not read that file.';
    };
    reader.readAsDataURL(file);
  });

  photoUpload.addEventListener('click', async () => {
    if (!selectedDataUrl) return;
    photoPick.disabled = true;
    photoUpload.disabled = true;
    photoReset.disabled = true;
    photoStatus.textContent = 'Uploading photo…';
    try {
      const data = await callPhoto({
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-admin': '1' },
        body: JSON.stringify({ dataUrl: selectedDataUrl }),
      });
      defaultPhotoSrc = data.defaultSrc || defaultPhotoSrc;
      selectedDataUrl = null;
      photoInput.value = '';
      showPhoto(data.src, true);
      photoStatus.textContent = 'Updated profile photo across all pages and themes. Refreshing…';
      notifyAndReload();
    } catch (e) {
      photoStatus.textContent = 'Not updated: ' + e.message;
      photoUpload.disabled = !selectedDataUrl;
    } finally {
      photoPick.disabled = false;
      photoReset.disabled = false;
    }
  });

  photoReset.addEventListener('click', async () => {
    photoPick.disabled = true;
    photoUpload.disabled = true;
    photoReset.disabled = true;
    photoStatus.textContent = 'Restoring default photo…';
    try {
      const data = await callPhoto({ method: 'DELETE', headers: { 'x-admin': '1' } });
      selectedDataUrl = null;
      photoInput.value = '';
      showPhoto(data.src, true);
      photoStatus.textContent = 'Restored default photo across all pages and themes. Refreshing…';
      notifyAndReload();
    } catch (e) {
      photoStatus.textContent = 'Could not reset: ' + e.message;
    } finally {
      photoPick.disabled = false;
      photoReset.disabled = false;
    }
  });

  try {
    const info = await callPhoto();
    defaultPhotoSrc = info.defaultSrc || defaultPhotoSrc;
    showPhoto(info.src, true);
  } catch (e) {
    photoStatus.textContent = 'Could not load current photo: ' + e.message;
  }
}
</script>`;

function injectScript(html, script) {
  return html.includes('</body>') ? html.replace('</body>', `${script}\n</body>`) : `${html}\n${script}`;
}

export function serve(root, port, host, onReady, { styleSite = null } = {}) {
  const siteDir = styleSite ? resolve(styleSite) : null;
  const distDir = resolve(root);
  const stylesPage = resolve(root, 'styles', 'index.html');
  const syncDist = () => {
    if (!siteDir || siteDir === distDir) return;
    for (const rel of [['index.html'], ['resume', 'index.html'], ['styles', 'index.html'], ['css', 'theme.css']]) {
      const from = join(siteDir, ...rel);
      const to = join(distDir, ...rel);
      if (existsSync(from)) copyFileSync(from, to);
    }
  };

  const syncDistPhoto = (result) => {
    if (!siteDir || siteDir === distDir) return;
    for (const rel of result?.updated || ['index.html']) {
      const from = join(siteDir, rel);
      const to = join(distDir, rel);
      if (existsSync(from) && existsSync(to)) copyFileSync(from, to);
    }
    const distImages = join(distDir, 'images');
    if (existsSync(distImages)) {
      for (const name of readdirSync(distImages)) {
        if (/^profile-photo\.(jpg|jpeg|png|webp)$/i.test(name)) unlinkSync(join(distImages, name));
      }
    }
    if (result?.src && /^images\/profile-photo\.(jpg|jpeg|png|webp)$/i.test(result.src)) {
      const fromImg = join(siteDir, result.src);
      const toImg = join(distDir, result.src);
      if (existsSync(fromImg)) {
        mkdirSync(distImages, { recursive: true });
        copyFileSync(fromImg, toImg);
      }
    }
  };

  const server = createServer(async (req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (siteDir && pathname === '/api/style') {
      try {
        await handleStyleApi(req, res, { site: siteDir, onApplied: syncDist });
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: e.message }));
      }
      console.log(`${new Date().toLocaleTimeString()} ${req.method} ${req.url} ${res.statusCode}`);
      return;
    }
    if (siteDir && pathname === '/api/photo') {
      try {
        await handlePhotoApi(req, res, { site: siteDir, onApplied: syncDistPhoto });
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: e.message }));
      }
      console.log(`${new Date().toLocaleTimeString()} ${req.method} ${req.url} ${res.statusCode}`);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const found = resolveRequest(root, req.url || '/');
    if (found.redirect) {
      res.writeHead(301, { Location: encodeURI(found.redirect) }).end();
    } else if (found.file) {
      res.writeHead(200, {
        'Content-Type': TYPES[extname(found.file).toLowerCase()] || 'application/octet-stream',
        // Never cached: a browser that kept css/theme.css would show the old theme after "Apply theme".
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') res.end();
      else if (siteDir && found.file === stylesPage) res.end(injectScript(readFileSync(found.file, 'utf8'), PREVIEW_STYLES_SCRIPT));
      else if (siteDir && extname(found.file).toLowerCase() === '.html') res.end(injectScript(readFileSync(found.file, 'utf8'), PREVIEW_RELOAD_SCRIPT));
      else createReadStream(found.file).pipe(res);
    } else {
      const nf = join(root, '404.html');
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      if (existsSync(nf)) createReadStream(nf).pipe(res);
      else res.end('<h1>404</h1><p>Not on the staging build.</p>');
    }
    console.log(`${new Date().toLocaleTimeString()} ${req.method} ${req.url} ${res.statusCode}`);
  });
  server.on('error', (e) => {
    console.error(`staging: cannot serve on port ${port}: ${e.message}`);
    process.exit(1);
  });
  server.listen(port, host, onReady);
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`staging: ${e.message}`);
    process.exit(1);
  }
}
