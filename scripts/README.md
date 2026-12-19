# scripts

Node helpers for the static resume site. Tests: `cd scripts && node --test tests/*.test.mjs`
(Node 24 does not accept a bare directory).

## publish.mjs: timed publish on the server

One run does this, then exits:

1. Takes a lock (a `lock` folder in the state folder). If another run holds it, prints `busy` and stops.
2. Fast-forwards the server's clone to `origin/<branch>` (`git fetch` + `git merge --ff-only`).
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
| `BUILD_CMD` | build command, run in `site/` | `npm run build` |
| `SKIP_INSTALL` | `1` skips `npm ci` | off |
| `KEEP` | builds to keep (whole number, 1 or more) | `3` |
| `BUILD_TIMEOUT_MS` | longest time for each of `npm ci` and the build; the process tree is killed and the run fails | 900000 (15 min) |
| `LOCK_MAX_MS` | age after which a lock is treated as left by a crashed run | 7200000 (120 min) |
| `PUPPETEER_EXECUTABLE_PATH` | Chrome/Chromium used by the build for `resume.pdf` | needed on the server |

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

## validate-content.mjs and the optional `landing` block

`validate-content.mjs` checks `site/src/content/resume.json` against `site/src/content/resume.schema.json`
(the build runs it first). Besides the required sections (`personal_info`, `education`, `work_experience`,
`skills`, `projects`, `achievements`, `certifications`, `code_samples`, `project_frameworks`, `project_demos`)
the file may hold an optional `landing` block with the home page copy. Every part is optional, and the page
shows only the parts that are present:

| Key | Type | Limits |
| --- | --- | --- |
| `lede` | text under the name | 1-400 characters |
| `highlights` | list of `{title, detail}` | at most 4 items; title 1-120, detail 1-160 |
| `journey_title` | heading above the cards | 1-120 characters |
| `journey` | list of `{title, body, tag}` | at most 8 items; title 1-120, body 1-800, tag 1-160 |

Text only (no HTML; it is escaped when the page is built). Unknown keys are refused. A `resume.json` with no
`landing` block still validates and builds; the home page then shows just the hero (name, headline, buttons,
contact line). `export_from_django.py` writes today's copy into `landing` once (`LANDING_FROM_DJANGO_TEMPLATE`).
