import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Copies settings from a .env file into `env`. A setting already present in `env` (the real
// environment) always wins. A missing file is fine. Returns the setting NAMES that were taken
// from the file; values are never returned or printed.
export function loadEnvFile(path, env = process.env) {
  if (!existsSync(path)) return [];
  const loaded = [];
  for (const [k, v] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
    if (env[k] === undefined) { env[k] = v; loaded.push(k); }
  }
  return loaded;
}
