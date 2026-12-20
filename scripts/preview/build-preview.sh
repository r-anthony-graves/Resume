#!/usr/bin/env bash
# Builds the commit last pushed to the preview and switches the preview to it if the build is good.
# Runs on the server, started by the post-receive hook. One build at a time: a second run waits,
# then builds whatever is newest (or reports `unchanged`).
#   PREVIEW_ROOT    the preview's folder (default /srv/resume/preview)
#   PUBLISH_SCRIPT  the publisher to run (default: production's copy, so a pushed commit cannot
#                   change how publishing itself works)
# BUILD_CMD, SKIP_INSTALL and BUILD_TIMEOUT_MS are passed through to the publisher unchanged.
# Exit code: the publisher's (1 only when the build failed), or 1 if this script could not start it.
set -u

# A git hook runs with these set to the receiving repository; they would redirect every git call below.
unset GIT_DIR GIT_WORK_TREE GIT_QUARANTINE_PATH

ROOT="${PREVIEW_ROOT:-/srv/resume/preview}"
PUBLISH_SCRIPT="${PUBLISH_SCRIPT:-/srv/resume/repo/scripts/publish.mjs}"
REPO="$ROOT/repo"
STATUS="$ROOT/status/index.txt"

# write_status <commit> <result> [file whose last 20 lines are appended]
write_status() {
  local tmp="$STATUS.tmp.$$"
  {
    printf 'commit: %s\n' "$1"
    printf 'result: %s\n' "$2"
    printf 'time: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if [ -n "${3:-}" ] && [ -f "$3" ]; then
      printf '\n'
      tail -n 20 "$3"
    fi
  } > "$tmp" && mv -f "$tmp" "$STATUS"
}

exec 9>"$ROOT/build.lock" || { echo "preview: cannot open $ROOT/build.lock" >&2; exit 1; }
if ! flock -w 1800 9; then
  echo "preview: another build held the lock for 30 minutes; gave up" >&2
  exit 1
fi

sync_log="$ROOT/state/sync.log"
mkdir -p "$ROOT/state"
if ! { git -C "$REPO" fetch --quiet origin preview \
       && git -C "$REPO" checkout --quiet --force -B preview FETCH_HEAD; } > "$sync_log" 2>&1; then
  echo "preview: failed (could not read the pushed commit)" >&2
  cat "$sync_log" >&2
  write_status "unknown" "failed" "$sync_log"
  exit 1
fi
sha="$(git -C "$REPO" rev-parse HEAD)"

out="$(RESUME_REPO="$REPO" RESUME_STATE="$ROOT/state" RESUME_LIVE="$ROOT/live" \
       RESUME_BRANCH=preview KEEP=3 \
       PUPPETEER_EXECUTABLE_PATH="${PUPPETEER_EXECUTABLE_PATH:-/usr/bin/google-chrome}" \
       node "$PUBLISH_SCRIPT" 2>&1)"
code=$?

result="$(printf '%s\n' "$out" | tail -n 1 | grep -o -E 'published|unchanged|skipped-failed|failed|busy' | head -n 1)"
[ -n "$result" ] || result="failed"
[ "$code" -eq 0 ] || result="failed"

if [ "$result" = "failed" ]; then
  printf '%s\n' "$out" > "$ROOT/state/publisher.out"
  detail="$ROOT/state/build.log"
  [ -f "$detail" ] || detail="$ROOT/state/publisher.out"
  write_status "$sha" "$result" "$detail"
  printf '%s\n' "$out" >&2
else
  write_status "$sha" "$result"
fi

echo "preview: $result ${sha:0:8}"
exit "$code"
