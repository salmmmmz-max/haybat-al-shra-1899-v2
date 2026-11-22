#!/usr/bin/env bash
# Baseline probe batch (p4_base, docs/PERF-BASELINE.md): every probe in sequence, one heavy browser at a time (≈ 25 min).
#   bash tools/perf/batch.sh            (from game/; outputs in game/.cache/perf/runs/, then: python3 tools/perf/table.py)
cd "$(dirname "$0")/../.." || exit 1
R=.cache/perf/runs; mkdir -p $R
node tools/build.mjs --dev --tag perf > /dev/null
run() { local n=$1; shift; echo "== $n $(date +%T)"; node tools/perf/cpu.cjs --tag perf "$@" --out $R/$n.json > $R/$n.log 2>&1; echo "   exit $? $(date +%T)"; }
run c0_full --ch 6 --sec 80
run c1_ridge --ch 1 --beat c1_ridge --sec 30
run c2_storm --ch 2 --beat c2_storm --sec 30
run c3_wolves --ch 3 --beat c3_wolves --sec 30
run r_wave3b --ch 7 --beat r_wadi --wave 3 --sec 30
run r_duel --ch 7 --beat r_duel --sec 30
run c4_collapse --ch 4 --beat c4_collapse --sec 25
run c5_signal --ch 5 --beat c5_signal --sec 25
echo "== load fast4g $(date +%T)"; node tools/perf/load.cjs --net fast4g --cpu 4 --out $R/load_fast4g.json > $R/load_fast4g.log 2>&1; echo "   exit $?"
echo "== load slow4g $(date +%T)"; node tools/perf/load.cjs --net slow4g --cpu 4 --out $R/load_slow4g.json > $R/load_slow4g.log 2>&1; echo "   exit $?"
echo "== heap $(date +%T)"; node tools/perf/heap.cjs $R/heap.json --tag perf > $R/heap.log 2>&1; echo "   exit $?"
echo "== done $(date +%T)"
