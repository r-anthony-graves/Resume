// Talks to scripts/admin.mjs when the admin pages are opened on the owner's PC. There is no
// sign-in there. Anywhere else /api/admin does not exist and findLocal() answers null.
export async function findLocal(fetchFn = fetch) {
  try {
    const res = await fetchFn('/api/admin');
    const info = res.ok ? await res.json() : null;
    return info?.local === true ? info : null;
  } catch { return null; }
}

async function post(path, body, fetchFn) {
  let res;
  try {
    res = await fetchFn(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('The admin program on this PC is not answering. Start it again and retry.'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.message || `The admin program answered ${res.status}.`);
  return out;
}

// Each resolves once the change is live, to { note }: '' or something the owner should know.
export const publishStyle = (style, fetchFn = fetch) => post('/api/admin/style', { style }, fetchFn);
export const publishContent = (edit, fetchFn = fetch) => post('/api/admin/content', edit, fetchFn);
