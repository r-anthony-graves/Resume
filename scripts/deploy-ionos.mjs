// Builds the site on this computer and uploads it to IONOS web hosting over SFTP.
//
//   node scripts/deploy-ionos.mjs              build, then upload
//   node scripts/deploy-ionos.mjs --skip-build upload the existing site/dist
//   node scripts/deploy-ionos.mjs --dry-run    show what would change, change nothing
//
// The login comes from ionos/.env (never committed; copy ionos/.env.example). Real environment
// variables win over the file. Values are never printed.
import { existsSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadEnvFile } from '../contact-service/env-file.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_ENDPOINT = 'https://olokunsite.duckdns.org/api/contact';

// OpenSSH-style fingerprint of a raw host key: "SHA256:" + base64 without padding.
export function fingerprint(rawKey) {
  return 'SHA256:' + createHash('sha256').update(rawKey).digest('base64').replace(/=+$/, '');
}

// Checks the settings; returns { ok, missing, settings }.
export function readSettings(env) {
  const missing = ['IONOS_SFTP_HOST', 'IONOS_SFTP_USER', 'IONOS_SFTP_PASSWORD'].filter((k) => !env[k]);
  const remoteDir = (env.IONOS_REMOTE_DIR || '/resume').replace(/\/+$/, '');
  return {
    ok: missing.length === 0,
    missing,
    settings: {
      host: env.IONOS_SFTP_HOST,
      port: Number(env.IONOS_SFTP_PORT || 22),
      username: env.IONOS_SFTP_USER,
      password: env.IONOS_SFTP_PASSWORD,
      fingerprint: (env.IONOS_SSH_FINGERPRINT || '').trim(),
      siteDir: `${remoteDir}/site`,
      endpoint: env.CONTACT_ENDPOINT || DEFAULT_ENDPOINT,
    },
  };
}

// Files under a local folder, as POSIX paths relative to it.
export function listLocal(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...listLocal(full, rel));
    else out.push(rel);
  }
  return out;
}

// The admin pages work only on the owner's PC (scripts/admin.mjs), so they never go to the public
// site. Copies uploaded earlier are removed, because the mirror deletes what is not in this list.
export const publicFiles = (files) => files.filter((f) => !f.startsWith('admin/'));

// What a mirror has to do: upload every local file, delete remote files the build no longer has,
// then remove folders left empty (deepest first). Paths are relative to the site folder.
export function planMirror(localFiles, remoteFiles, remoteDirs = []) {
  const local = new Set(localFiles);
  const localDirs = new Set();
  for (const f of localFiles) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) localDirs.add(parts.slice(0, i).join('/'));
  }
  return {
    upload: [...localFiles],
    deleteFiles: remoteFiles.filter((f) => !local.has(f)),
    deleteDirs: remoteDirs.filter((d) => !localDirs.has(d)).sort((a, b) => b.split('/').length - a.split('/').length),
  };
}

async function listRemote(sftp, base, prefix = '') {
  const files = [];
  const dirs = [];
  const here = prefix ? `${base}/${prefix}` : base;
  for (const entry of await sftp.list(here)) {
    if (entry.name === '.' || entry.name === '..') continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.type === 'd') {
      dirs.push(rel);
      const sub = await listRemote(sftp, base, rel);
      files.push(...sub.files);
      dirs.push(...sub.dirs);
    } else files.push(rel);
  }
  return { files, dirs };
}

// The Edge or Chrome already on a Windows PC, for the PDF step when PUPPETEER_EXECUTABLE_PATH is not set.
export function installedBrowser(env = process.env, exists = existsSync) {
  const places = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
  const names = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'];
  return names.flatMap((n) => places.map((p) => `${p}\\${n}`)).find((p) => exists(p));
}

function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

async function main(argv) {
  const skipBuild = argv.includes('--skip-build');
  const dryRun = argv.includes('--dry-run');
  loadEnvFile(join(ROOT, 'ionos', '.env'));
  const { ok, missing, settings: s } = readSettings(process.env);
  if (!ok) {
    console.error(`Missing in ionos/.env: ${missing.join(', ')} (see ionos/.env.example).`);
    return 2;
  }

  const dist = join(ROOT, 'site', 'dist');
  if (!skipBuild) {
    console.log('Building the site...');
    if (process.platform === 'win32' && !process.env.PUPPETEER_EXECUTABLE_PATH) {
      const browser = installedBrowser();
      if (browser) process.env.PUPPETEER_EXECUTABLE_PATH = browser;
    }
    run('npm', ['run', 'build'], { cwd: join(ROOT, 'site'), env: { ...process.env, PUBLIC_CONTACT_ENDPOINT: s.endpoint } });
  }
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('site/dist/index.html is missing: build first.');
    return 1;
  }
  copyFileSync(join(ROOT, 'ionos', 'htaccess'), join(dist, '.htaccess'));

  const { default: SftpClient } = await import('ssh2-sftp-client');
  // Quiet callbacks: the library's defaults print 'Global end listener' lines on every disconnect.
  const sftp = new SftpClient('ionos', { error: () => {}, end: () => {}, close: () => {} });
  let seen = '';
  try {
    await sftp.connect({
      host: s.host, port: s.port, username: s.username, password: s.password, readyTimeout: 20000,
      // Only ever talk to the server whose key is in ionos/.env.
      hostVerifier: (key) => { seen = fingerprint(key); return seen === s.fingerprint; },
    });
  } catch (e) {
    if (seen && seen !== s.fingerprint) {
      if (!s.fingerprint) {
        console.error(`First connection. The server's key fingerprint is:\n  ${seen}\n`
          + 'If that is right, add this line to ionos/.env and run again:\n'
          + `  IONOS_SSH_FINGERPRINT=${seen}`);
      } else {
        console.error(`The server's key changed (now ${seen}). Nothing was uploaded. Check with IONOS before updating ionos/.env.`);
      }
      return 1;
    }
    if (/authentication methods failed/i.test(String(e.message))) {
      console.error('IONOS refused the user name or password in ionos/.env.');
    } else {
      console.error(`Could not connect to ${s.host}: ${e.code || 'error'}`);
    }
    return 1;
  }

  try {
    if (!(await sftp.exists(s.siteDir))) {
      if (!dryRun) await sftp.mkdir(s.siteDir, true);
    }
    const remote = (await sftp.exists(s.siteDir)) ? await listRemote(sftp, s.siteDir) : { files: [], dirs: [] };
    const plan = planMirror(publicFiles(listLocal(dist)), remote.files, remote.dirs);
    console.log(`${plan.upload.length} files to upload, ${plan.deleteFiles.length} old files to remove.`);
    if (dryRun) {
      for (const f of plan.deleteFiles) console.log(`  would remove ${f}`);
      return 0;
    }
    const made = new Set();
    for (const f of plan.upload) {
      const dir = posix.dirname(f);
      if (dir !== '.' && !made.has(dir)) { await sftp.mkdir(`${s.siteDir}/${dir}`, true); made.add(dir); }
      await sftp.fastPut(join(dist, ...f.split('/')), `${s.siteDir}/${f}`);
    }
    for (const f of plan.deleteFiles) await sftp.delete(`${s.siteDir}/${f}`);
    for (const d of plan.deleteDirs) await sftp.rmdir(`${s.siteDir}/${d}`).catch(() => {});
    console.log('Uploaded. Open https://raygraves.com/ to check.');
    return 0;
  } finally {
    await sftp.end();
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(e.message);
    process.exit(1);
  });
}
