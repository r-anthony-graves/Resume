#!/usr/bin/env bash
# One-time (and safe to repeat) setup of the commit preview on the web server.
# Run on the server, as the user that owns /srv/resume, from a folder holding this script's siblings.
#   PREVIEW_ROOT          where everything lives (default /srv/resume/preview)
#   PREVIEW_SKIP_NGINX=1  skip the nginx part (no sudo needed; used by the tests)
# Never touches the public site's folders, and never deletes the preview's state or live link.
set -euo pipefail

ROOT="${PREVIEW_ROOT:-/srv/resume/preview}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_CONF="/etc/nginx/conf.d/resume-preview.conf"

mkdir -p "$ROOT/bin" "$ROOT/state" "$ROOT/status"
install -m 755 "$HERE/build-preview.sh" "$ROOT/bin/build-preview.sh"

if [ ! -d "$ROOT/incoming.git" ]; then
  git init -q --bare -b preview "$ROOT/incoming.git"
fi
install -m 755 "$HERE/post-receive" "$ROOT/incoming.git/hooks/post-receive"

if [ ! -d "$ROOT/repo/.git" ]; then
  git init -q -b preview "$ROOT/repo"
  git -C "$ROOT/repo" remote add origin "$ROOT/incoming.git"
fi

if [ ! -f "$ROOT/status/index.txt" ]; then
  printf 'result: no build yet\n' > "$ROOT/status/index.txt"
fi
echo "preview folders ready in $ROOT"

if [ "${PREVIEW_SKIP_NGINX:-}" = "1" ]; then
  exit 0
fi

if sudo cmp -s "$HERE/resume-preview.conf" "$NGINX_CONF"; then
  echo "nginx: $NGINX_CONF already up to date"
  exit 0
fi

backup=""
if sudo test -f "$NGINX_CONF"; then
  backup="$(mktemp)"
  sudo cat "$NGINX_CONF" > "$backup"
fi
sudo install -m 644 "$HERE/resume-preview.conf" "$NGINX_CONF"
if ! sudo nginx -t; then
  # Put things back exactly as they were, so the running nginx config stays valid.
  if [ -n "$backup" ]; then sudo install -m 644 "$backup" "$NGINX_CONF"; else sudo rm -f "$NGINX_CONF"; fi
  [ -n "$backup" ] && rm -f "$backup"
  echo "nginx: the new config failed its test and was not applied" >&2
  exit 1
fi
[ -n "$backup" ] && rm -f "$backup"
sudo systemctl reload nginx
echo "nginx: preview site installed and reloaded"
