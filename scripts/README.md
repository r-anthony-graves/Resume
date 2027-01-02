# scripts

Node helpers for the résumé site, which is plain HTML and CSS. Tests: `cd scripts && node --test tests/*.test.mjs`
(Node 24 does not accept a bare directory).

## publish.mjs: timed publish on the server

One run does this, then exits:

1. Takes a lock (a `lock` folder in the state folder). If another run holds it, prints `busy` and stops.
2. Fast-forwards the server's clone to `<remote>/<branch>` (`git fetch` + `git merge --ff-only`).
   If the remote history was rewritten, this fails with a line saying so and the live site is not touched.
3. If that commit is already live, prints `unchanged`. If it already failed to build, prints `skipped-failed`.
4. Checks the commit out into a fresh folder, runs `npm ci` (in `scripts` and `site`) and the build, each with a timeout.
5. Only if the build exited 0 and `dist/index.html` exists, copies `dist` to `builds/<commit>` and
   points the live link at it. Otherwise the previous site stays live and the run prints `failed` (exit code 1).
6. Keeps the newest 3 builds and deletes older ones.

Results, printed and written one line per run to `publish.log`: `published`, `unchanged`, `skipped-failed`, `busy`, `failed`.
Exit code is 1 only for `failed`.

### Settings (environment variables)

| Variable | Meaning | Default |
| --- | --- | --- |
| `RESUME_REPO` | the server's git clone (on the branch below, with `origin` set) | required |
| `RESUME_STATE` | folder for builds, state files and `publish.log` (keep it outside the repo) | required |
| `RESUME_LIVE` | path the web server serves; becomes a link to the current build; must not be a real folder | required |
| `RESUME_BRANCH` | branch to publish | `master` |
| `RESUME_REMOTE` | git remote that has the branch (`preview` for the commit preview's branch) | the remote the clone's branch tracks, else `origin` |
| `BUILD_CMD` | build command, run in `site/` | `npm run build` |
| `SKIP_INSTALL` | `1` skips `npm ci` | off |
| `KEEP` | builds to keep (whole number, 1 or more) | `3` |
| `BUILD_TIMEOUT_MS` | longest time for each of `npm ci` and the build; the process tree is killed and the run fails | 900000 (15 min) |
| `LOCK_MAX_MS` | age after which a lock is treated as left by a crashed run | 7200000 (120 min) |
| `PUPPETEER_EXECUTABLE_PATH` | Chrome/Chromium used to make `resume.pdf` again; without it the committed PDF is used | optional |

On the server, install the script dependencies without Puppeteer's bundled browser download, and point
the build at the Chrome/Chromium you installed with the system package manager:

```
cd /srv/resume/repo/scripts && PUPPETEER_SKIP_DOWNLOAD=1 npm ci
export PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium   # path of your installed Chrome/Chromium
```

Never put passwords or keys in these settings or in the log; the script logs only short status lines and
the last few lines of a failed build's output (`RESUME_STATE/build.log` holds the whole output of the latest build).

### Every 5 minutes: Linux (cron)

```
*/5 * * * * RESUME_REPO=/srv/resume/repo RESUME_STATE=/srv/resume/state RESUME_LIVE=/srv/resume/live PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node /srv/resume/repo/scripts/publish.mjs >> /srv/resume/state/cron.log 2>&1
```

Or a systemd timer. `/etc/systemd/system/resume-publish.service`:

```
[Service]
Type=oneshot
User=<server user>
Environment=RESUME_REPO=/srv/resume/repo RESUME_STATE=/srv/resume/state RESUME_LIVE=/srv/resume/live
Environment=PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ExecStart=/usr/bin/node /srv/resume/repo/scripts/publish.mjs
```

`/etc/systemd/system/resume-publish.timer`, then `systemctl enable --now resume-publish.timer`:

```
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
```

### Every 5 minutes: Windows (Task Scheduler)

Set `RESUME_REPO`, `RESUME_STATE`, `RESUME_LIVE` and `PUPPETEER_EXECUTABLE_PATH` as environment
variables of the server user, then once in PowerShell as that user:

```powershell
schtasks /Create /SC MINUTE /MO 5 /TN "ResumePublish" /TR "node <path to repo>\scripts\publish.mjs"
```

### Notes

- The live link is a symlink on Linux and a directory junction on Windows (no admin rights needed).
  On Linux the swap is one atomic rename. Windows cannot rename over a junction, so there the old link is moved
  aside and the new one renamed into place (two quick steps; the old link is put back if the second fails).
- A commit that failed is recorded in `RESUME_STATE/last_failed` and not retried until a newer commit appears.
  To retry the same commit (for example after fixing the server, not the code), delete that file.
- If a run reports `cannot fast-forward`, the remote history was rewritten or the clone has local commits.
  Fix the clone by hand (for example `git fetch origin && git reset --hard origin/<branch>`); the live site stays up meanwhile.
- Roll back: point `RESUME_LIVE` at an older folder in `RESUME_STATE/builds/`, or revert the pull request.
  A manual rollback is overwritten by the next new commit.
- `publish.log` grows by one line per run; trim it now and then.

## staging.mjs: local staging server on your PC

Builds the site the same way the server does (`npm run build` in `site/`, see build-static.mjs below)
and serves the built `site/dist` on your own computer, so you can click through a version before it goes live. It
does not need the Fedora server and does not change the public site or the LAN preview.

Needs Node 20.12+. If Chrome or Edge is found (or `PUPPETEER_EXECUTABLE_PATH` is set), `resume.pdf` is
made again from `resume-print/`; otherwise the committed `site/resume.pdf` is served. From the
repository root:

```
node scripts/staging.mjs                  # fetch and build origin/master, serve it
node scripts/staging.mjs --ref my-branch  # a branch, tag or commit instead
node scripts/staging.mjs --here           # this folder as it is, uncommitted edits included
node scripts/staging.mjs --serve-only     # serve the last staging build again, no rebuild
```

Then open http://localhost:4400/ . Press Ctrl+C to stop. `--port <n>` picks another port, and
`--lan` lets phones and other computers on the home network open `http://<PC's IP>:4400/`
(Windows may ask once to allow Node through the firewall).

Without `--here`, the build happens in a separate git worktree at `.git/staging-worktree`, so your
working folder, current branch and uncommitted changes are never touched. `npm ci` runs only when a
`package-lock.json` changed. The contact form's `api/contact.php` is not run (no PHP here), so sending it fails here. To remove it: `git worktree remove --force .git/staging-worktree`.

## admin.mjs and apply-style.mjs: choose the résumé style

`node scripts/admin.mjs` (or `admin.cmd`) serves `site/` at `http://localhost:4500/` on this PC only
and opens `/admin/styles/`. **Apply theme** there calls `apply-style.mjs`, which turns
`site/styles/<style>/index.html` into `site/resume/index.html` (paths one folder up, no preview note,
visible to search engines) and moves the "Site style" label in `site/styles/index.html`. Nothing is
published or committed. `--no-open` does not open the browser; `--port <n>` picks another port.

Without the server: `node scripts/apply-style.mjs` prints the style in use, and
`node scripts/apply-style.mjs redline` applies one. `site/admin/` is left out of the published copy.

## build-static.mjs: the copy that gets published

The pages in `site/` are plain HTML and CSS and need no build. `npm run build` in `site/` runs
`build-static.mjs`, which copies them to `site/dist` (leaving out tests and package files) for
`publish.mjs` and `deploy-ionos.mjs` to pick up. Two things are applied to the copy only:

- `CONTACT_MAIL_TO`, `CONTACT_MAIL_FROM`: where the contact form's mail goes and the address it comes
  from. When either is set, `dist/api/contact-config.php` is written for `api/contact.php` to read
  (see `ionos/README.md`). The IONOS deploy passes them on from `ionos/.env`.
- `PUPPETEER_EXECUTABLE_PATH`: when set, `dist/resume.pdf` is made again from `resume-print/index.html`.
  Otherwise the committed `site/resume.pdf` is copied as it is. To refresh the committed PDF by hand:
  `cd site && npm run pdf`.

## preview/: see every commit on the server before it is merged

Each commit made on the development PC is sent straight to the web server over SSH, built there
with the same `publish.mjs` the public site uses, and shown at a separate address that only the
home network can reach. The public site (`/srv/resume/live`) is not involved and still changes
only when a pull request is merged.

| Address | Shows |
| --- | --- |
| `http://192.168.50.167:8080/` | the latest commit that built successfully |
| `http://192.168.50.167:8080/_preview` | which commit was last sent, the result (`published`, `unchanged`, `skipped-failed`, `failed`), the time, and the end of the build output after a failure |

There is one preview for all branches: the last commit sent wins. A commit that fails to build
leaves the previous preview in place. The contact form is switched off on the preview.

### How a commit gets there

1. `.git/hooks/post-commit` on the PC runs `git push --force preview HEAD:refs/heads/preview` in the
   background. The commit never waits for it and never fails because of it.
2. On the server, the `post-receive` hook of `/srv/resume/preview/incoming.git` runs
   `/srv/resume/preview/bin/build-preview.sh`: one build at a time, it moves the preview's clone to
   the pushed commit (amended and rebased commits are fine) and runs production's
   `/srv/resume/repo/scripts/publish.mjs` with the preview's own folders.
3. nginx (`/etc/nginx/conf.d/resume-preview.conf`) serves `/srv/resume/preview/live` on port 8080
   to `192.168.50.0/24` and the server itself; everyone else gets 403.

### One-time setup

On the PC, from the repository root (needs the `fedora-lan` SSH alias, and sudo on the server for the
nginx file). Safe to run again, for example after changing a file in `scripts/preview/`:

```
git archive HEAD scripts/preview | ssh fedora-lan 'mkdir -p ~/.cache/preview-setup && tar -x -C ~/.cache/preview-setup && bash ~/.cache/preview-setup/scripts/preview/setup-server.sh'
sh scripts/preview/install-local.sh
```

`install-local.sh` adds the git remote `preview` and the `post-commit` hook to this clone only. It
refuses to replace a different `post-commit` hook that is already there.

### Day to day

- After a commit, the result of the push and of the server build is in `.git/preview.log`
  (it holds the latest push only).
- Merges, rebases and branch switches do not send anything by themselves. Send the current commit by
  hand, and watch the build, with `sh scripts/preview/push.sh`.
- A commit that failed is not rebuilt if it is sent again unchanged. To retry it after fixing the
  server, delete the file `/srv/resume/preview/state/last_failed` and push again.

### Tests

`tests/preview-local.test.mjs` runs anywhere. `tests/preview-server.test.mjs` needs `flock`, so it is
skipped on Windows; run it on the server from a copy of `scripts/`.

### Removing it

- PC: remove the git remote `preview` and delete the file `.git/hooks/post-commit`.
- Server: delete `/etc/nginx/conf.d/resume-preview.conf`, run `sudo nginx -t`, reload nginx, then
  delete the folder `/srv/resume/preview`.
