// The admin page. On the owner's PC (scripts/admin.mjs) it opens without a sign-in and publishes
// to raygraves.com. On the home server's copy: sign in with a GitHub token, open a pull request.
import { ADMIN_REPO, FILE_FOLDERS, FILE_NAME, MAX_UPLOAD_BYTES } from './config.mjs';
import { createClient, serializeContent } from './github.mjs';
import { findLocal, publishContent } from './local.mjs';
import { contentErrors } from './schema-check.mjs';
import { changedKeys, fileUse } from './model.mjs';
import { h, renderObject, renderList } from './form.mjs';
import { siteSettings, STYLES, STYLE_INFO, SECTION_KEYS } from '../settings.mjs';

const TOKEN_KEY = 'resume-admin-token';

const SECTIONS = [
  { id: 'style', label: 'Style & pages', keys: ['settings'] },
  { id: 'personal_info', label: 'Personal info', keys: ['personal_info'] },
  { id: 'landing', label: 'Home page', keys: ['landing'] },
  { id: 'work_experience', label: 'Experience', keys: ['work_experience'] },
  { id: 'education', label: 'Education', keys: ['education'] },
  { id: 'skills', label: 'Skills', keys: ['skills'] },
  { id: 'projects', label: 'Projects', keys: ['projects'] },
  { id: 'achievements', label: 'Achievements', keys: ['achievements'] },
  { id: 'certifications', label: 'Certifications', keys: ['certifications'] },
  { id: 'showcase', label: 'Showcase data', keys: ['code_samples', 'project_frameworks', 'project_demos'] },
  { id: 'files', label: 'Files', keys: [] },
  { id: 'save', label: 'Review & save', keys: [] },
];

const SECTION_LABELS = { education: 'Education', experience: 'Experience', skills: 'Skills', achievements: 'Achievements', projects: 'Projects and showcase' };
const KEY_LABELS = Object.fromEntries(SECTIONS.flatMap((s) => s.keys.map((k) => [k, s.keys.length > 1 ? `${s.label} (${k.replace(/_/g, ' ')})` : s.label])));

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function start(root, schema, { fetch: fetchFn } = {}) {
  const state = { client: null, original: null, data: null, baseSha: '', files: {}, section: 'style', openPulls: [], saved: null, local: false };

  const dirtyKeys = () => changedKeys(state.original, state.data);
  const pendingCount = () => Object.values(state.files).reduce((n, f) => n + f.pending.size, 0);
  const isDirty = () => !state.saved && state.data && (dirtyKeys().length > 0 || pendingCount() > 0);
  window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

  // ---- sign in ----
  function showSignIn(message = '') {
    const input = h('input', { id: 'admin-token', type: 'password', autocomplete: 'off', required: true, spellcheck: 'false' });
    const remember = h('input', { type: 'checkbox' });
    const error = h('p', { class: 'field-error', role: 'alert' }, message);
    const button = h('button', { class: 'btn', type: 'submit' }, 'Connect');
    root.replaceChildren(h('form', { class: 'card admin-signin', onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true; error.textContent = '';
      await connect(input.value.trim(), remember.checked);
      button.disabled = false;
    } },
      h('h2', {}, 'Connect to GitHub'),
      h('p', {}, `This page edits the site by opening pull requests on ${ADMIN_REPO.owner}/${ADMIN_REPO.repo}. Nothing goes live until you merge one.`),
      h('p', {}, 'Paste a fine-grained personal access token limited to that repository, with read and write access to Contents and Pull requests. It is sent only to api.github.com and never leaves this browser otherwise.'),
      h('div', { class: 'field' }, h('label', { for: 'admin-token' }, 'GitHub token'), input),
      h('label', { class: 'admin-check' }, remember, ' Remember on this device (otherwise it is forgotten when the tab closes)'),
      error,
      h('div', { class: 'btn-row' }, button,
        h('a', { class: 'btn btn-outline', href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Create a token'))));
  }

  function forgetToken() {
    sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY);
  }

  async function connect(token, remember) {
    if (!token) return showSignIn();
    root.replaceChildren(h('p', { class: 'meta', role: 'status' }, 'Loading content from GitHub…'));
    try {
      const client = createClient({ token, ...ADMIN_REPO, fetch: fetchFn });
      const { canPush } = await client.checkAccess();
      if (!canPush) throw new Error('This token can read the repository but cannot write to it. It needs read and write access to Contents and Pull requests.');
      const loaded = await client.loadContent(ADMIN_REPO.branch);
      const folders = Object.keys(FILE_FOLDERS);
      const [lists, pulls] = await Promise.all([
        Promise.all(folders.map((f) => client.listFolder(f, loaded.sha))),
        client.openAdminPulls(),
      ]);
      state.client = client;
      state.original = JSON.parse(loaded.text);
      state.data = loaded.data;
      state.baseSha = loaded.sha;
      state.files = Object.fromEntries(folders.map((f, i) => [f, { existing: lists[i], pending: new Map() }]));
      state.openPulls = pulls;
      state.saved = null;
      sessionStorage.setItem(TOKEN_KEY, token);
      if (remember) localStorage.setItem(TOKEN_KEY, token);
      showEditor();
    } catch (e) {
      if (e.status === 401) forgetToken();
      showSignIn(e.message);
    }
  }

  // ---- on the owner's PC: no sign-in ----
  function openLocal(info) {
    state.local = true;
    state.original = JSON.parse(info.text);
    state.data = JSON.parse(info.text);
    state.baseSha = info.version;
    state.files = Object.fromEntries(Object.keys(FILE_FOLDERS).map((f) => [f, { existing: info.folders[f] || [], pending: new Map() }]));
    state.openPulls = [];
    state.saved = null;
    showEditor();
  }

  async function reload() {
    if (!state.local) return connect(sessionStorage.getItem(TOKEN_KEY), false);
    const info = await findLocal(fetchFn);
    if (info) openLocal(info); else panel.append(h('p', { class: 'field-error', role: 'alert' }, 'The admin program on this PC is not answering. Start it again.'));
  }

  // ---- editor ----
  let nav, panel, status;
  const ctx = () => ({ root: schema, data: state.data, files: state.files, touch: refreshStatus, upload: addUpload });

  function showEditor() {
    nav = h('nav', { class: 'admin-nav', 'aria-label': 'Admin sections' });
    panel = h('section', { class: 'card admin-panel' });
    status = h('p', { class: 'admin-status', role: 'status' });
    root.replaceChildren(
      h('div', { class: 'admin-bar' }, status,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-small', type: 'button', onclick: () => go('save') }, 'Review & save'),
          state.local ? null : h('button', { class: 'btn btn-outline btn-small', type: 'button', onclick: () => {
            if (isDirty() && !confirm('Sign out and lose the changes you have not saved?')) return;
            forgetToken(); state.data = null; showSignIn();
          } }, 'Sign out'))),
      ...(state.openPulls.length ? [h('div', { class: 'admin-note' },
        `${state.openPulls.length === 1 ? 'An earlier admin pull request is' : `${state.openPulls.length} earlier admin pull requests are`} still open. Editing starts from ${ADMIN_REPO.branch}, so those changes are not shown here until merged: `,
        state.openPulls.flatMap((p, i) => [i ? ', ' : '', h('a', { href: p.url, target: '_blank', rel: 'noopener' }, `#${p.number} ${p.title}`)]))] : []),
      h('div', { class: 'admin-layout' }, nav, panel));
    go(state.section);
  }

  function refreshStatus() {
    if (!nav) return;
    const dirty = new Set(dirtyKeys());
    const uploads = pendingCount();
    nav.replaceChildren(...SECTIONS.map((s) => {
      const changed = s.keys.some((k) => dirty.has(k)) || (s.id === 'files' && uploads > 0);
      return h('button', { type: 'button', class: `admin-nav-item${s.id === state.section ? ' active' : ''}`,
        'aria-current': s.id === state.section ? 'page' : null, disabled: !!state.saved && s.id !== 'save', onclick: () => go(s.id) },
        s.label, changed ? h('span', { class: 'admin-dot', title: 'Changed' }, ' •') : null);
    }));
    if (state.saved) { status.textContent = state.local ? 'Published. Choose Keep editing to make more changes.' : `Saved as pull request #${state.saved.number}. Reload to edit again.`; return; }
    const parts = [];
    if (dirty.size) parts.push(`${dirty.size} section${dirty.size === 1 ? '' : 's'} changed`);
    if (uploads) parts.push(`${uploads} file${uploads === 1 ? '' : 's'} to upload`);
    status.textContent = parts.length ? `Not saved yet: ${parts.join(', ')}.` : 'No changes yet.';
  }

  function go(id) {
    // Once a pull request is open, further edits could not be saved: only the result is shown
    // until the content is reloaded.
    if (state.saved) id = 'save';
    state.section = id;
    const s = SECTIONS.find((x) => x.id === id);
    panel.replaceChildren(h('h2', {}, s.label), ...[].concat(renderSection(id)).filter(Boolean));
    refreshStatus();
  }

  function renderSection(id) {
    const props = schema.properties;
    if (id === 'style') return renderStyle();
    if (id === 'files') return renderFiles();
    if (id === 'save') return renderSave();
    if (id === 'personal_info') return renderObject(props.personal_info, state.data.personal_info, ctx(), 'personal_info');
    if (id === 'landing') {
      const child = state.data.landing ?? {};
      const c = ctx();
      return [h('p', { class: 'meta' }, 'Text on the home page. Leave a part empty to use the built-in default.'),
        renderObject(props.landing, child, { ...c, touch: () => { state.data.landing = child; c.touch(); } }, 'landing')];
    }
    if (id === 'showcase') {
      return ['code_samples', 'project_frameworks', 'project_demos'].flatMap((k) => [
        h('h3', { class: 'admin-sub' }, cap(k.replace(/_/g, ' '))), renderList(props[k], state.data[k], ctx(), k)]);
    }
    return renderList(props[id], state.data[id], ctx(), id);
  }

  // ---- style & pages ----
  function renderStyle() {
    const current = siteSettings(state.data);
    const settings = () => (state.data.settings ??= {});
    const change = (fn) => { fn(); go('style'); };
    const check = (label, on, write) => h('label', { class: 'admin-check' },
      h('input', { type: 'checkbox', checked: on, onchange: (e) => change(() => write(e.target.checked)) }), ' ', label);
    return [
      h('h3', { class: 'admin-sub' }, 'Résumé page style'),
      h('p', { class: 'meta' }, 'How the Résumé page (/resume/) is laid out. The other pages keep the same look.'),
      h('div', { class: 'admin-styles', role: 'radiogroup', 'aria-label': 'Résumé page style' }, STYLES.map((name) =>
        h('div', { class: `admin-style${current.resumeStyle === name ? ' chosen' : ''}` },
          h('label', {},
            h('input', { type: 'radio', name: 'resume_style', value: name, checked: current.resumeStyle === name,
              onchange: () => change(() => { settings().resume_style = name; }) }),
            h('img', { src: `/images/styles/${name}.jpg`, alt: '', width: 640, height: 400, loading: 'lazy' }),
            h('strong', {}, STYLE_INFO[name].label), h('span', { class: 'meta' }, STYLE_INFO[name].summary)),
          h('a', { href: `/admin/styles/${name}/`, target: '_blank', rel: 'noopener', 'aria-label': `Preview the ${STYLE_INFO[name].label} style` }, 'Preview')))),
      h('h3', { class: 'admin-sub' }, 'Sections'),
      h('p', { class: 'meta' }, 'Switching a section off removes its pages and every link to them.'),
      h('div', { class: 'admin-checks' }, SECTION_KEYS.map((k) => check(SECTION_LABELS[k], current.sections[k],
        (on) => { (settings().sections ??= {})[k] = on; }))),
      h('h3', { class: 'admin-sub' }, 'Other switches'),
      h('div', { class: 'admin-checks' },
        check('Contact form on the Contact page', current.contactForm, (on) => { settings().contact_form = on; }),
        check('Download PDF links', current.showPdfLink, (on) => { settings().show_pdf_link = on; })),
    ];
  }

  // ---- files ----
  async function addUpload(folder, file) {
    const problem = !FILE_NAME.test(file.name) ? 'must be a PDF, PNG or JPEG with no slash in its name'
      : file.size > MAX_UPLOAD_BYTES ? `is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`
      : file.size === 0 ? 'is empty' : '';
    if (problem) { alert(`${file.name} ${problem}.`); return null; }
    const store = state.files[folder];
    if (store.existing.includes(file.name) && !confirm(`${file.name} is already in ${folder}. Replace it?`)) return null;
    store.pending.set(file.name, { base64: await readFileBase64(file), size: file.size });
    refreshStatus();
    return file.name;
  }

  function renderFiles() {
    const use = fileUse(state.data);
    const out = [h('p', { class: 'meta' }, 'Images and PDFs that content points to. Uploads are added when you save. To attach a file to an entry, pick it in that entry\'s file field.')];
    for (const folder of Object.keys(FILE_FOLDERS)) {
      const store = state.files[folder];
      const names = [...new Set([...store.existing, ...store.pending.keys()])].sort();
      out.push(h('h3', { class: 'admin-sub' }, `${cap(folder)} (site/public/${folder})`),
        names.length ? h('ul', { class: 'admin-files' }, names.map((n) => {
          const pending = store.pending.get(n);
          return h('li', {},
            pending ? h('span', {}, n) : h('a', { href: `/${folder}/${encodeURIComponent(n)}`, target: '_blank', rel: 'noopener' }, n),
            pending ? h('span', { class: 'admin-tag' }, store.existing.includes(n) ? 'replaces existing' : 'new upload') : null,
            !use[folder][n] ? h('span', { class: 'admin-tag admin-tag-muted' }, 'not used') : null,
            pending ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove upload ${n}`,
              onclick: () => { store.pending.delete(n); go('files'); } }, '✕') : null);
        })) : h('p', { class: 'meta' }, 'No files yet.'),
        h('label', { class: 'btn btn-outline btn-small admin-upload' }, 'Upload files',
          h('input', { type: 'file', multiple: true, accept: '.pdf,.png,.jpg,.jpeg', onchange: async (e) => {
            for (const f of e.target.files) await addUpload(folder, f);
            go('files');
          } })));
    }
    return out;
  }

  // ---- review & save ----
  function renderSave() {
    if (state.saved && state.local) {
      return [h('p', { class: 'admin-ok' }, 'Published. raygraves.com now shows these changes.'),
        state.saved.note ? h('p', {}, state.saved.note) : null,
        h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-outline', type: 'button', onclick: reload }, 'Keep editing'))];
    }
    if (state.saved) {
      return [h('p', { class: 'admin-ok' }, `Pull request #${state.saved.number} is open.`),
        h('p', {}, `Review and merge it on GitHub. The server publishes a merged change within about five minutes. Until it is merged, ${ADMIN_REPO.branch} does not have these changes, so reload after merging to edit again.`),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn', href: state.saved.url, target: '_blank', rel: 'noopener' }, 'Open the pull request'),
          h('button', { class: 'btn btn-outline', type: 'button', onclick: reload }, `Reload from ${ADMIN_REPO.branch}`))];
    }
    const keys = dirtyKeys();
    const uploads = Object.entries(state.files).flatMap(([folder, f]) => [...f.pending].map(([name, v]) => ({ folder, name, ...v })));
    const fileSets = Object.fromEntries(Object.entries(state.files).map(([f, s]) => [f, new Set([...s.existing, ...s.pending.keys()])]));
    const errors = contentErrors(schema, state.data, fileSets);
    const nothing = keys.length === 0 && uploads.length === 0;
    const saveLabel = state.local ? 'Save and publish' : 'Open pull request';
    const names = [...keys.map((k) => KEY_LABELS[k] || k), ...(uploads.length ? [`${uploads.length} file${uploads.length === 1 ? '' : 's'}`] : [])];
    const title = h('input', { id: 'admin-title', type: 'text', maxlength: 120, value: `Admin: update ${names.join(', ').toLowerCase()}`.slice(0, 120) });
    const notes = h('textarea', { id: 'admin-notes', rows: 3 });
    const error = h('p', { class: 'field-error', role: 'alert' });
    const button = h('button', { class: 'btn', type: 'button', disabled: nothing || errors.length > 0 }, saveLabel);
    button.addEventListener('click', async () => {
      button.disabled = true; button.textContent = state.local ? 'Publishing… (a minute or two)' : 'Saving…'; error.textContent = '';
      try {
        const summary = [...keys.map((k) => `- ${KEY_LABELS[k] || k}`), ...uploads.map((u) => `- File: site/public/${u.folder}/${u.name}`)].join('\n');
        if (state.local) {
          state.saved = await publishContent({ version: state.baseSha, content: serializeContent(state.data), title: title.value,
            uploads: uploads.map(({ folder, name, base64 }) => ({ folder, name, base64 })) }, fetchFn);
        } else state.saved = await state.client.savePullRequest({
          baseBranch: ADMIN_REPO.branch, baseSha: state.baseSha, content: serializeContent(state.data), uploads,
          title: title.value.trim() || 'Admin: update content',
          body: `${notes.value.trim() ? `${notes.value.trim()}\n\n` : ''}Changed from the admin page:\n\n${summary}\n`,
        });
        go('save');
      } catch (e) {
        error.textContent = `Not saved. ${e.message}`;
        button.disabled = false; button.textContent = saveLabel;
      }
    });
    return [
      nothing ? h('p', { class: 'meta' }, 'Nothing has changed yet.') : h('div', {},
        h('p', {}, state.local ? 'This will be published:' : 'This will be in the pull request:'),
        h('ul', {}, keys.map((k) => h('li', {}, KEY_LABELS[k] || k)), uploads.map((u) => h('li', {}, `File: ${u.folder}/${u.name} (${Math.max(1, Math.round(u.size / 1024))} KB)`)))),
      errors.length ? h('div', { class: 'admin-errors', role: 'alert' },
        h('strong', {}, `Fix ${errors.length === 1 ? 'this problem' : `these ${errors.length} problems`} before saving:`),
        h('ul', {}, errors.map((e) => h('li', {}, e)))) : (nothing ? null : h('p', { class: 'admin-ok' }, 'The content passes every check.')),
      h('div', { class: 'field' }, h('label', { for: 'admin-title' }, state.local ? 'Short description' : 'Pull request title'), title),
      state.local ? null : h('div', { class: 'field' }, h('label', { for: 'admin-notes' }, 'Notes ', h('span', { class: 'optional' }, '(optional)')), notes),
      error,
      h('div', { class: 'btn-row' }, button),
    ];
  }

  return findLocal(fetchFn).then((info) => {
    if (info) return openLocal(info);
    const stored = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    return stored ? connect(stored, false) : showSignIn();
  });
}
