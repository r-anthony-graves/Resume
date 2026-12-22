// One command to publish the site from a computer, for a person or an assistant to run:
//
//   node scripts/deploy.mjs            update to the latest master, then build and upload to IONOS
//   node scripts/deploy.mjs --dry-run  the same, but upload nothing (shows what would change)
//   node scripts/deploy.mjs --no-pull  publish the files as they are here, without updating first
//
// It asks no questions. It gets the latest master, installs packages when they are missing or the
// lock file changed, finds Chrome or Edge for the PDF, then runs deploy-ionos.mjs. The last line is
// always "DEPLOY OK ..." or "DEPLOY FAILED: ...", and the exit code is 0 only when it worked.
// One-time setup (the IONOS login in ionos/.env) is described in ionos/README.md.
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BRANCH = 'master';

export function parseArgs(argv) {
  const known = ['--dry-run', '--no-pull'];
  const unknown = argv.filter((a) => !known.includes(a));
  return { dryRun: argv.includes('--dry-run'), pull: !argv.includes('--no-pull'), unknown };
}

// Where Chrome or Edge usually lives. PUPPETEER_EXECUTABLE_PATH wins when it is set.
export function browserCandidates(platform, env) {
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return roots.flatMap((r) => [
      `${r}\\Google\\Chrome\\Application\\chrome.exe`,
      `${r}\\Microsoft\\Edge\\Application\\msedge.exe`,
    ]);
  }
  if (platform === 'darwin') {
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
}

export function findBrowser(platform, env, exists = existsSync) {
  if (env.PUPPETEER_EXECUTABLE_PATH) return exists(env.PUPPETEER_EXECUTABLE_PATH) ? env.PUPPETEER_EXECUTABLE_PATH : null;
  return browserCandidates(platform, env).find((p) => exists(p)) ?? null;
}

// Packages need installing when node_modules is missing or older than the lock file.
// npm writes node_modules/.package-lock.json on every install, so its time is the install time.
export function needsInstall(dir, { exists = existsSync, mtime = (p) => statSync(p).mtimeMs } = {}) {
  const marker = join(dir, 'node_modules', '.package-lock.json');
  if (!exists(marker)) return true;
  return mtime(join(dir, 'package-lock.json')) > mtime(marker);
}

// What stops an update: not on master, or tracked files changed here. Untracked files are fine.
export function updateBlocker(branch, statusText) {
  if (branch !== BRANCH) return `this folder is on branch "${branch}", not ${BRANCH}`;
  const changed = statusText.split('\n').filter((l) => l.trim() && !l.startsWith('??'));
  if (changed.length) return `${changed.length} changed file${changed.length === 1 ? '' : 's'} here would be mixed into the deploy (commit or undo them, or use --no-pull)`;
  return '';
}

class Stop extends Error {}

function capture(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Stop(`${cmd} ${args.join(' ')} failed${r.stderr ? `: ${r.stderr.trim().split('\n').pop()}` : ''}`);
  return r.stdout.trim();
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.error) throw new Stop(`${cmd} could not be started: ${r.error.message}`);
  return r.status ?? 1;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.unknown.length) throw new Stop(`unknown option ${args.unknown.join(' ')}`);

  if (args.pull) {
    const blocker = updateBlocker(capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']), capture('git', ['status', '--porcelain']));
    if (blocker) throw new Stop(blocker);
    console.log(`Getting the latest ${BRANCH}...`);
    if (run('git', ['pull', '--ff-only', 'origin', BRANCH], { cwd: ROOT }) !== 0) throw new Stop('git pull failed');
  }
  const commit = capture('git', ['rev-parse', '--short', 'HEAD']);

  for (const name of ['scripts', 'site']) {
    const dir = join(ROOT, name);
    if (!needsInstall(dir)) continue;
    console.log(`Installing packages in ${name}/...`);
    // npm is npm.cmd on Windows, which only starts through the shell. The arguments are fixed text.
    const code = run('npm ci', [], { cwd: dir, shell: true, env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' } });
    if (code !== 0) throw new Stop(`npm ci failed in ${name}/`);
  }

  const browser = findBrowser(process.platform, process.env);
  if (!browser) {
    throw new Stop(process.env.PUPPETEER_EXECUTABLE_PATH
      ? 'PUPPETEER_EXECUTABLE_PATH points at a file that does not exist'
      : 'Chrome or Edge was not found (it makes resume.pdf); install one or set PUPPETEER_EXECUTABLE_PATH');
  }

  const deployArgs = [join(ROOT, 'scripts', 'deploy-ionos.mjs'), ...(args.dryRun ? ['--dry-run'] : [])];
  const code = run(process.execPath, deployArgs, { cwd: ROOT, env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: browser } });
  if (code !== 0) throw new Stop(`the build or upload stopped (exit code ${code}); see the lines above`);
  return `${args.dryRun ? 'dry run, nothing uploaded' : 'published'} commit ${commit}`;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    console.log(`DEPLOY OK: ${main(process.argv.slice(2))}`);
  } catch (e) {
    console.log(`DEPLOY FAILED: ${e instanceof Stop ? e.message : e.stack}`);
    process.exit(1);
  }
}
