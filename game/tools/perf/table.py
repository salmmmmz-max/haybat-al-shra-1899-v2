#!/usr/bin/env python3
"""Markdown tables from cpu.cjs outputs in game/.cache/perf/runs/<name>.json (or the dir given as argv[1]).
Stall ticks (wall >= 200 ms, software-GPU waits) excluded."""
import json, sys, os
R = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../.cache/perf/runs')
runs = [
  ('Cold open (walk → rifles)', 'c0_full'), ('ch1 ridge wolf', 'c1_ridge'), ('ch2 storm', 'c2_storm'), ('ch3 wolf night', 'c3_wolves'),
  ('Raid wave 3', 'r_wave3b'), ('Raid duel', 'r_duel'), ('ch4 collapse', 'c4_collapse'), ('ch5 c5_signal', 'c5_signal'),
  ('Raid wave 3, tier low', 'r_wave3_low'), ('Raid wave 3, tier high', 'r_wave3_high'),
]
def load(n):
    p = os.path.join(R, n + '.json')
    if not os.path.exists(p): return None
    try: return json.load(open(p))
    except Exception: return None
# phone factors: the study's DevTools BenchmarkIndex calibration of this VM (≈ 2,200): mid-tier ≈ ×2.2, low-tier ≈ ×7.5 (V-audit_perf K1)
MID, LOW = 2.2, 7.5
print(f'| Moment | frames (game s) | CPU p50 / p95 / p99 / max ms (Xeon) | mid ×{MID}: p50 / p95 / p99 | low ×{LOW}: p95 / p99 | low frames >16.7 / >33 / >50 | calls p50/max | tris p50/max |')
print('|---|---|---|---|---|---|---|---|')
rinfo = []
for label, n in runs:
    d = load(n)
    if not d: print(f'| {label} | (pending) |'); continue
    s = d['sum']; rows = d['rows'][:-1]; cpu = d['tickCpu'][:len(rows)]
    ok = sorted(c for r, c in zip(rows, cpu) if r[0] < 200); m = len(ok)
    if not m: continue
    p = lambda q: ok[min(m - 1, int(q * m))]
    o = lambda k, l: sum(1 for c in ok if c * k > l)
    print(f"| {label} | {m} ({s['sim']}) | {p(.5):.2f} / {p(.95):.2f} / {p(.99):.2f} / {ok[-1]:.1f} | {p(.5)*MID:.1f} / {p(.95)*MID:.1f} / {p(.99)*MID:.1f} | {p(.95)*LOW:.1f} / {p(.99)*LOW:.1f} | {o(LOW,16.7)} / {o(LOW,33.4)} / {o(LOW,50)} | {s['calls']['p50']}/{s['calls']['max']} | {s['tris']['p50']/1000:.0f}k/{s['tris']['max']/1000:.0f}k |")
    g = s['gc']
    rinfo.append((label, s['load'].get('programs'), s.get('programs'), s.get('textures'), s.get('geometries'), s['load'].get('texMB'), s.get('linksDuringPlay'), s.get('linkTicks'), s.get('texDuringMB'), s.get('texUploadTicks'), g, s.get('newPrograms'), s['heapMB'], d['sum'].get('events')))
print()
print('| Moment | programs (load→end) | textures | geometries | GPU tex MB uploaded by load end | links in play (tick) | tex MB uploaded in play (ticks) | minor GC n / p95 CPU ms | major GC n / CPU ms | MB freed by GC per game-s |')
print('|---|---|---|---|---|---|---|---|---|---|')
for (label, p0, p1, tx, ge, tmb, links, lt, tdm, tut, g, newp, heap, ev) in rinfo:
    d = [x for x in runs if x[0] == label][0][1]; s = load(d)['sum']
    print(f"| {label} | {p0}→{p1} | {tx} | {ge} | {tmb} | {links} {[x[0] for x in (lt or [])]} | {tdm} {[x[0] for x in (tut or [])][:5]} | {g['minor']} / {g.get('minorP95CpuMs','-')} | {g['major']} / {g.get('majorCpuMs','-')} | {g['freedKB']/1024/max(1,s['sim']):.1f} |")
