#!/bin/bash
# Local auto-update, run by launchd (scripts/com.ytup.auto-update.plist): pull the checked-out
# branch and, when it moved, rebuild into .output/chrome-mv3 (the unpacked folder Chrome loads).
# The extension reloads itself once the new build-id.txt lands and no run holds the lock
# (lib/self-reload.ts). Skips a checkout with local changes: never merge or stash over them.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
EXT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$EXT"
log() { echo "$(date '+%F %T') $*"; }

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then log "local changes, skipped"; exit 0; fi
git fetch -q
[ "$(git rev-parse HEAD)" = "$(git rev-parse '@{u}')" ] && exit 0

old_lock="$(git rev-parse HEAD:extension/package-lock.json)"
git pull -q --ff-only
log "pulled $(git log --oneline -1)"
[ "$old_lock" = "$(git rev-parse HEAD:extension/package-lock.json)" ] || npm ci --no-audit --no-fund

STAGE="$EXT/.output-next"
YTUP_OUT_DIR="$STAGE" npm run -s build
# Everything but the stamp first, the stamp last: the extension reloads only on a whole build.
rsync -a --delete --exclude build-id.txt "$STAGE/chrome-mv3/" "$EXT/.output/chrome-mv3/"
cp "$STAGE/chrome-mv3/build-id.txt" "$EXT/.output/chrome-mv3/build-id.txt"
log "built $(cat "$EXT/.output/chrome-mv3/build-id.txt")"
