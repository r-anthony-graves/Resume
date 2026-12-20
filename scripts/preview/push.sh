#!/bin/sh
# Commit preview, PC side: send the current commit to the server preview in the foreground and
# show the server's build output. Use it to retry after a failed push or to watch a build.
# Exit code: that of `git push`.
set -u

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "push.sh: not inside a git repository" >&2
  exit 1
fi
if ! git remote get-url preview >/dev/null 2>&1; then
  echo "push.sh: no git remote named 'preview'; run scripts/preview/install-local.sh first" >&2
  exit 1
fi

# --force: one preview for all branches, so the commit is often not a fast-forward.
GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10' \
  exec git push --force preview HEAD:refs/heads/preview
