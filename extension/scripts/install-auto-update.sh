#!/bin/bash
# Installs the launchd job for this checkout (every 5 min: scripts/auto-update.sh). Uninstall:
#   launchctl bootout gui/$(id -u)/com.ytup.auto-update; rm ~/Library/LaunchAgents/com.ytup.auto-update.plist
set -euo pipefail
EXT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HOME/Library/LaunchAgents/com.ytup.auto-update.plist"
sed "s#EXT_DIR#$EXT#" "$EXT/scripts/com.ytup.auto-update.plist" > "$DEST"
launchctl bootout "gui/$(id -u)/com.ytup.auto-update" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"
echo "installed for $EXT (log: /tmp/ytup-auto-update.log)"
