# Commit preview on the web server: design

Date: 2026-12-19. Size: small change (short design).

## Intent

Ray wants to see each commit on the web server (192.168.50.167, `fedora-lan`) as soon as it is
made, before it is merged. Today the server only publishes `master` from GitHub, every 5 minutes.

## Goals

- Every commit made in the local clone, on any branch, is built on the server and shown at a
  preview address within about a build's time (a minute or two), with no manual step.
- The preview is built the same way as the public site (same publish script, same server, same Chrome).
- A commit that fails to build leaves the previous preview in place and says why.

## Non-goals

- Previewing uncommitted edits (use `npm run dev` locally for that).
- One preview per branch. There is one preview: the latest commit sent.
- Changing how the public site is published.

## Anti-goals

- Unmerged work must never appear on `olokunsite.duckdns.org` or change `/srv/resume/live`.
- A commit must never be slowed down or blocked by the preview (server off, build broken, no network).
- The preview's contact form must never send real mail.

## Constraints (found on the server)

- nginx serves `/srv/resume/live`; a systemd user timer runs `/srv/resume/repo/scripts/publish.mjs`.
- `publish.mjs` only fast-forwards its clone from `origin/<branch>`, so amended commits would stop it.
- SELinux is enforcing; `/srv/resume` is already labelled for nginx. Port 8080 is free, nginx may
  bind it, and the firewall already lets TCP 1025-65535 in, so nginx itself must restrict access.
- `olokun` has passwordless sudo; SSH from the PC works through the `fedora-lan` alias.

## Approaches

| | Summary | Trade-off |
| --- | --- | --- |
| **A. Commit pushes straight to the server (chosen)** | A local git hook sends the commit over SSH; the server builds it. | Preview equals the real server build; needs one-time server setup. |
| B. Build on the PC, copy the output | Hook builds locally and copies `dist`. | Full build on every commit locally, needs a local browser for the PDF, Windows build may differ. |
| C. Push branches to GitHub, timer builds them | Extend the timer to unmerged branches. | Needs a GitHub push per commit and waits up to 5 minutes. |

Ray picked A: fastest path from commit to preview, and the only one that tests the real server build.

## Design

```
PC: git commit
  -> .git/hooks/post-commit (background, never fails the commit)
  -> git push --force  ssh://fedora-lan/srv/resume/preview/incoming.git  HEAD:refs/heads/preview
Server: incoming.git/hooks/post-receive
  -> build-preview.sh (one at a time, via flock)
       resets /srv/resume/preview/repo to the pushed commit
       runs the production publish.mjs with the preview's own settings
  -> /srv/resume/preview/live -> state/builds/<commit>
nginx :8080 (192.168.50.0/24 and localhost only) serves /srv/resume/preview/live
```

Server layout, all under `/srv/resume/preview/`, owned by `olokun`:

- `incoming.git`: bare repository the PC pushes to. Only the `preview` branch is used.
- `repo`: clone of `incoming.git`, on branch `preview`. Before each build the wrapper forces it to
  the pushed commit (`fetch` + `checkout -B preview`), so amended and rebased commits work and
  `publish.mjs` needs no change.
- `state`, `live`: same meaning as production's, separate folders. `KEEP=3`.
- `status/index.txt`: commit, result, time and, on failure, the last lines of the build output.

The publisher that runs is production's copy (`/srv/resume/repo/scripts/publish.mjs`), with
`RESUME_REPO`, `RESUME_STATE`, `RESUME_LIVE` pointing at the preview folders and
`RESUME_BRANCH=preview`. A pushed commit therefore cannot change how publishing itself works.

Builds are serialized with `flock`. A push that arrives during a build waits, then builds the
newest pushed commit; commits already built report `unchanged`.

nginx: new file `/etc/nginx/conf.d/resume-preview.conf`, `listen 8080`, `allow 192.168.50.0/24`,
`allow 127.0.0.1`, `deny all`, root `/srv/resume/preview/live`. `/api/contact` returns 503 with a
short "disabled on preview" message. `/_preview` serves the status file. Responses carry
`X-Robots-Tag: noindex` and `Cache-Control: no-store` so a refresh always shows the new build.

PC side:

- git remote `preview` pointing at the bare repository.
- `post-commit` hook: starts the push in the background and returns at once; output (including the
  server's build result) goes to `.git/preview.log`. Any error is logged, never raised.
- `scripts/preview/push.sh`: the same push run by hand in the foreground, for a rebase, a branch
  switch, or a retry.

Files added to this repository, under `scripts/preview/`: `setup-server.sh` (idempotent; creates
the folders, repositories, hook, nginx file; runs `nginx -t` before reload), `build-preview.sh`,
`post-receive`, `resume-preview.conf`, `install-local.sh` (adds the remote and the hook),
`post-commit`, `push.sh`. A "Preview" section goes in `scripts/README.md`.

Preview address: `http://192.168.50.167:8080`; status at `http://192.168.50.167:8080/_preview`.

## Calls made by Claude (not decided by Ray)

- Preview is LAN-only on port 8080; not reachable over Tailscale or the internet.
- Contact form is disabled on the preview.
- One preview for all branches; the last commit sent wins.
- Hooks live in `.git/hooks` of this clone (installed by a script), not in a shared hooks path, so
  other clones (the server's, the assistant Seven's) are unaffected.
- Only `post-commit` triggers automatically; merges, rebases and checkouts use `push.sh`.

## Risks

- Anyone on the LAN can read unmerged content on port 8080. Accepted for a home network.
- A build runs code from the commit (npm scripts) as `olokun` on the server. Same trust as
  production, and only Ray's SSH key can push.
- If the router ever forwards port 8080, nginx's allow list still refuses outside addresses.

## Verification

- Shell tests for `build-preview.sh` against temporary repositories with a stub build: new commit
  builds, amended commit builds, failed build keeps the old preview, two pushes at once both finish.
- On the server: `nginx -t`; `curl` to :8080 from the LAN returns the new commit's page; a request
  to :8080 with a non-LAN source is refused; `/srv/resume/live` and its log are unchanged.
- End to end: make a commit on a scratch branch, confirm `/_preview` shows its hash.

## Left to the builder

Exact script wording, log format, and test harness layout.
