// Local staging server: builds the site exactly as the server does (content check, Astro build,
// resume.pdf) and serves the built files on this computer, so a version can be checked before it
// goes live. Your own working folder is never touched unless you pass --here.
//
//   node scripts/staging.mjs                 build origin/master (fetched first) and serve it
//   node scripts/staging.mjs --ref my-branch build a branch, tag or commit instead
//   node scripts/staging.mjs --here          build this folder as it is, uncommitted changes included
//   node scripts/staging.mjs --serve-only    serve the last staging build again without rebuilding
//   --port 4400 (default)   --lan  also answer other devices on the home network
//
// Run it from inside the repository. See scripts/README.md, "staging.mjs".
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WIN = process.platform === 'win32';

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
    } else if (a === '--help' || a === '-h') opts.help = true;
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
    const browser = findBrowser();
    if (!browser) {
      throw new Error('no Chrome or Edge found for resume.pdf; set PUPPETEER_EXECUTABLE_PATH to one');
    }
    const env = { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1', PUPPETEER_EXECUTABLE_PATH: browser };
    install(join(src, 'scripts'), env);
    install(site, env);
    run('npm run build', site, env);
  }

  const host = opts.lan ? '0.0.0.0' : '127.0.0.1';
  console.log(`\nstaging: serving ${join(site, 'dist')}`);
  console.log(`staging: open http://localhost:${opts.port}/${opts.lan ? '  (other devices: http://<this PC\'s IP>:' + opts.port + '/)' : ''}`);
  console.log('staging: press Ctrl+C to stop\n');
  const astro = join(site, 'node_modules', '.bin', IS_WIN ? 'astro.cmd' : 'astro');
  const child = spawn(`"${astro}" preview --port ${opts.port} --host ${host}`, {
    cwd: site, stdio: 'inherit', shell: true,
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`staging: ${e.message}`);
    process.exit(1);
  }
}
