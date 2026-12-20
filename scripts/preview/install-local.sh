#!/bin/sh
# Commit preview, PC side: one-time setup of this clone. Safe to run again.
#   - adds (or updates) the git remote `preview`
#   - installs scripts/preview/post-commit as the clone's post-commit hook
# An existing post-commit hook with different content is never replaced: the script stops with
# exit code 1 and changes nothing.
#
# Settings (environment): PREVIEW_URL, default ssh://fedora-lan/srv/resume/preview/incoming.git
set -eu

url=${PREVIEW_URL:-ssh://fedora-lan/srv/resume/preview/incoming.git}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
src="$here/post-commit"

fail() { echo "install-local: $*" >&2; exit 1; }

[ -f "$src" ] || fail "missing $src"
git rev-parse --git-dir >/dev/null 2>&1 || fail "not inside a git repository"

hooks=$(git rev-parse --git-path hooks)
dest="$hooks/post-commit"

# Check the hook before touching anything, so a refusal leaves the clone as it was.
if [ -e "$dest" ] && ! cmp -s "$src" "$dest"; then
  fail "a different post-commit hook already exists at $dest; it was left untouched. Merge it with $src by hand, or remove it and run this again."
fi

if git remote get-url preview >/dev/null 2>&1; then
  git remote set-url preview "$url"
else
  git remote add preview "$url"
fi

if [ ! -e "$dest" ]; then
  mkdir -p "$hooks"
  cp "$src" "$dest"
fi
chmod +x "$dest"

echo "install-local: remote 'preview' -> $url"
echo "install-local: hook installed at $dest"
