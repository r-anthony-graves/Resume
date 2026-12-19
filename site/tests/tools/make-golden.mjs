// One-time: records the normalized <body> of every page built from full.fixture.json with the
// CURRENT code. Run it before changing any page; settings.test.mjs compares against it.
import { writeFileSync } from 'node:fs';
import { buildSite, makePublicDir, allPages, readPage, normalizeBody, TINY_PDF } from '../helpers.mjs';

const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF, 'images/BlackTurtleNeck.jpeg': TINY_PDF });
const out = buildSite('tests/fixtures/full.fixture.json', pub);
const golden = {};
for (const p of allPages(out)) golden[p] = normalizeBody(readPage(out, p || '/'));
writeFileSync(new URL('../fixtures/golden-body.json', import.meta.url), JSON.stringify(golden, null, 1) + '\n');
console.log(`recorded ${Object.keys(golden).length} pages`);
