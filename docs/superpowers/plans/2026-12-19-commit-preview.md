# Commit Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every local commit is pushed over SSH to the web server, built there, and shown at a LAN-only preview address, without touching the public site.

**Architecture:** A local `post-commit` hook force-pushes `HEAD` to a bare repository on the server. That repository's `post-receive` hook runs a wrapper that forces a preview clone to the pushed commit and runs production's unchanged `publish.mjs` with preview-only folders. nginx serves the result on port 8080 to `192.168.50.0/24`.

**Tech Stack:** POSIX sh / bash, git hooks, `flock`, nginx, Node's built-in test runner (`node --test`), existing `scripts/publish.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-19-commit-preview-design.md`

## Global Constraints

- Never write to `/srv/resume/live`, `/srv/resume/state`, `/srv/resume/repo`, `/etc/nginx/nginx.conf` or `/etc/nginx/conf.d/qaprof.conf`. `scripts/publish.mjs` is not modified.
- Everything on the server lives under `/srv/resume/preview/`, owned by `olokun`: `incoming.git`, `repo`, `state`, `live`, `status/index.txt`, `bin/`, `build.lock`.
- Preview branch name on the server: `preview`. Local git remote name: `preview`. Remote URL: `ssh://fedora-lan/srv/resume/preview/incoming.git`.
- Publisher that runs: `/srv/resume/repo/scripts/publish.mjs` (production's copy), with `RESUME_BRANCH=preview`, `KEEP=3`, `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome`.
- nginx: file `/etc/nginx/conf.d/resume-preview.conf`, `listen 8080`, `allow 192.168.50.0/24; allow 127.0.0.1; deny all;`. Run `sudo nginx -t` before every reload; if it fails, remove the new file and stop.
- The local hook must exit 0 and return immediately in every case.
- All files under `scripts/preview/` are LF-only (this PC checks out CRLF by default): enforce with `.gitattributes`.
- Work on branch `claude/commit-preview`. Do not stage `README.md` (it has an unrelated local change). End commit messages with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- No secrets in scripts, logs or the status file.

## Review Focus

1. Server off or unreachable when committing: the commit succeeds at once; `.git/preview.log` holds the SSH error. (Task 3 test)
2. A different `post-commit` hook already exists in the clone: `install-local.sh` refuses and leaves it untouched. (Task 3 test)
3. `post-receive` runs with `GIT_DIR` set, which silently redirects `git -C <other repo>`: the wrapper must unset `GIT_DIR`, `GIT_WORK_TREE`, `GIT_QUARANTINE_PATH`. (Task 1 tests push through the real hook)
4. A second commit arrives while the first is building: both pushes finish and the preview ends at the newest commit. (Task 1 test)
5. An amended commit (non-fast-forward) after a published one: it builds and replaces the preview. (Task 1 test)

---

## File Structure

| File | Responsibility |
| --- | --- |
| `.gitattributes` | `scripts/preview/* text eol=lf` |
| `scripts/preview/build-preview.sh` | Server: serialize, sync preview clone to pushed commit, run publisher, write status |
| `scripts/preview/post-receive` | Server: hook in `incoming.git`; calls the wrapper when `refs/heads/preview` changed |
| `scripts/preview/setup-server.sh` | Server: idempotent creation of folders, repositories, hook, nginx file |
| `scripts/preview/resume-preview.conf` | nginx server block |
| `scripts/preview/post-commit` | PC: background push, self-contained |
| `scripts/preview/push.sh` | PC: same push in the foreground |
| `scripts/preview/install-local.sh` | PC: add remote, install hook |
| `scripts/tests/preview-server.test.mjs` | Tests for wrapper + hook + setup (Linux only; skipped without `flock`) |
| `scripts/tests/preview-local.test.mjs` | Tests for local hook + installer (run on the PC) |
| `scripts/README.md` | New "Preview" section |

---

### Task 1: Server-side build pipeline

**Files:**
- Create: `.gitattributes`, `scripts/preview/build-preview.sh`, `scripts/preview/post-receive`, `scripts/preview/setup-server.sh`
- Test: `scripts/tests/preview-server.test.mjs`

**Interfaces:**
- Produces: `setup-server.sh` — env `PREVIEW_ROOT` (default `/srv/resume/preview`), `PREVIEW_SKIP_NGINX=1` skips all sudo/nginx steps. Creates `bin/build-preview.sh`, `incoming.git` (bare) with `hooks/post-receive`, `repo` (`git init -b preview`, remote `origin` = `$PREVIEW_ROOT/incoming.git`), `state/`, `status/index.txt` containing `result: no build yet` if absent. Safe to re-run; never deletes `state` or `live`.
- Produces: `build-preview.sh` — env `PREVIEW_ROOT`, `PUBLISH_SCRIPT` (default `/srv/resume/repo/scripts/publish.mjs`); passes `BUILD_CMD`, `SKIP_INSTALL`, `BUILD_TIMEOUT_MS` through. Exit code is the publisher's.
- Produces: `status/index.txt` format, one `key: value` per line: `commit: <40-hex>`, `result: <published|unchanged|skipped-failed|failed>`, `time: <UTC ISO 8601>`; when `failed`, a blank line then the last 20 lines of `state/build.log`.

- [ ] **Step 1: Create the branch and commit the docs**

```bash
git switch -c claude/commit-preview
git add docs/superpowers && git commit -m "docs: commit preview design and plan"
```

- [ ] **Step 2: Write the failing tests** in `scripts/tests/preview-server.test.mjs`

Skip the whole file when `flock` is not on `PATH`. Follow the fixture style of `scripts/tests/publish.test.mjs` (temporary folders, stub `BUILD_CMD`, `SKIP_INSTALL=1`). Each test: make a temp `PREVIEW_ROOT`, run `setup-server.sh` with `PREVIEW_SKIP_NGINX=1`, make a temp source repo whose `site/` build stub writes `dist/index.html` containing a marker from a committed file, and push with `git push --force <root>/incoming.git HEAD:refs/heads/preview` under env `PUBLISH_SCRIPT=<this repo>/scripts/publish.mjs`.

```js
test('new commit is built and shown', ...)        // live/index.html contains marker A; status has `commit: <sha>` and `result: published`
test('amended commit replaces the preview', ...)  // after --amend to marker B and push: live has B, status commit is the new sha
test('failed build keeps the old preview', ...)   // stub exits 1: live still has previous marker; status `result: failed` and contains the stub's stderr text
test('two pushes at once both finish', ...)       // commits C then D pushed concurrently: both pushes exit; live has D
test('setup is safe to run twice', ...)           // second run exits 0; live and status unchanged
```

- [ ] **Step 3: Run on the server to see them fail**

```bash
git archive HEAD scripts | ssh fedora-lan 'rm -rf ~/.cache/preview-test && mkdir -p ~/.cache/preview-test && tar -x -C ~/.cache/preview-test && cd ~/.cache/preview-test/scripts && node --test tests/preview-server.test.mjs'
```
(Commit the test first so `git archive` includes it, or archive the stash with `git archive $(git stash create)`.)
Expected: FAIL, `setup-server.sh` not found.

- [ ] **Step 4: Implement `.gitattributes`, `setup-server.sh` (non-nginx part), `post-receive`, `build-preview.sh`**

`post-receive`: read `old new ref` lines from stdin; if any ref is `refs/heads/preview`, run `"$(dirname "$GIT_DIR_ABS")/bin/build-preview.sh"` (resolve the root from the hook's own location), always exit 0.

`build-preview.sh`, in this order:
1. `set -u`; `unset GIT_DIR GIT_WORK_TREE GIT_QUARANTINE_PATH`.
2. `exec 9>"$PREVIEW_ROOT/build.lock"; flock -w 1800 9` (on timeout: print a line, exit 1).
3. `git -C repo fetch origin preview` then `git -C repo checkout -f -B preview FETCH_HEAD`.
4. Run `node "$PUBLISH_SCRIPT"` with `RESUME_REPO`, `RESUME_STATE`, `RESUME_LIVE` set to the preview folders, `RESUME_BRANCH=preview`, `KEEP=3`, `PUPPETEER_EXECUTABLE_PATH=${PUPPETEER_EXECUTABLE_PATH:-/usr/bin/google-chrome}`; keep its exit code.
5. Take the result word from the last line of `state/publish.log`; write `status/index.txt` to a temp file in the same folder and `mv` it into place.
6. Print `preview: <result> <short sha>` and exit with the publisher's code.

- [ ] **Step 5: Re-run the Step 3 command.** Expected: 5 passing, 0 failing.

- [ ] **Step 6: Commit**

```bash
git add .gitattributes scripts/preview scripts/tests/preview-server.test.mjs
git commit -m "feat(preview): server-side build of pushed commits"
```

---

### Task 2: nginx preview site and real server setup

**Files:**
- Create: `scripts/preview/resume-preview.conf`
- Modify: `scripts/preview/setup-server.sh` (nginx part), `scripts/README.md` (new "Preview" section: what it is, address, one-time setup command, status page, how to remove it)

**Interfaces:**
- Consumes: Task 1's `setup-server.sh` and folder layout.
- Produces: `http://192.168.50.167:8080/` (site), `/_preview` (status text), `/api/contact` (503).

- [ ] **Step 1: Write `resume-preview.conf`**

Exact requirements: `listen 8080; server_name _;` the three allow/deny lines; `root /srv/resume/preview/live;` `index index.html;` server-level `add_header X-Robots-Tag "noindex" always;` and `add_header Cache-Control "no-store" always;` `location / { try_files $uri $uri/ =404; }` `location = /_preview { alias /srv/resume/preview/status/index.txt; default_type text/plain; }` `location = /api/contact { default_type text/plain; return 503 'Contact form is disabled on the preview.'; }`. No `add_header` inside any location (it would drop the server-level headers).

- [ ] **Step 2: Add the nginx part to `setup-server.sh`** (skipped when `PREVIEW_SKIP_NGINX=1`)

Copy the conf with `sudo install -m 644`; run `sudo nginx -t`; on failure `sudo rm` the new file, print the error, exit 1; on success `sudo systemctl reload nginx`. Skip the copy and reload when the installed file is already identical.

- [ ] **Step 3: Record the public site's state, then run setup on the server**

```bash
ssh fedora-lan 'readlink /srv/resume/live; curl -s -o /dev/null -w "%{http_code}\n" -H "Host: qaprof" http://127.0.0.1/'
git archive HEAD scripts/preview | ssh fedora-lan 'rm -rf ~/.cache/preview-setup && mkdir -p ~/.cache/preview-setup && tar -x -C ~/.cache/preview-setup && bash ~/.cache/preview-setup/scripts/preview/setup-server.sh'
```
Expected: setup exits 0 and prints the nginx test result.

- [ ] **Step 4: Verify**

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://192.168.50.167:8080/            # 404 (no build yet) — not 403
curl -s http://192.168.50.167:8080/_preview                                      # result: no build yet
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://192.168.50.167:8080/api/contact   # 503
curl -sI http://192.168.50.167:8080/_preview | grep -i -E "x-robots-tag|cache-control"    # both present
ssh fedora-lan 'curl -s -o /dev/null -w "%{http_code}\n" --interface tailscale0 http://100.97.154.62:8080/'   # 403
ssh fedora-lan 'readlink /srv/resume/live; curl -s -o /dev/null -w "%{http_code}\n" -H "Host: qaprof" http://127.0.0.1/'  # same as Step 3
```
If `/_preview` returns 403 from the LAN, check `ls -Z /srv/resume/preview/status`; if the type is not `httpd_sys_content_t`, add to `setup-server.sh`: `sudo semanage fcontext -a -t httpd_sys_content_t "/srv/resume/preview(/.*)?"` (tolerate "already defined") and `sudo restorecon -R /srv/resume/preview`, then re-run.

- [ ] **Step 5: Commit**

```bash
git add scripts/preview scripts/README.md
git commit -m "feat(preview): LAN-only nginx site on port 8080"
```

---

### Task 3: Local hook, manual push, end-to-end

**Files:**
- Create: `scripts/preview/post-commit`, `scripts/preview/push.sh`, `scripts/preview/install-local.sh`
- Modify: `scripts/README.md` ("Preview" section: install command, log location, `push.sh`, how to uninstall)
- Test: `scripts/tests/preview-local.test.mjs`

**Interfaces:**
- Consumes: remote URL and branch from Global Constraints.
- Produces: `install-local.sh` — env `PREVIEW_URL` (default the Global Constraints URL). Adds or updates remote `preview`; copies `post-commit` to `$(git rev-parse --git-path hooks)/post-commit`, executable. If a hook exists there with different content: print a message, exit 1, change nothing. Identical content: exit 0.
- Produces: `post-commit` — self-contained (does not call files in the working tree, so it works on branches that lack `scripts/preview/`). Runs `git push --force preview HEAD:refs/heads/preview` in the background with `GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10'`, stdin from `/dev/null`, stdout and stderr overwriting `$(git rev-parse --git-dir)/preview.log` after a first line `push <sha> <UTC time>`. Exits 0 always; does nothing if remote `preview` is missing.
- Produces: `push.sh` — the same push in the foreground, output to the terminal, exit code of `git push`.

- [ ] **Step 1: Write the failing tests** in `scripts/tests/preview-local.test.mjs` (temp repo, temp bare repo as `PREVIEW_URL`; run scripts through `sh`)

```js
test('commit reaches the preview remote', ...)       // after install + commit: poll up to 10 s until bare refs/heads/preview === HEAD
test('amended commit reaches the preview remote', ...)// same after `git commit --amend`
test('commit succeeds when the remote is unreachable', ...) // PREVIEW_URL=<missing path>: `git commit` exits 0 in under 5 s; preview.log is non-empty
test('installer refuses to replace a different hook', ...)  // pre-existing hook file: exit 1, file content unchanged
test('installer is safe to run twice', ...)           // second run exits 0, one `preview` remote
```

- [ ] **Step 2: Run to see them fail**

Run: `cd scripts && node --test tests/preview-local.test.mjs`
Expected: FAIL, `install-local.sh` not found.

- [ ] **Step 3: Implement `post-commit`, `push.sh`, `install-local.sh`** per the Interfaces block.

- [ ] **Step 4: Run the tests.** Expected: 5 passing. Then run the whole scripts suite: `cd scripts && node --test tests/*.test.mjs` — no new failures.

- [ ] **Step 5: Commit, then install in this clone**

```bash
git add scripts/preview scripts/tests/preview-local.test.mjs scripts/README.md
git commit -m "feat(preview): push each commit to the server preview"
sh scripts/preview/install-local.sh
```

- [ ] **Step 6: End-to-end check**

```bash
git commit --allow-empty -m "chore: preview smoke test"     # returns at once
# wait for the build, then:
cat .git/preview.log                                          # ends with: preview: published <short sha>
curl -s http://192.168.50.167:8080/_preview                   # commit: <HEAD sha>, result: published
curl -s -o /dev/null -w "%{http_code}\n" http://192.168.50.167:8080/            # 200
curl -s -o /dev/null -w "%{http_code}\n" http://192.168.50.167:8080/resume.pdf  # 200
ssh fedora-lan 'readlink /srv/resume/live; tail -1 /srv/resume/state/publish.log'  # still production's commit, `unchanged`
git reset --hard HEAD~1 && sh scripts/preview/push.sh         # drop the smoke commit; preview follows
```
Expected: every line as commented. Report the real outputs.
