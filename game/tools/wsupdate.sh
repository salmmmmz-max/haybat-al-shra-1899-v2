#!/usr/bin/env bash
# Bring a fix workspace up to date with main: 3-way merge main's changes (base..head) into the workspace copy.
#   tools/wsupdate.sh <workspace-name> <base-commit> <head-commit>      (run from anywhere)
set -uo pipefail
ROOT=/home/user/haybat-alsahra-1899; W=/home/user/lw/$1; BASE=$2; HEAD=$3
cd "$ROOT"
for f in $(git diff --name-only "$BASE" "$HEAD" -- game/src game/harness game/tools game/tests game/assets.sources.json app/public/index.html docs); do
  w="$W/$f"
  if ! git cat-file -e "$HEAD:$f" 2>/dev/null; then echo "DELETED-IN-MAIN $f (left as is)"; continue; fi
  if [ ! -f "$w" ]; then mkdir -p "$(dirname "$w")"; git show "$HEAD:$f" > "$w"; echo "NEW      $f"; continue; fi
  b=$(mktemp); h=$(mktemp)
  if git cat-file -e "$BASE:$f" 2>/dev/null; then git show "$BASE:$f" > "$b"; else : > "$b"; fi
  git show "$HEAD:$f" > "$h"
  if cmp -s "$w" "$b"; then cp "$h" "$w"; echo "UPDATED  $f"
  elif cmp -s "$w" "$h"; then :
  elif git merge-file -q "$w" "$b" "$h"; then echo "MERGED   $f"
  else echo "CONFLICT $f"; fi
  rm -f "$b" "$h"
done
