#!/usr/bin/env bash
# Build the production bundle, run the budget gate, and pack the repository content for the deploy sandbox.  usage: game/tools/pack.sh <out.zip>
# p4_base PF-06: the pack is refused when the gate fails — a dev bundle (inline source map, unminified, index.html stamped "dev"), a boot
# closure over 350,000 B gzip-9, a missing licence notice (build.mjs), or a worst moment over budget (draw calls 120, triangles 250k,
# skinned 12, textures 64 MiB). Scene results are reused when src/, the gate and the assets are unchanged (.cache/gate/scenes.json);
# otherwise the gate plays every worst moment (≈ 10 min, one headless browser).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="${1:?out.zip}"
(cd "$ROOT/game" && node tools/build.mjs --release | grep -E "KB|build |chunks:|notices")
if ! (cd "$ROOT/game" && node tools/gate_budget.cjs --release > /dev/null); then echo "pack refused: the budget gate failed (cd game && node tools/gate_budget.cjs --release)" >&2; exit 1; fi
rm -f "$OUT"; (cd "$ROOT" && zip -r -q "$OUT" app/public app/src/app-meta.json docs game -x 'game/node_modules/*' 'game/.cache/*' 'docs/arch-findings/*' 'docs/.arch-findings.json')
ls -la "$OUT" | awk '{print $5 " bytes"}'; sha256sum "$OUT" | cut -c1-16
