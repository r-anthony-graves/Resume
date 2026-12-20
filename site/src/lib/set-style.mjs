// Owner-only "Set as site style": commits settings.resume_style in resume.json straight to the
// published branch through the GitHub API. Only someone holding a token with write access to the
// repository (the owner) can do this; the token stays in that browser and goes only to api.github.com.
export const REPO = { owner: 'r-anthony-graves', repo: 'Resume', branch: 'master' };
export const CONTENT_PATH = 'site/src/content/resume.json';
const API = 'https://api.github.com';

// Base64 <-> UTF-8 text (resume.json has non-ASCII characters such as é).
export const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
export const toBase64 = (text) => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };

// Change only the resume_style value, keeping the rest of the file byte for byte.
export function withStyle(text, key) {
  const re = /("resume_style"\s*:\s*)"[^"]*"/;
  if (re.test(text)) return text.replace(re, `$1"${key}"`);
  const data = JSON.parse(text);
  data.settings = { ...(data.settings || {}), resume_style: key };
  return JSON.stringify(data, null, 2) + '\n';
}

export const currentStyle = (text) => JSON.parse(text).settings?.resume_style ?? 'classic';

function client(token, fetchImpl) {
  return async (path, init = {}) => {
    const res = await fetchImpl(`${API}${path}`, {
      ...init,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.message || `GitHub answered ${res.status}`); e.status = res.status; throw e; }
    return body;
  };
}

// Resolves when the token can write to the repository; otherwise throws with a reason to show.
export async function checkOwner(token, fetchImpl = fetch) {
  let repo;
  try { repo = await client(token, fetchImpl)(`/repos/${REPO.owner}/${REPO.repo}`); }
  catch (e) { throw new Error(e.status === 401 ? 'GitHub did not accept this token.' : e.status === 404 ? 'This token cannot see the résumé repository.' : e.message); }
  if (!repo.permissions?.push) throw new Error('This token cannot change the résumé repository.');
  return true;
}

// Commits the new style. Returns 'unchanged' or the new commit's sha.
export async function setSiteStyle(token, key, fetchImpl = fetch) {
  if (!/^[a-z-]+$/.test(key)) throw new Error('Unknown style.');
  const gh = client(token, fetchImpl);
  const path = `/repos/${REPO.owner}/${REPO.repo}/contents/${CONTENT_PATH}`;
  const file = await gh(`${path}?ref=${REPO.branch}`);
  const text = fromBase64(file.content);
  if (currentStyle(text) === key) return 'unchanged';
  const out = await gh(path, {
    method: 'PUT',
    body: JSON.stringify({ message: `content: set the résumé style to ${key}`, content: toBase64(withStyle(text, key)), sha: file.sha, branch: REPO.branch }),
  });
  return out.commit?.sha || 'saved';
}
