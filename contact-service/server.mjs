import http from 'node:http';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContact } from './validate.mjs';
import { createLimiter } from './rate-limit.mjs';
import { createMailer } from './mailer.mjs';
import { loadEnvFile } from './env-file.mjs';

export const MAX_BODY = 10_000;
const HOST = '127.0.0.1';
const SAFE_CODE = /^[A-Z0-9_]{2,30}$/;

const json = (res, status, obj, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...extra });
  res.end(JSON.stringify(obj));
};

// Error text can carry server replies or settings, so only a short error code is ever logged.
const codeOf = (e) => (e && typeof e.code === 'string' && SAFE_CODE.test(e.code) ? e.code : 'UNKNOWN');

// Reads the whole request but keeps nothing once it is over the limit: the bytes are still
// taken off the connection (so the 413 reply can be delivered), just not stored.
export function readBody(req, max = MAX_BODY) {
  return new Promise((resolveBody, reject) => {
    let seen = 0;
    let chunks = [];
    req.on('data', (c) => {
      seen += c.length;
      if (seen <= max) chunks.push(c);
      else chunks = [];
    });
    req.on('end', () => (seen > max
      ? reject(Object.assign(new Error('too large'), { status: 413, seen, stored: chunks.length }))
      : resolveBody(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
    req.on('close', () => reject(Object.assign(new Error('closed'), { status: 400 })));
  });
}

export function listenLocal(server, port, cb) {
  return server.listen(port, HOST, cb);
}

// allowedOrigin: one origin, or several separated by commas (for example the site with and without www).
export function parseOrigins(allowedOrigin = '') {
  return String(allowedOrigin).split(',').map((o) => o.trim()).filter(Boolean);
}

export function createContactServer({ mailer, limiter, logFile, allowedOrigin = '', trustProxy = false }) {
  const origins = parseOrigins(allowedOrigin);
  const server = http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (e) {
      console.error('contact request failed:', codeOf(e));
      if (!res.headersSent) json(res, 500, { ok: false });
      else res.end();
    }
  });

  async function handle(req, res) {
    if (req.url !== '/api/contact') return json(res, 404, { ok: false });

    const origin = req.headers.origin;
    const originOk = !origins.length || origins.includes(origin);
    if (origins.length) res.setHeader('vary', 'origin');
    if (origins.length && originOk) res.setHeader('access-control-allow-origin', origin);

    if (req.method === 'OPTIONS') {
      if (!originOk) return json(res, 403, { ok: false });
      res.writeHead(204, { 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' });
      return res.end();
    }
    if (req.method !== 'POST') return json(res, 405, { ok: false }, { allow: 'POST, OPTIONS' });
    if (!originOk) return json(res, 403, { ok: false });

    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return json(res, 415, { ok: false });

    // Behind the web server's proxy the visitor's address is the LAST entry (the one the proxy
    // added itself); earlier entries are whatever the visitor sent and cannot be trusted.
    const fwd = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '';
    const ip = fwd || req.socket.remoteAddress || 'unknown';
    if (!limiter.allow(ip)) return json(res, 429, { ok: false, error: 'Too many messages. Please try again later.' });

    let raw;
    try { raw = await readBody(req); } catch (e) { return json(res, e.status || 400, { ok: false }); }
    let data;
    try { data = JSON.parse(raw); } catch { return json(res, 400, { ok: false }); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return json(res, 400, { ok: false });

    // Hidden spam field filled in: pretend it worked, send and keep nothing.
    if (String(data.website ?? '').trim() !== '') return json(res, 200, { ok: true });

    const v = validateContact(data);
    if (!v.ok) return json(res, 400, { ok: false, errors: v.errors });

    let mailed = true;
    try {
      await mailer.send(v.value);
    } catch (e) {
      mailed = false;
      console.error('contact mail failed:', codeOf(e));
    }
    // Every valid message is kept in the log, including ones the mail server refused.
    try {
      await appendFile(logFile, JSON.stringify({ at: new Date().toISOString(), mailed, ...v.value }) + '\n',
        { mode: 0o600 });
    } catch (e) { console.error('contact log failed:', codeOf(e)); }
    if (!mailed) return json(res, 502, { ok: false, error: 'Could not send the message. Please try again later.' });
    return json(res, 200, { ok: true });
  }

  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  return server;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  // Settings come from the real environment first, then from .env next to this file (not the cwd).
  const here = dirname(fileURLToPath(import.meta.url));
  const env = process.env;
  loadEnvFile(resolve(here, '.env'), env);
  const logFile = env.CONTACT_LOG || resolve(here, 'contacts.jsonl');
  await mkdir(dirname(resolve(logFile)), { recursive: true });
  const server = createContactServer({
    mailer: createMailer(env), limiter: createLimiter({ max: 5, windowMs: 3_600_000 }),
    logFile, allowedOrigin: env.ALLOWED_ORIGIN || '', trustProxy: env.TRUST_PROXY === '1',
  });
  listenLocal(server, Number(env.PORT || 8787), () => console.log('contact service listening'));
}
