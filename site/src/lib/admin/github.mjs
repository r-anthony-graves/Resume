// The GitHub calls the admin page makes, straight from the browser with the owner's token.
// fetch is passed in so tests can replace it.
import { CONTENT_PATH, PUBLIC_PATH } from './config.mjs';

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

export function serializeContent(data) {
  return JSON.stringify(data, null, 2) + '\n';
}

export function branchName(now = new Date()) {
  return `admin/edit-${now.toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '').replace('T', '-')}`;
}

export function createClient({ token, owner, repo, fetch: fetchFn = globalThis.fetch }) {
  const base = `https://api.github.com/repos/${owner}/${repo}`;

  async function call(method, path, body, accept = 'application/vnd.github+json') {
    let res;
    try {
      res = await fetchFn(path.startsWith('https://') ? path : base + path, {
        method,
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError(0, `GitHub could not be reached: ${e.message}`);
    }
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).message || ''; } catch { /* no JSON body */ }
      const hint = res.status === 401 ? 'The token was refused. Check that it is correct and has not expired.'
        : res.status === 403 ? 'The token is not allowed to do this. It needs read and write access to Contents and Pull requests on this repository.'
        : res.status === 404 ? 'Not found. The token may not have access to this repository.'
        : `GitHub answered ${res.status}.`;
      throw new GitHubError(res.status, detail ? `${hint} (${detail})` : hint);
    }
    return res;
  }
  const json = async (method, path, body) => (await call(method, path, body)).json();

  return {
    // Confirms the token can see the repository and says whether it may push.
    async checkAccess() {
      const r = await json('GET', '');
      return { canPush: !r.permissions || r.permissions.push === true };
    },

    // The content on a branch, plus the commit it was read at.
    async loadContent(branch) {
      const ref = await json('GET', `/git/ref/heads/${encodePath(branch)}`);
      const sha = ref.object.sha;
      const res = await call('GET', `/contents/${encodePath(CONTENT_PATH)}?ref=${sha}`, null, 'application/vnd.github.raw+json');
      const text = await res.text();
      return { sha, text, data: JSON.parse(text) };
    },

    // File names in site/public/<folder> at a commit. A folder that does not exist yet is empty.
    async listFolder(folder, sha) {
      try {
        const items = await json('GET', `/contents/${encodePath(`${PUBLIC_PATH}/${folder}`)}?ref=${sha}`);
        return items.filter((i) => i.type === 'file').map((i) => i.name).sort();
      } catch (e) {
        if (e.status === 404) return [];
        throw e;
      }
    },

    async openAdminPulls() {
      const pulls = await json('GET', '/pulls?state=open&per_page=100');
      return pulls.filter((p) => p.head.ref.startsWith('admin/'))
        .map((p) => ({ number: p.number, title: p.title, url: p.html_url }));
    },

    // One commit on a new branch holding the content and any uploads, then a pull request for it.
    // uploads: [{ folder, name, base64 }]. Nothing on the base branch changes.
    async savePullRequest({ baseBranch, baseSha, content, uploads = [], title, body = '', branch = branchName() }) {
      const parent = await json('GET', `/git/commits/${baseSha}`);
      const tree = [];
      const contentBlob = await json('POST', '/git/blobs', { content, encoding: 'utf-8' });
      tree.push({ path: CONTENT_PATH, mode: '100644', type: 'blob', sha: contentBlob.sha });
      for (const u of uploads) {
        const blob = await json('POST', '/git/blobs', { content: u.base64, encoding: 'base64' });
        tree.push({ path: `${PUBLIC_PATH}/${u.folder}/${u.name}`, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const newTree = await json('POST', '/git/trees', { base_tree: parent.tree.sha, tree });
      const commit = await json('POST', '/git/commits', { message: title, tree: newTree.sha, parents: [baseSha] });
      await json('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
      let pull;
      try {
        pull = await json('POST', '/pulls', { title, body, head: branch, base: baseBranch });
      } catch (e) {
        // The branch exists but has no pull request. Take it away again so a retry starts clean.
        let left = '';
        try { await call('DELETE', `/git/refs/heads/${encodePath(branch)}`); }
        catch { left = ` The branch ${branch} was left on GitHub; delete it there.`; }
        throw new GitHubError(e.status, `The pull request could not be opened. ${e.message}${left}`);
      }
      return { number: pull.number, url: pull.html_url, branch };
    },
  };
}
