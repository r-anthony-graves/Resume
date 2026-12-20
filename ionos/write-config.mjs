// Writes the contact endpoint's settings file (a PHP file that returns an array) for the IONOS deploy.
// Usage: node ionos/write-config.mjs <output path>
// Reads MAIL_TO, MAIL_FROM and ALLOWED_ORIGINS (comma-separated) from the environment.
// MAIL_TO and MAIL_FROM default to personal_info.email in site/src/content/resume.json;
// ALLOWED_ORIGINS defaults to https://raygraves.com and https://www.raygraves.com.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EMAIL = /^[^\s@<>()[\],;:"'\\]+@[^\s@<>()[\],;:"'\\]+\.[^\s@<>()[\],;:"'\\]{2,}$/;
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/;

export function buildConfig(env, fallbackEmail) {
  const mailTo = (env.MAIL_TO || fallbackEmail || '').trim();
  const mailFrom = (env.MAIL_FROM || mailTo).trim();
  const origins = (env.ALLOWED_ORIGINS || 'https://raygraves.com,https://www.raygraves.com')
    .split(',').map((o) => o.trim().toLowerCase()).filter(Boolean);
  if (!EMAIL.test(mailTo)) throw new Error('MAIL_TO is not a plain email address');
  if (!EMAIL.test(mailFrom)) throw new Error('MAIL_FROM is not a plain email address');
  for (const o of origins) if (!ORIGIN.test(o)) throw new Error(`not an origin: ${o}`);
  // Every value was checked above to hold no quote or backslash, so single quotes are safe.
  const q = (s) => `'${s}'`;
  return `<?php\n// Written by ionos/write-config.mjs during deploy. Do not edit on the server.\nreturn [\n`
    + `    'mail_to' => ${q(mailTo)},\n    'mail_from' => ${q(mailFrom)},\n`
    + `    'allowed_origins' => [${origins.map(q).join(', ')}],\n];\n`;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node ionos/write-config.mjs <output path>'); process.exit(2); }
  const here = dirname(fileURLToPath(import.meta.url));
  const resume = JSON.parse(readFileSync(resolve(here, '../site/src/content/resume.json'), 'utf8'));
  writeFileSync(out, buildConfig(process.env, resume.personal_info?.email), { mode: 0o600 });
  console.log('contact settings written');
}
