#!/usr/bin/env python3
"""Summarise load.cjs output (resource timing at story start). usage: loadsum.py runs/load2_slow4g.json"""
import json, sys
d = json.load(open(sys.argv[1])); s = d['sum']; res = d.get('resAtStory') or []
man = json.load(open('/home/user/lw/study_perf/app/public/assets/manifest.json'))
g = man['groups']
def ids(grp): return set(g[grp]['models']) | set(g[grp]['audio'])
cold, ch1, common = ids('coldopen'), ids('ch1'), ids('common')
tap, story = s.get('tapPerfNow'), s['wallMs'].get('storyPerfNow')
print('marks (wall ms from navigation):', s['wallMs']); print('page perf:', s['page']); print('tap perf.now', tap, 'story perf.now', story, 'tap→story', (story - tap) if story and tap else None)
tot = 0; js = 0; by = {'boot-js': 0, 'fonts/css/html': 0, 'common': 0, 'coldopen': 0, 'ch1-only (not needed for cold open)': 0, 'other': 0}
last_cold = 0; ch1_before = []
for r in res:
    u = r['u']; kb = r['kb']; tot += kb
    if u.endswith('.js'): by['boot-js' if 'chunks/ch' not in u and 'raid' not in u else 'other'] += kb; continue
    if '/assets/' not in u: by['fonts/css/html'] += kb; continue
    i = u.split('/')[-1].split('.')[0]
    if i in common: by['common'] += kb
    elif i in cold: by['coldopen'] += kb; last_cold = max(last_cold, r['end'])
    elif i in ch1: by['ch1-only (not needed for cold open)'] += kb; ch1_before.append((r['end'], u.split('/assets/')[1], kb))
    else: by['other'] += kb
print('bytes by class (KB transferred, at story start):', by, 'total', tot)
print('last cold-open asset end (perf ms):', last_cold, ' → after tap', last_cold - tap if tap else None, ' story start after last cold asset:', (story - last_cold) if story else None)
print('ch1-only files fetched before story start:', sorted(ch1_before)[:20])
