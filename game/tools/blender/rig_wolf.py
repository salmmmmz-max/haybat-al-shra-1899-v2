"""P6-ANIMALS — the wolf: rig, skin and the phase-1 clips, by script (no .blend is kept).

    venv-bpy/bin/python -I game/tools/blender/rig_wolf.py [--sheets DIR]
writes game/assets-src/animals/wolf_rigged.glb (+ wolf_rigged.json); tools/assets.mjs ships it as models/wolf.glb (kind "animal").

The wolf has no runtime leg solver (critique H3): its legs come from these clips. Gait loops `walk`, `trot`, `run`, `stalk` are one
stride each, authored with planted pads (a pad in stance moves back at exactly the clip's design speed, contacts on key frames), so the
game plays them on ONE shared phase with a stride-matched rate (animal.js, the humanoid.js precedent). They key the lower body only
(legs, hips, spine, tail); `snarl` keys the upper body only (neck, head, jaw, ears); `coil`, `lunge`, `bite`, `hit` (+ `hit_r`,
`hit_heavy`, `hit_heavy_r`: P8, the blow's side and the driving blow) and `cower` key both (the game splits them). P8-WOLF rebuilt the
fight clips from a reference sheet (/home/user/lw/p8_wolf_NOTES.md). No death clip; the mouth is closed (jaw and head only).
Skeleton: root · hips · spine_01 · spine_02 · neck_01-02 · head · jaw · ear_l / ear_r (two clear ear tips: probe) · tail_01-04 (the
tail is weighted apart from the hind legs) · per leg upper / lower / cannon / foot / foot_end.
"""
import sys, os, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *          # noqa: F401,F403
from wolf_hind_weights import apply_to_weights

T0 = time.time()
SHEETS = sys.argv[sys.argv.index('--sheets') + 1] if '--sheets' in sys.argv else None
mesh, P = load_raw('wolf')
x, y, z = P[:, 0], P[:, 1], P[:, 2]

# ---- landmarks: leg columns (centroids of the separate leg pieces) at each joint height; front / hind split at z = 0
SPLIT = 0.0
TAILZ = -0.445                                            # behind this the hanging part is tail, not hind leg (probe: legs end at -0.42)
JY = {True: dict(g=0.66, e=0.42, k=0.14, f=0.045, band=(0.42, 0.56)), False: dict(g=0.61, e=0.40, k=0.25, f=0.045, band=(0.32, 0.60))}   # (girdle: the scapula / hip pivot)
legOf = lambda xx, zz: (0 if zz > SPLIT else 2) + (0 if xx > 0 else 1)
LEGID = np.array([legOf(a, b) for a, b in zip(x, z)])
def col(L, lo, hi):
    mk = (y >= lo) & (y < hi) & (LEGID == L) & (z > TAILZ)
    return float(x[mk].mean()), float(z[mk].mean())
legs = []
for L in range(4):
    fr = L < 2; H = JY[fr]
    el, kn, fe, pd = col(L, H['e'] - 0.03, H['e'] + 0.03), col(L, H['k'] - 0.03, H['k'] + 0.03), col(L, 0.03, 0.06), col(L, 0.0, 0.025)
    if fr: gz = el[1] + 0.04; ez = el[1] - 0.045                # the elbow behind the shoulder -> carpus line (a bent rest leg)
    else: gz = el[1] - 0.03; ez = el[1] + 0.05          # the stifle sits forward of the thigh's centroid, the hip behind it
    legs.append(dict(front=fr, x=el[0], gy=H['g'], gz=gz, ey=H['e'], ez=ez, ky=H['k'], kz=kn[1], fy=H['f'], fz=fe[1], px=pd[0], pz=pd[1] + (0.02 if fr else 0.02), py=0.018))
for lg in legs:
    lg['l1'] = math.hypot(lg['ez'] - lg['gz'], lg['ey'] - lg['gy']); lg['l2'] = math.hypot(lg['kz'] - lg['ez'], lg['ky'] - lg['ey'])
    lg['l3'] = math.hypot(lg['fz'] - lg['kz'], lg['fy'] - lg['ky']); lg['l4'] = math.hypot(lg['pz'] - lg['fz'], lg['py'] - lg['fy'])
hip_y, hz, fz = 0.61, (legs[2]['gz'] + legs[3]['gz']) / 2, (legs[0]['gz'] + legs[1]['gz']) / 2
headM = (y > 0.70) & (z > 0.30)
snout = P[headM][np.argmax(P[headM][:, 2])]
poll = P[(y > 0.82) & (y < 0.92) & (z > 0.36) & (z < 0.46)].mean(0)
neckb = P[(y > 0.62) & (y < 0.72) & (z > 0.22) & (z < 0.34)].mean(0)
ears = []
for side in (1, -1):
    sel = (y > 0.93) & (np.sign(x) == side) & (z > 0.38)
    ears.append(P[sel][np.argmax(P[sel][:, 1])])
tailM = z < TAILZ
tail_root = np.array([0.0, 0.60, -0.46]); tail_tip = P[tailM][np.argmin(P[tailM][:, 1])]

SIDE = ['l_front', 'r_front', 'l_hind', 'r_hind']
J = {}
J['root'] = ((0, 0, 0), (0, 0, -0.2), None, False)
J['hips'] = ((0, hip_y, hz), (0, 0.62, -0.12), 'root', True)
J['spine_01'] = ((0, 0.62, -0.12), (0, 0.63, fz - 0.08), 'hips', True)
J['spine_02'] = ((0, 0.63, fz - 0.08), (0, 0.64, fz + 0.06), 'spine_01', True)
J['neck_01'] = ((0, 0.62, fz + 0.02), tuple(neckb + np.array([0, 0.06, 0.04])), 'spine_02', True)
J['neck_02'] = (J['neck_01'][1], tuple(poll), 'neck_01', True)
J['head'] = (tuple(poll), tuple(snout), 'neck_02', True)
hinge = (0.0, poll[1] - 0.07, poll[2] + 0.03)
J['jaw'] = (hinge, (0.0, snout[1] - 0.07, snout[2] - 0.01), 'head', True)
for k, nm in enumerate(['ear_l', 'ear_r']):
    t = ears[k]; J[nm] = ((t[0] * 0.8, t[1] - 0.07, t[2] - 0.005), tuple(t), 'head', True)
tp = [tail_root + (tail_tip - tail_root) * f for f in (0, 0.25, 0.5, 0.75, 1.0)]
for k in range(4):
    J[f'tail_0{k + 1}'] = (tuple(tp[k]), tuple(tp[k + 1]), 'hips' if k == 0 else f'tail_0{k}', True)
for L, lg in enumerate(legs):
    n = SIDE[L]; par = 'spine_02' if lg['front'] else 'hips'
    J[n + '_upper'] = ((lg['x'], lg['gy'], lg['gz']), (lg['x'], lg['ey'], lg['ez']), par, True)
    J[n + '_lower'] = ((lg['x'], lg['ey'], lg['ez']), (lg['x'], lg['ky'], lg['kz']), n + '_upper', True)
    J[n + '_cannon'] = ((lg['x'], lg['ky'], lg['kz']), (lg['x'], lg['fy'], lg['fz']), n + '_lower', True)
    J[n + '_foot'] = ((lg['x'], lg['fy'], lg['fz']), (lg['px'], lg['py'], lg['pz']), n + '_cannon', True)
    J[n + '_foot_end'] = ((lg['px'], lg['py'], lg['pz']), (lg['px'], 0.0, lg['pz'] + 0.05), n + '_foot', True)
arm = build_armature('wolf_rig', J)
DEFORM = [k for k, j in J.items() if j[3]]

# ---- weights
BODY = ['hips', 'spine_01', 'spine_02', 'neck_01', 'neck_02', 'head', 'jaw', 'tail_01', 'tail_02', 'tail_03', 'tail_04']
bi = {b: i for i, b in enumerate(BODY)}
Dm = np.stack([segdist(P, J[b][0], J[b][1]) for b in BODY], 1)
mask = np.ones_like(Dm, bool)
neckish = (z > fz - 0.02) & (y > 0.55)
for b in ('neck_01', 'neck_02', 'head', 'jaw'): mask[:, bi[b]] = neckish
hl = lambda zz: poll[1] + (snout[1] - poll[1]) * np.clip((zz - poll[2]) / (snout[2] - poll[2]), 0, 1)
jawM = (z > hinge[2]) & (y < hl(z) - 0.035)
mask[:, bi['jaw']] = jawM
headish = (z > poll[2] - 0.03) & (y > 0.70)
for b in BODY:
    if b not in ('head', 'jaw', 'neck_02'): mask[headish, bi[b]] = False
for k in ('tail_01', 'tail_02', 'tail_03', 'tail_04'): mask[:, bi[k]] = tailM | ((z < -0.40) & (y > 0.5))
for b in BODY:
    if not b.startswith('tail') and b != 'hips': mask[tailM, bi[b]] = False
Wb = np.where(mask, 1.0 / np.maximum(Dm, 0.01) ** 4, 0.0)
Wb /= np.maximum(Wb.sum(1, keepdims=True), 1e-12)
earW = {}
for k, nm in enumerate(['ear_l', 'ear_r']):
    base, tip = np.array(J[nm][0]), np.array(J[nm][1])
    near = (np.abs(x - tip[0]) < 0.05) & (np.abs(z - tip[2]) < 0.05) & (y > base[1] - 0.01)
    earW[nm] = np.clip((y - base[1] + 0.01) / max(1e-3, tip[1] - base[1] + 0.01), 0, 1) * near
weights = []
for i in range(len(P)):
    top = np.argsort(-Wb[i])[:3]
    d = {BODY[k]: Wb[i, k] for k in top if Wb[i, k] > 1e-3}
    for nm, w in earW.items():
        if w[i] > 0: d = {k: v * (1 - w[i]) for k, v in d.items()}; d[nm] = w[i]
    weights.append(d)
legv = np.full(len(P), -1); legw = np.zeros(len(P)); BLEND = {True: 0.12, False: 0.24}   # P8: the hind thigh's leg share fades over a taller band (the flank skin follows the thigh: no 9-11 cm edge)
for i in range(len(P)):
    if tailM[i]: continue
    L = LEGID[i]; lg = legs[L]; b0, b1 = JY[lg['front']]['band']
    if y[i] >= b1: continue
    if y[i] < b0: legv[i] = L; legw[i] = 1; continue
    # in the band: near the leg's column the leg share fades out with height; away from it (the back of the thigh, the armpit) it
    # still starts at 1 at the band's foot and gives way to the trunk over BLEND m — no lower-leg vertex sits next to a trunk one;
    # the midline (brisket, groin) goes to the trunk over the same rise (the left and right legs swing apart: never split it)
    dist = math.hypot((x[i] - lg['x']) * 1.3, z[i] - lg['ez'])
    fr_ = lg['front']; r = 1 - (ss(0.05, 0.13, dist) if fr_ else ss(0.06, 0.20, dist)); up = ss(b0, b0 + BLEND[fr_], y[i]); upM = ss(b0, b0 + 0.08, y[i])
    w = (1 - ss(b0, b1, y[i])) * (r + (1 - r) * (1 - up)) * (1 - upM * (1 - ss(0.01, 0.04, abs(x[i]))))
    if w > 0.002: legv[i] = L; legw[i] = w
for i in np.where(legv >= 0)[0]:
    L = legv[i]; lg = legs[L]; n = SIDE[L]; yy = y[i]; w = legw[i]
    eA, eB = (0.03, 0.04) if lg['front'] else (0.06, 0.07)                 # (P8: the hind stifle blends over 13 cm, not 7: no 7 cm edge across it)
    mE, mK, mF, mP = ss(lg['ey'] + eA, lg['ey'] - eB, yy), ss(lg['ky'] + 0.03, lg['ky'] - 0.03, yy), ss(lg['fy'] + 0.02, lg['fy'] - 0.02, yy), ss(lg['py'] + 0.012, lg['py'] - 0.012, yy)
    lw = {n + '_upper': 1 - mE, n + '_lower': mE * (1 - mK), n + '_cannon': mK * (1 - mF), n + '_foot': mF * (1 - mP), n + '_foot_end': mP}
    body = {k: v * (1 - w) for k, v in weights[i].items()} if w < 1 else {}
    if w < 1 and not body: body = {('spine_02' if lg['front'] else 'hips'): 1 - w}
    merged = dict(body)
    for k, v in lw.items(): merged[k] = merged.get(k, 0) + v * w
    weights[i] = merged
weights = [top4(wd) for wd in weights]
apply_to_weights(P, weights)
skin(mesh, arm, weights, DEFORM)
leak = sum(1 for i in np.where(legv >= 0)[0] for k in weights[i] if any(k.startswith(SIDE[o]) for o in range(4) if o != legv[i]))
tail_leg = sum(1 for i in np.where(tailM)[0] for k in weights[i] if k.split('_')[0] in ('l', 'r'))
maxinf = max(len(w) for w in weights)

# ---- leg IK (authoring only: the wolf has no runtime solver) — sagittal, body space
def ang(dz, dy): return math.atan2(dz, -dy)                      # angle from straight down, + forward
REST = []
for lg in legs:
    REST.append(dict(u=ang(lg['ez'] - lg['gz'], lg['ey'] - lg['gy']), l=ang(lg['kz'] - lg['ez'], lg['ky'] - lg['ey']),
                     c=ang(lg['fz'] - lg['kz'], lg['fy'] - lg['ky']), f=ang(lg['pz'] - lg['fz'], lg['py'] - lg['fy'])))
IKERR = [0.0]
def two_bone(g, t, l1, l2, bend):
    """g, t: (z, y); bend +1 = the middle joint ahead of the g->t line (hind stifle), -1 behind it (front elbow)"""
    dz, dy = t[0] - g[0], t[1] - g[1]; D0 = math.hypot(dz, dy); D = clamp(D0, abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4); IKERR[0] = max(IKERR[0], abs(D - D0))
    a = ang(dz, dy); al = math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1))
    a1 = a + bend * al; ez, ey = g[0] + l1 * math.sin(a1), g[1] - l1 * math.cos(a1)
    return a1, ang(t[0] - ez, t[1] - ey), (ez, ey)
def leg_pose(L, pad, cann, paw, Tm):
    """pad: (z, y) of the pad joint in TRUNK space; cann: the cannon's angle (from down, + forward) in trunk space; paw: the paw's angle.
    Returns body-space deltas for the five bones (upper / lower from the two-bone IK to the knee, cannon / foot from the given angles)."""
    lg = legs[L]; R0 = REST[L]; n = SIDE[L]
    F = (pad[0] - lg['l4'] * math.sin(paw), pad[1] + lg['l4'] * math.cos(paw))
    K = (F[0] - lg['l3'] * math.sin(cann), F[1] + lg['l3'] * math.cos(cann))
    a1, a2, _ = two_bone((lg['gz'], lg['gy']), K, lg['l1'], lg['l2'], -1 if lg['front'] else 1)
    D = {}
    M = Tm @ rotX(a1 - R0['u'], lg['gy'], lg['gz']); D[n + '_upper'] = M
    M = M @ rotX((a2 - R0['l']) - (a1 - R0['u']), lg['ey'], lg['ez']); D[n + '_lower'] = M
    M = M @ rotX((cann - R0['c']) - (a2 - R0['l']), lg['ky'], lg['kz']); D[n + '_cannon'] = M
    M = M @ rotX((paw - R0['f']) - (cann - R0['c']), lg['fy'], lg['fz']); D[n + '_foot'] = M
    D[n + '_foot_end'] = M
    return D
def trunk(h=0.0, pitch=0.0, roll=0.0, flex=0.0, sway=0.0, curl=0.0, hroll=0.0):
    """trunk transform about the belly (0, 0.45, -0.05); flex > 0 = the back rounds (gathered), < 0 extends; curl > 0 = a C bent
    toward the animal's left (+x: chest and tail both swing left — P8, the hit's curl away from the blow); hroll > 0 = the pelvis alone
    rolls its left (+x) hip up (P8 fix: the struck side's hind buckles under a dropped hip); returns
    (hips delta, spine_01, spine_02, the front-leg parent frame, the hind-leg parent frame)"""
    c = (0.45, -0.05)
    Rx = np.eye(4); cx, sx = math.cos(pitch), math.sin(pitch)
    Rx[1, 1], Rx[1, 2], Rx[2, 1], Rx[2, 2] = cx, -sx, sx, cx
    p = np.array([0, c[0], c[1]]); Rx[:3, 3] = p - Rx[:3, :3] @ p
    Tm = trans(sway, h, 0) @ rotZ(roll, 0, 0.45) @ Rx
    Th = Tm @ rotX(flex, J['spine_01'][0][1], J['spine_01'][0][2]) @ rotY(-curl, 0, J['spine_01'][0][2])   # the pelvis tucks under (+) or tips back (-)
    if hroll: Th = Th @ rotZ(hroll, 0, hip_y)
    Tf = Tm @ rotX(-flex, J['spine_02'][0][1], J['spine_02'][0][2]) @ rotY(curl, 0, J['spine_02'][0][2])   # the chest dips (+) or lifts (-)
    return Th, Tm, Tf
UPPER = ['neck_01', 'neck_02', 'head', 'jaw', 'ear_l', 'ear_r']
LOWER = ['hips', 'spine_01', 'spine_02'] + [s + p for s in SIDE for p in ('_upper', '_lower', '_cannon', '_foot', '_foot_end')] + ['tail_01', 'tail_02', 'tail_03', 'tail_04']
def upper(Tf, pitch=0.0, yaw=0.0, headP=0.0, headY=0.0, jaw=0.0, ears=(0.0, 0.0), roll=0.0):
    """pitch + = head down (spread 55/45 on the neck); ears: (back, out)"""
    D = {}; M = Tf
    for b, sh in (('neck_01', 0.55), ('neck_02', 0.45)):
        h = J[b][0]; M = M @ rotX(-pitch * sh, h[1], h[2]) @ rotY(yaw * sh, h[0], h[2]) @ rotZ(roll * sh, h[0], h[1]); D[b] = M
    h = J['head'][0]; M = M @ rotX(-headP, h[1], h[2]) @ rotY(headY, h[0], h[2]); D['head'] = M
    h = J['jaw'][0]; D['jaw'] = M @ rotX(-jaw, h[1], h[2])
    for nm in ('ear_l', 'ear_r'):
        h = J[nm][0]; sg = 1 if nm == 'ear_l' else -1; D[nm] = M @ rotX(ears[0], h[1], h[2]) @ rotZ(ears[1] * sg, h[0], h[1])
    return D
def tail(Th, lift=0.0, swing=(0, 0, 0, 0), tuck=0.0):
    """lift + = up/out behind; tuck + = between the legs; swing: lateral per segment"""
    D = {}; M = Th
    for k in range(4):
        b = f'tail_0{k + 1}'; h = J[b][0]
        M = M @ rotX(-(lift - tuck) * (0.6 if k == 0 else 0.25), h[1], h[2]) @ rotZ(swing[k], h[0], h[1]); D[b] = M
    return D

po = Poser(arm, J)
GAITS = {}
def author(name, frames, fn, bones):
    act = new_action(arm, name)
    for fr in range(frames + 1):
        po.reset(); po.apply(fn(fr / frames, fr / FPS)); po.key(bones, fr + 1)
        if 'hips' in bones: po.key(['hips'], fr + 1, loc=True)            # (the trunk's height / pivot: a translation of the hips)
    finish_action(arm, act)
    return act

# gait tables: design speed v (m/s), frames per stride, duty, touchdown offsets [LF, RF, LH, RH] on key frames, pad lift [front, hind]
GT = {
    'walk':  dict(v=1.3, n=20, duty=0.60, off=[0.25, 0.75, 0.0, 0.5], lift=(0.07, 0.06), h=-0.02, bob=0.010, crouch=0.0),
    'trot':  dict(v=3.2, n=14, duty=3 / 7, off=[0.5, 0.0, 0.0, 0.5], lift=(0.10, 0.08), h=-0.035, bob=0.015, crouch=0.0),   # (diagonal pairs; the hinds on the walk's offsets: blends agree)
    'run':   dict(v=8.0, n=10, duty=0.30, off=[0.5, 0.4, 0.0, 0.1], lift=(0.16, 0.13), h=-0.06, bob=0.025, crouch=0.0),
    'stalk': dict(v=0.7, n=30, duty=22 / 30, off=[8 / 30, 23 / 30, 0.0, 15 / 30], lift=(0.05, 0.04), h=-0.14, bob=0.005, crouch=1.0),
}
contacts = {}
def gait(name):
    g = GT[name]; v, n, duty = g['v'], g['n'], g['duty']; lam = v * n / FPS; sweep = lam * duty
    contacts[name] = dict(v=v, frames=n, stride_m=round(lam, 4), duty=duty, off=g['off'])
    def fn(ph, t):
        h = 0.0; D = None
        for it in range(8):
            D, err = fn1(ph, t, h)
            if err < 2e-4: break
            h -= err * 1.1
        return D
    def fn1(ph, t, hdrop):
        run = name == 'run'
        flex = 0.12 * math.cos(TAU * (ph - 0.05)) if run else 0.0          # gathered as the hinds land, extended in flight
        pitch = (0.05 * math.sin(TAU * (ph - 0.15)) if run else 0.0) + (0.06 if name == 'stalk' else 0.0)
        bob = -g['bob'] * (0.5 + 0.5 * math.cos(TAU * (2 if not run else 1) * (ph - (0.0 if run else g['duty'] * 0.5))))
        roll = 0.0                                                         # (no roll: the legs have no abduction to keep the pads under it)
        Th, Tm, Tf = trunk(h=g['h'] + bob + hdrop, pitch=pitch, roll=roll, flex=flex)
        D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}; serr = 0.0
        for L, lg in enumerate(legs):
            fr = 0 if lg['front'] else 1; lp = (ph - g['off'][L]) % 1.0
            z0 = lg['pz'] + sweep * 0.5 + (0.03 if run and lg['front'] else 0.0)
            if lp < duty:                                                      # planted: the ground slides back at v
                pz, py, s_ = z0 - lam * lp, lg['py'], None
            else:
                s_ = (lp - duty) / (1 - duty); e = s_ * s_ * (3 - 2 * s_)
                pz = (z0 - sweep) + sweep * e; py = lg['py'] + math.sin(math.pi * min(1, s_ * 1.1)) ** 0.8 * g['lift'][fr]
            # pad (body space) -> trunk space of its girdle frame
            Tp = Tf if lg['front'] else Th
            q = np.linalg.inv(Tp) @ np.array([lg['px'], py, pz, 1.0])
            # cannon / paw angles: crouched joints bend; in swing the front carpus folds the cannon back, the hind hock lifts the paw
            cro = g['crouch']; R0 = REST[L]
            lean = 0.6 * math.atan2(q[2] - lg['gz'], lg['gy'] - q[1])            # the cannon leans toward the girdle (pastern-like tilt)
            if s_ is None:
                cann = R0['c'] + lean + (0.30 * cro if not lg['front'] else -0.15 * cro); paw = R0['f']
            else:
                fold = math.sin(math.pi * s_)
                cann = (R0['c'] + lean) * (1 - fold) + (-1.5 if lg['front'] else R0['c'] + 0.6) * fold
                paw = R0['f'] - (1.1 if lg['front'] else 0.7) * fold
            IKERR[0] = 0.0
            D.update(leg_pose(L, (q[2], q[1]), cann, paw, Tp))
            if s_ is None: serr = max(serr, IKERR[0])
        sw = [0.06 * math.sin(TAU * ph * (1 if not run else 1) - 0.6 * k) * (0.5 + 0.3 * k) for k in range(4)]
        D.update(tail(Th, lift=(0.45 if run else -0.25 if name == 'stalk' else 0.05), swing=sw, tuck=0.0))
        return D, serr
    return author(name, n, fn, LOWER)

acts = []; IKG = {}
for nm in ('walk', 'trot', 'run', 'stalk'): acts.append(gait(nm))

def standing(Th, Tf, h=0.0, crouch=0.0):
    """every pad planted at its rest spot (a standing / crouched pose) -> leg deltas"""
    D = {}
    for L, lg in enumerate(legs):
        Tp = Tf if lg['front'] else Th
        q = np.linalg.inv(Tp) @ np.array([lg['px'], lg['py'], lg['pz'], 1.0])
        lean = 0.6 * math.atan2(q[2] - lg['gz'], lg['gy'] - q[1])
        cann = REST[L]['c'] + lean + ((-0.15 * crouch) if lg['front'] else (0.30 * crouch))
        D.update(leg_pose(L, (q[2], q[1]), cann, REST[L]['f'], Tp))
    return D
# snarl: crouched-forward head, jaw ajar (closed mouth: a small open only), ears pinned back, a tremble
def snarl(ph, t):
    _, _, Tf = trunk()
    trem = 0.025 * math.sin(TAU * 6 * ph)
    return upper(np.eye(4), pitch=0.35 + 0.03 * math.sin(TAU * ph), headP=-0.18, headY=trem, jaw=0.06 + 0.03 * (0.5 + 0.5 * math.sin(TAU * 3 * ph)), ears=(0.7, 0.25))
acts.append(author('snarl', 36, snarl, UPPER))
# ---- P8-WOLF: the fight clips rebuilt from the reference sheet (/home/user/lw/p8_wolf_NOTES.md, refs R2-R12): coil → lunge → bite / hit.
# Each pose is a function of t (s) so a clip's first frame is exactly the last frame of the clip before it (no pop at the hand-over).
lerp = lambda a, b, k: a + (b - a) * k
def sm(t, *keys):
    """piecewise smoothstep through (t_i, v_i) keys (held before the first / after the last)"""
    if t <= keys[0][0]: return keys[0][1]
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if t <= t1: return v0 + (v1 - v0) * ss(t0, t1, t)
    return keys[-1][1]
def leg_at(L, pz, py, Tp, cx=0.0, px=0.0, crouch=0.0):
    """leg L with its pad at body-space (z, y): the standing rule (cannon leans toward the girdle, a crouch bends it) + extra cannon / paw"""
    lg = legs[L]; q = np.linalg.inv(Tp) @ np.array([lg['px'], py, pz, 1.0])
    lean = 0.6 * math.atan2(q[2] - lg['gz'], lg['gy'] - q[1])
    cann = REST[L]['c'] + lean + ((-0.15 * crouch) if lg['front'] else (0.30 * crouch)) + cx
    return leg_pose(L, (q[2], q[1]), cann, REST[L]['f'] + px, Tp)
CROUCH = dict(h=-0.15, pitch=0.05, flex=0.1)                               # = cower's end pose (crouchStand) the telegraph holds
SNARL_U = dict(pitch=0.35, headP=-0.18, jaw=0.075, ears=(0.7, 0.25))      # ≈ the snarl's mean upper pose over the crouch
JO = 0.40                                                                  # the open jaw (rad ≈ 23°; R7 optimal bite 25-35°: the closed-muzzle mesh caps it)
TP = 0.09                                                                  # push-off: the hinds stay planted 0.09 s (R4: 88 ± 15 ms)
LT = 0.6                                                                   # the lunge's length (wolves.js: launch → contact)
DN = 2.3                                                                   # body-space travel of a typical duel lunge (2.7 m at the ridge wolf's ×1.22)
PA = TP / LT; PV = 1 / (1 - PA / 2)                                        # wolves.js lungeP(): accelerate over the push-off, then a constant speed
def lunge_p(t): r = t / LT; return PV * r * r / (2 * PA) if r < PA else PV * (r - PA / 2)
COIL_END = dict(h=-0.19, pitch=-0.06, flex=0.16, crouchH=1.4, crouchF=1.0, npitch=0.30, headP=-0.30, jaw=0.06, ears=(0.45, 0.1), tail=0.6, tuck=0.0)   # (tail out behind: the hang would sweep the sand)
def coil(ph, t):
    """the last 0.2 s of the telegraph: weight back onto the coiled hinds, head low with the eyes on him, ears up, tail out"""
    k = ss(0.0, 0.2, t); C = COIL_END
    Th, Tm, Tf = trunk(h=lerp(CROUCH['h'], C['h'], k), pitch=lerp(CROUCH['pitch'], C['pitch'], k), flex=lerp(CROUCH['flex'], C['flex'], k))
    D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}
    for L, lg in enumerate(legs): D.update(leg_at(L, lg['pz'], lg['py'], Tf if lg['front'] else Th, crouch=lerp(1.0, C['crouchF'] if lg['front'] else C['crouchH'], k)))
    D.update(upper(Tf, pitch=lerp(SNARL_U['pitch'], C['npitch'], k), headP=lerp(SNARL_U['headP'], C['headP'], k), jaw=lerp(SNARL_U['jaw'], C['jaw'], k),
                   ears=(lerp(SNARL_U['ears'][0], C['ears'][0], k), lerp(SNARL_U['ears'][1], C['ears'][1], k))))
    D.update(tail(Th, lift=lerp(-0.2, C['tail'], k), tuck=lerp(0.9, C['tuck'], k)))
    return D
acts.append(author('coil', 6, coil, LOWER + UPPER))
def lunge(ph, t):
    """launch (t 0) → contact (t 0.6): the hinds push 0.09 s, fronts leave first and reach; in the air the spine extends, the head and neck
    stretch into one line toward him (R2: head–neck ≈ 162° at impact) and lead; the jaw is open from ≈ 0.35 s and STAYS open to contact
    (it closes in the bite); toward contact the fronts come down to land (front first, R5), the hinds tuck under"""
    C = COIL_END
    Th, Tm, Tf = trunk(h=sm(t, (0, C['h']), (TP, -0.03), (0.3, 0.0), (LT, -0.02)), pitch=sm(t, (0, C['pitch']), (TP, -0.10), (0.3, -0.02), (LT, 0.10)),
                       flex=sm(t, (0, C['flex']), (TP, -0.12), (0.42, -0.12), (LT, -0.04)))
    D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}
    for L, lg in enumerate(legs):
        if lg['front']:   # off the sand at once (they leave first), fold, reach forward and up, then down onto the sand ahead at contact
            up = sm(t, (0.0, 0.0), (0.03, 0.02), (0.2, 0.20), (0.4, 0.17), (LT, 0.0)); fw = sm(t, (0.0, 0.0), (0.3, 0.30), (LT, 0.22))
            fold = sm(t, (0.0, 0.0), (0.1, 1.0), (0.32, 0.2), (LT, 0.0))
            D.update(leg_at(L, lg['pz'] + fw, lg['py'] + up, Tf, crouch=sm(t, (0, C['crouchF']), (0.1, 0.0)), cx=-1.1 * fold + 0.25 * ss(0.35, LT, t), px=-0.6 * fold))
        else:             # planted through the push-off (the pad moves back exactly as the body moves on), then trail, then tuck under
            if t <= TP: pz, py, cx, px = lg['pz'] - DN * lunge_p(t), lg['py'], 0.0, -0.4 * ss(0, TP, t)
            else:
                pz = lg['pz'] - DN * lunge_p(TP) + sm(t, (TP, 0.0), (0.26, -0.12), (0.55, 0.17), (LT, 0.19))
                py = lg['py'] + sm(t, (TP, 0.0), (0.2, 0.11), (0.45, 0.13), (LT, 0.08)); cx = sm(t, (TP, -0.3), (0.3, -0.3), (0.5, 0.5)); px = sm(t, (TP, -0.4), (0.3, -0.6), (0.5, 0.0))
            D.update(leg_at(L, pz, py, Th, crouch=sm(t, (0, C['crouchH']), (TP, 0.0)), cx=cx, px=px))
    npitch = sm(t, (0, C['npitch']), (TP, 0.50), (0.3, 0.90), (0.48, 0.90), (LT, 1.00))
    headP = sm(t, (0, C['headP']), (TP, -0.70), (0.3, -1.40), (LT, -1.60))
    D.update(upper(Tf, pitch=npitch, headP=headP, jaw=sm(t, (0, C['jaw']), (0.24, 0.08), (0.42, JO)), ears=(sm(t, (0, C['ears'][0]), (0.15, 1.0)), sm(t, (0, C['ears'][1]), (0.15, 0.3)))))   # (pinned flat along the stretched neck)
    D.update(tail(Th, lift=sm(t, (0, C['tail']), (0.2, 0.5), (LT, 0.35)), tuck=sm(t, (0, C['tuck']), (0.15, 0.0))))
    return D
acts.append(author('lunge', 18, lunge, LOWER + UPPER))
def bite(ph, t):
    """contact: the jaw shuts in 0.04 s ON contact, a short pull, then 2-3 decaying head-shake cycles at ≈ 5 Hz (R8: a dog-sized canid's
    shake is 4-5 Hz); the fronts took the landing (planted ahead), the hinds land 0.10 s later (R5), the trunk absorbs and settles, then
    a recovery step back with each front"""
    E = lunge(0, LT)                                                       # (the lunge's last pose: frame 0 hands over without a pop)
    Th, Tm, Tf = trunk(h=sm(t, (0, -0.02), (0.12, -0.06), (0.35, 0.0)), pitch=sm(t, (0, 0.10), (0.25, 0.0)), flex=sm(t, (0, -0.04), (0.12, 0.05), (0.35, 0.0)))
    D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}
    for L, lg in enumerate(legs):
        if lg['front']:   # planted where they landed (rest + 0.22 forward); each steps back to its rest spot in turn
            t0 = 0.28 if L == 1 else 0.36; s_ = ss(t0, t0 + 0.12, t)
            D.update(leg_at(L, lg['pz'] + 0.22 * (1 - s_), lg['py'] + 0.06 * math.sin(math.pi * s_), Tf, cx=0.25 * (1 - ss(0.0, 0.2, t))))
        else:             # from the tuck (rest −0.02 + 0.17 forward, 0.08 up) down onto the sand by 0.10 s, then a half step back to rest
            land = ss(0.0, 0.10, t); back = ss(0.30, 0.45, t); z0 = lg['pz'] - DN * lunge_p(TP) + 0.19
            pz = z0 + (lg['pz'] - z0) * back
            D.update(leg_at(L, pz, lg['py'] + 0.08 * (1 - land) + 0.04 * math.sin(math.pi * back), Th, cx=0.5 * (1 - land), px=0.0))
    f0 = 0.08; tt = max(0.0, t - f0); env = math.exp(-tt / 0.15) * ss(f0 - 0.02, f0 + 0.02, t)
    shake = 0.40 * env * math.sin(TAU * 4.6 * tt)
    npitch = sm(t, (0, 1.00), (0.04, 1.06), (0.16, 0.55), (0.5, 0.35)); headP = sm(t, (0, -1.60), (0.04, -1.30), (0.2, -0.35), (0.5, -0.12))
    D.update(upper(Tf, pitch=npitch, yaw=shake, headP=headP, headY=0.5 * shake, roll=0.5 * shake, jaw=JO * (1 - ss(0.005, 0.045, t)) + 0.02 * ss(0.045, 0.1, t),
                   ears=(sm(t, (0, 1.0), (0.5, 0.5)), sm(t, (0, 0.3), (0.5, 0.15)))))
    D.update(tail(Th, lift=sm(t, (0, 0.35), (0.5, 0.05))))
    return D
acts.append(author('bite', 15, bite, LOWER + UPPER))
def hit_pose(t, s, H):
    """struck (R12: the head first, then the spine, the legs last): s = +1 the blow came from the wolf's LEFT (Dhari's right-hand swing),
    −1 from its right, 0 straight; H = 1 the driving / heavy blow (×1.5, it does not come back: it ends low, ears flat, tail tucked, ready
    to bolt). The head snaps away (peak speed ≤ 0.05 s), the spine curls into a C away from the blow (peak 0.10 s), the body drops and
    the near hind buckles (0.2-0.3 s), the yelp opens the jaw on the snap; a light hit is back near neutral by 0.45 s"""
    a = 1 + 0.5 * H; sd = s if s else 0
    ks = ss(0.0, 0.05, t) * (1 - (1 - 0.6 * H) * ss(0.12, 0.42, t))    # (owner tweak: the snap eases in and out over ≈ 0.05 s, not in one frame — with
    #                                                                      animal.js's 0.08 s upper fade-in the head turns fastest 0.05-0.067 s after the blow)
    kc = ss(0.01, 0.10, t) * (1 - (1 - 0.5 * H) * ss(0.16, 0.44, t))
    kb = ss(0.08, 0.24, t) * (1 - (1 - 0.7 * H) * ss(0.34, 0.45, t))   # (it lands on the near hind ≈ 0.28 s: game arc; P8 fix: buckling from 0.08 s)
    kd = ss(0.05, 0.20, t) * (1 - (1 - 0.6 * H) * ss(0.28, 0.45, t))
    end = H * ss(0.25, 0.45, t)
    Th, Tm, Tf = trunk(h=-0.065 * a * kd - 0.05 * end, pitch=-0.07 * a * kb, flex=0.06 * kc + 0.05 * end, roll=0.12 * a * sd * kc, sway=-0.03 * sd * kc, curl=-0.26 * a * sd * kc,
                       hroll=-0.42 * a * sd * kb)                         # (P8 fix, review defect 9: the near hip drops, its hind folds under it)
    D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}
    nearL = [2] if sd > 0 else [3] if sd < 0 else [2, 3]
    for L, lg in enumerate(legs):
        Tp = Tf if lg['front'] else Th
        if L in nearL: D.update(leg_at(L, lg['pz'] + 0.04 * kb, lg['py'], Tp, cx=(0.85 if sd else 0.4) * a * kb, crouch=end + (0.5 * a * kb if sd else 0)))
        else: D.update(leg_at(L, lg['pz'], lg['py'], Tp, crouch=0.6 * end))
    up = -0.07 * ks if sd else -0.25 * ks                                  # (sideways blow: the head is flung away, barely up)
    D.update(upper(Tf, pitch=up + 0.35 * end, yaw=-0.42 * (1 + 0.6 * H) * sd * ks, headP=-0.05 * ks + 0.1 * end, headY=-0.25 * sd * ks, roll=-0.22 * sd * ks,
                   jaw=0.22 * ss(0.0, 0.03, t) * (1 - ss(0.10, 0.20, t)), ears=(0.75 * ss(0.0, 0.05, t) * (1 - (1 - H) * 0.5 * ss(0.3, 0.45, t)), 0.3 * ss(0.0, 0.05, t))))
    D.update(tail(Th, lift=-0.2 * kc - 0.2 * end, tuck=0.5 * a * kc + 0.6 * end))
    return D
acts.append(author('hit', 15, lambda ph, t: hit_pose(t, 1, 0), LOWER + UPPER))           # (the clip name the game always had: blow from the left)
acts.append(author('hit_r', 15, lambda ph, t: hit_pose(t, -1, 0), LOWER + UPPER))
acts.append(author('hit_heavy', 15, lambda ph, t: hit_pose(t, 1, 1), LOWER + UPPER))
acts.append(author('hit_heavy_r', 15, lambda ph, t: hit_pose(t, -1, 1), LOWER + UPPER))
def cower(ph, t):
    k = ss(0.0, 0.6, t)
    Th, Tm, Tf = trunk(h=-0.15 * k, pitch=0.05 * k, flex=0.1 * k)
    D = {'hips': Th, 'spine_01': Tm, 'spine_02': Tf}
    D.update(standing(Th, Tf, crouch=k))
    D.update(upper(Tf, pitch=0.35 * k, headP=0.1 * k, ears=(1.0 * k, 0.35 * k)))
    D.update(tail(Th, lift=-0.2 * k, tuck=0.9 * k))
    return D
acts.append(author('cower', 30, cower, LOWER + UPPER))

# ---- checks (Blender side): planted-pad drift of the gait keys (FK of the authored bones), loop seams
def drift(name, act):
    c = contacts[name]; n = c['frames']; lam = c['stride_m']; v = c['v']
    arm.animation_data.action = act
    for tr in arm.animation_data.nla_tracks: tr.mute = True
    rows = []
    for fr in range(n + 1):
        bpy.context.scene.frame_set(fr + 1)
        rows.append([(arm.matrix_world @ po.pb[s + '_foot_end'].head) for s in SIDE])
    worst = 0.0
    for L in range(4):
        st = [fr for fr in range(n + 1) if ((fr / n - c['off'][L]) % 1.0) < c['duty'] - 1e-9]
        runs = np.split(np.array(st), np.where(np.diff(st) > 1)[0] + 1)
        for r in runs:
            if len(r) < 2: continue
            g = np.array([[rows[f][L].x, -rows[f][L].y + v * f / FPS] for f in r])
            worst = max(worst, float(np.max(np.linalg.norm(g - g[0], axis=1))))
    for tr in arm.animation_data.nla_tracks: tr.mute = False
    arm.animation_data.action = None
    return round(worst * 1000, 2)
drifts = {a.name: drift(a.name, a) for a in acts[:4]}
if SHEETS:
    os.makedirs(SHEETS, exist_ok=True)
    for a in acts[:4]:
        n = GT[a.name]['n']; snap(arm, mesh, a, [1 + round(n * k / 6) for k in range(6)], os.path.join(SHEETS, f'wolf_{a.name}.png'), sc=150, W=200, H=170)
    for a in acts[4:]:
        n = int(a.frame_range[1] - a.frame_range[0]); snap(arm, mesh, a, [1 + round(n * k / 4) for k in range(5)], os.path.join(SHEETS, f'wolf_{a.name}.png'), sc=150, W=200, H=170)
out = os.path.join(OUT, 'wolf_rigged.glb')
export(arm, mesh, out)
report(os.path.join(OUT, 'wolf_rigged.json'), dict(
    bones_total=len(J), bones_deform=len(DEFORM), bones=list(J.keys()), verts=len(P), leg_verts=int((legv >= 0).sum()), leg_leak_verts=leak,
    tail_verts=int(tailM.sum()), tail_verts_on_legs=tail_leg, max_influences=maxinf, gaits=contacts, drift_mm=drifts,
    clips={a.name: a.frame_range[1] - a.frame_range[0] for a in acts},
    legs=[{k: (round(v, 3) if isinstance(v, float) else v) for k, v in lg.items()} for lg in legs],
    bytes=os.path.getsize(out), seconds=round(time.time() - T0, 1)))
