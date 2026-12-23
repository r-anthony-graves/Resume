import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publish } from '../publish.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..', '..');
const REPO = join(ROOT, 'repo');
const PREVIEW_ROOT = join(ROOT, 'preview');
const STATE = join(PREVIEW_ROOT, 'state');
const LIVE = join(PREVIEW_ROOT, 'live');

function dirname(p) {
  return p.length === 2 ? p : p.slice(0, p.lastIndexOf('/'));
}

async function main() {
  console.log('preview: setting up local preview server');
  console.log('  REPO:', REPO);
  console.log('  STATE:', STATE);
  console.log('  LIVE:', LIVE);

  // Ensure directories exist
  mkdirSync(STATE, { recursive: true });

  // Check if repo exists
  if (!existsSync(REPO)) {
    console.error('preview: repo does not exist at', REPO);
    process.exit(1);
  }

  // Check if preview branch exists (remote-tracking or local)
  try {
    const { execSync } = await import('node:child_process');
    // Change to repo directory before running git
    const output = execSync(`cd ${REPO} && git branch -a`, { encoding: 'utf8' });
    console.log('preview: branch check output:', output);
    if (!output.includes('preview')) {
      console.error('preview: preview branch does not exist');
      process.exit(1);
    }
  } catch (e) {
    console.error('preview: cannot read preview branch:', e.message);
    process.exit(1);
  }

  // Publish to local preview
  const result = await publish({
    RESUME_REPO: REPO,
    RESUME_STATE: STATE,
    RESUME_LIVE: LIVE,
    RESUME_BRANCH: 'preview',
    KEEP: '3',
  });

  console.log('preview:', result);
  process.exit(result.result === 'failed' ? 1 : 0);
}

main().catch((e) => {
  console.error('preview:', e);
  process.exit(1);
});
