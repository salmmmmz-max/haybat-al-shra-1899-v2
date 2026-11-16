#!/usr/bin/env bash
# Create a private fix workspace from the main tree.  usage: tools/mkws.sh <name> [--real-assets]
# Heavy folders are shared read-only by symlink (node_modules, .cache/raw); app/public/assets is a symlink too unless
# --real-assets (groups that regenerate models must write into their OWN copy, never into main).
set -euo pipefail
ROOT=/home/user/haybat-alsahra-1899; W=/home/user/lw/$1
[ -e "$W" ] && { echo "exists: $W"; exit 1; }
mkdir -p "$W"
( cd "$ROOT" && tar -cf - --exclude=.git --exclude=game/node_modules --exclude=game/.cache --exclude=app/public/assets --exclude=.audit . ) | ( cd "$W" && tar -xf - )
ln -s "$ROOT/game/node_modules" "$W/game/node_modules"
mkdir -p "$W/game/.cache"; ln -s "$ROOT/game/.cache/raw" "$W/game/.cache/raw"
if [ "${2:-}" = "--real-assets" ]; then cp -a "$ROOT/app/public/assets" "$W/app/public/assets"; else ln -s "$ROOT/app/public/assets" "$W/app/public/assets"; fi
echo "workspace $W ready"
