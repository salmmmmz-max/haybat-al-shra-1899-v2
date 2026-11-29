"""P6-ANIMALS — the camel: rig, skin and the phase-1 upper-body clips, by script (no .blend is kept).

    venv-bpy/bin/python -I game/tools/blender/rig_camel.py [--sheets DIR]
writes game/assets-src/animals/camel_rigged.glb (+ camel_rigged.json: bones, weights, clips, checks); tools/assets.mjs turns it into
the shipped models/camel.glb (kind "animal": the raw source's texture, quantised, meshopt).

Skeleton (body space, docs: P6-ANIMALS brief / ANIMALS-ANIMATION-SPEC.md technical requirements): root · hips · spine_01-03 · saddle
(non-deform, rigid on the trunk: no hump wobble, critique M5) · neck_01-03 · head · jaw · ear_l / ear_r (the probe found two ear tips
standing ~5 cm off the skull: critique M10) · tail_01-04 · per leg upper / lower / cannon / foot / foot_end, every joint on rig B's own
measured pivot (quadruped.js rigOf), so the runtime solver's angles drive these bones exactly as they drive the crowd's shader.
The neck stretch the crowd shader used to add (V02: 0.2 m along the neck, quadruped.js neckExt) is baked into the mesh here, for both
bodies. Weights: legs = rig B's joint masks x aLegW (0 cross-leg); body = inverse distance to the bone segments with region masks;
saddle frame, blanket and load rigid on spine_02. Clips (upper body only — legs and trunk always come from the solver, critique M1):
idle (7 s loop), kneel_idle (6 s loop), head_down (1 s, ends grazing), head_up (1 s, ends alert).
"""
import sys, os, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *          # noqa: F401,F403

T0 = time.time()
SHEETS = sys.argv[sys.argv.index('--sheets') + 1] if '--sheets' in sys.argv else None
S = dict(girdle=[1.45, 1.60], elbow=1.12, knee=0.72, fetlock=0.25, split=-0.15, band=[1.10, 1.42], tailCut=-1.0, roll=1.1)
PADJ = 0.07
NECK = dict(zcut=0.42, y=1.5, z=0.72, w=0.85, ext=(0.82, 0.57), len=0.2)      # quadruped.js SPEC.camel neck / neckExt (V02)

mesh, P = load_raw('camel')
# ---- V02 baked: the crowd shader's neck stretch (q.yz += ext * len * nk), the head moving rigidly with it
nk = ssv(NECK['y'] - 0.12, NECK['y'] + NECK['w'], P[:, 1]) * (P[:, 2] >= NECK['zcut'])
P[:, 1] += NECK['ext'][0] * NECK['len'] * nk; P[:, 2] += NECK['ext'][1] * NECK['len'] * nk
set_positions(mesh, P)

legs, aLeg, aLegW, LEGID = leg_landmarks(P, S, PADJ)
x, y, z = P[:, 0], P[:, 1], P[:, 2]

# ---- landmarks above the legs, measured on the mesh
def centroid(mask):
    return P[mask].mean(0) if mask.any() else None
neckpts = []
for yy in (1.45, 1.70, 1.95, 2.20):
    c = centroid((y > yy - 0.06) & (y < yy + 0.06) & (z > NECK['zcut']) & (z < 1.25))
    neckpts.append(c)
headM = (y > 2.15) & (z > 0.80)
snout = P[headM][np.argmax(P[headM][:, 2])]                               # the muzzle tip
poll = centroid((y > 2.30) & (y < 2.45) & (z > 0.75) & (z < 1.05))       # the back of the skull
ears = []
for side in (1, -1):
    sel = (y > 2.45) & (np.sign(x - poll[0]) == side) & (z > 0.65) & (z < 1.10)
    tip = P[sel][np.argmax(P[sel][:, 1])] if sel.any() else None
    ears.append(tip)
tailM = z < S['tailCut'] + 0.02
tail_top = P[tailM][np.argmax(P[tailM][:, 1])]; tail_tip = P[tailM][np.argmin(P[tailM][:, 1])]

SIDE = ['l_front', 'r_front', 'l_hind', 'r_hind']
J = {}
hz, fz = (legs[2]['gz'] + legs[3]['gz']) / 2, (legs[0]['gz'] + legs[1]['gz']) / 2
J['root'] = ((0, 0, 0), (0, 0, -0.3), None, False)
J['hips'] = ((0, 1.62, hz), (0, 1.66, hz + 0.45), 'root', True)
J['spine_01'] = ((0, 1.66, hz + 0.45), (0, 1.68, 0.05), 'hips', True)
J['spine_02'] = ((0, 1.68, 0.05), (0, 1.62, fz), 'spine_01', True)
J['spine_03'] = ((0, 1.62, fz), (0, 1.45, 0.52), 'spine_02', True)
n0, n1, n2, n3 = [tuple(p) for p in neckpts]
J['neck_01'] = ((0, 1.40, 0.50), (n1[0], n1[1], n1[2]), 'spine_03', True)
J['neck_02'] = ((n1[0], n1[1], n1[2]), (n2[0], n2[1], n2[2]), 'neck_01', True)
J['neck_03'] = ((n2[0], n2[1], n2[2]), tuple(poll), 'neck_02', True)
J['head'] = (tuple(poll), tuple(snout), 'neck_03', True)
hinge = (poll[0] + (snout[0] - poll[0]) * 0.25, poll[1] - 0.10, poll[2] + (snout[2] - poll[2]) * 0.25)
J['jaw'] = (hinge, (snout[0], snout[1] - 0.10, snout[2] - 0.02), 'head', True)
for k, nm in enumerate(['ear_l', 'ear_r']):
    if ears[k] is not None:
        t = ears[k]; J[nm] = ((t[0] * 0.75 + poll[0] * 0.25, t[1] - 0.07, t[2]), tuple(t), 'head', True)
ty = np.linspace(tail_top[1], tail_tip[1], 5)
for k in range(4):
    zz = lambda yy: tail_top[2] + (tail_tip[2] - tail_top[2]) * (tail_top[1] - yy) / max(1e-6, tail_top[1] - tail_tip[1])
    J[f'tail_0{k + 1}'] = ((0, ty[k], zz(ty[k])), (0, ty[k + 1], zz(ty[k + 1])), 'hips' if k == 0 else f'tail_0{k}', True)
J['saddle'] = ((0, 2.13, -0.30), (0, 2.13, -0.10), 'spine_02', False)
for L, lg in enumerate(legs):
    n = SIDE[L]; par = 'spine_03' if lg['front'] else 'hips'
    Gp, Ep, Kp = (lg['x'], lg['gy'], lg['gz']), (lg['x'], lg['ey'], lg['ez']), (lg['x'], lg['ky'], lg['kz'])
    Fp, Pp = (lg['x'], lg['fy'], lg['fz']), (lg['px'], PADJ, lg['pz'])
    J[n + '_upper'] = (Gp, Ep, par, True); J[n + '_lower'] = (Ep, Kp, n + '_upper', True); J[n + '_cannon'] = (Kp, Fp, n + '_lower', True)
    J[n + '_foot'] = (Fp, Pp, n + '_cannon', True); J[n + '_foot_end'] = (Pp, (lg['px'], 0.0, lg['pz'] + 0.12), n + '_foot', True)
arm = build_armature('camel_rig', J)
DEFORM = [k for k, j in J.items() if j[3]]

# ---- weights
BODY = ['hips', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'neck_02', 'neck_03', 'head', 'jaw'] + [e for e in ('ear_l', 'ear_r') if e in J] + ['tail_01', 'tail_02', 'tail_03', 'tail_04']
Dm = np.stack([segdist(P, J[b][0], J[b][1]) for b in BODY], 1)
mask = np.ones_like(Dm, bool)
bi = {b: i for i, b in enumerate(BODY)}
neckish = (z > NECK['zcut']) & (y > 1.30)
for b in ('neck_01', 'neck_02', 'neck_03', 'head', 'jaw', 'ear_l', 'ear_r'):
    if b in bi: mask[:, bi[b]] = neckish
# the head line (poll -> snout): the jaw takes the muzzle below it, ahead of the hinge
hl = lambda zz: poll[1] + (snout[1] - poll[1]) * np.clip((zz - poll[2]) / (snout[2] - poll[2]), 0, 1)
jawM = (z > hinge[2]) & (y < hl(z) - 0.04) & (y > 2.0)
mask[:, bi['jaw']] = jawM
headish = (z > poll[2] - 0.08) & (y > 2.08)
for b in BODY:
    if b not in ('head', 'jaw', 'neck_03', 'ear_l', 'ear_r'): mask[headish, bi[b]] = False
mask[jawM, bi['head']] = True
for k in ('tail_01', 'tail_02', 'tail_03', 'tail_04'): mask[:, bi[k]] = tailM
for b in BODY:
    if not b.startswith('tail') and b != 'hips': mask[tailM, bi[b]] = False
earW = {}
for k, nm in enumerate(['ear_l', 'ear_r']):
    if nm not in J: continue
    base, tip = np.array(J[nm][0]), np.array(J[nm][1])
    near = np.linalg.norm(P - tip, axis=1) < 0.09
    w = np.clip((y - base[1]) / max(1e-3, tip[1] - base[1]), 0, 1) * near
    earW[nm] = w; mask[:, bi[nm]] = False
saddle = (y > 1.95) & (z > -0.95) & (z < 0.35)
Wb = np.where(mask, 1.0 / np.maximum(Dm, 0.02) ** 4, 0.0)
Wb[saddle] = 0; Wb[saddle, bi['spine_02']] = 1
Wb /= np.maximum(Wb.sum(1, keepdims=True), 1e-12)
for nm, w in earW.items():
    Wb *= (1 - w[:, None]); Wb[:, bi[nm]] += w
weights = []
for i in range(len(P)):
    top = np.argsort(-Wb[i])[:3]
    weights.append({BODY[k]: Wb[i, k] for k in top if Wb[i, k] > 1e-3})
for i in np.where(aLeg >= 0)[0]:
    L = aLeg[i]; lg = legs[L]; n = SIDE[L]; yy = P[i, 1]; w = aLegW[i]
    mE, mK, mF, mP = ss(lg['ey'] + 0.06, lg['ey'] - 0.08, yy), ss(lg['ky'] + 0.07, lg['ky'] - 0.07, yy), ss(lg['fy'] + 0.06, lg['fy'] - 0.06, yy), ss(PADJ + 0.03, PADJ - 0.03, yy)
    lw = {n + '_upper': 1 - mE, n + '_lower': mE * (1 - mK), n + '_cannon': mK * (1 - mF), n + '_foot': mF * (1 - mP), n + '_foot_end': mP}
    body = {k: v * (1 - w) for k, v in weights[i].items()} if w < 1 else {}
    if w < 1 and not body: body = {('spine_03' if lg['front'] else 'hips'): 1 - w}
    merged = dict(body)
    for k, v in lw.items(): merged[k] = merged.get(k, 0) + v * w
    weights[i] = merged
weights = [top4(wd) for wd in weights]
skin(mesh, arm, weights, DEFORM)
leak = sum(1 for i in np.where(aLeg >= 0)[0] for k in weights[i] if any(k.startswith(SIDE[o]) for o in range(4) if o != aLeg[i]))
maxinf = max(len(w) for w in weights)

# ---- clips (upper body; body-space deltas about the rest pivots)
po = Poser(arm, J)
NECKC = [('neck_01', 0.45), ('neck_02', 0.35), ('neck_03', 0.20)]
def upper(pitch=0.0, yaw=0.0, headP=0.0, headY=0.0, jawO=0.0, jawS=0.0, earL=(0, 0), earR=(0, 0), tail=(0, 0, 0, 0), tailLift=0.0, chest=0.0, roll=0.0):
    """pitch: + = head down (rig B's sign), spread 45/35/20 % down the neck; yaw: + = toward her left; head-on-neck pitch / yaw;
    jaw open / sideways chew; ears (back, out); tail: lateral swing per segment (+ = to her left); chest: breathing lift"""
    D = {}
    I = np.eye(4)
    # (no spine key: the legs hang from the trunk bones, which the solver's rig carries — they stay at rest; the breath lifts the neck)
    M = rotX(-chest, J['neck_01'][0][1], J['neck_01'][0][2])
    for b, sh in NECKC:
        h = J[b][0]; M = M @ rotX(-pitch * sh, h[1], h[2]) @ rotY(yaw * sh, h[0], h[2]) @ rotZ(roll * sh, h[0], h[1]); D[b] = M
    h = J['head'][0]; M = M @ rotX(-headP, h[1], h[2]) @ rotY(headY, h[0], h[2]); D['head'] = M
    h = J['jaw'][0]; D['jaw'] = M @ rotX(-jawO, h[1], h[2]) @ rotY(jawS, h[0], h[2])
    for nm, (bk, out) in (('ear_l', earL), ('ear_r', earR)):
        if nm in J: h = J[nm][0]; sgn = 1 if nm == 'ear_l' else -1; D[nm] = M @ rotX(bk, h[1], h[2]) @ rotZ(out * sgn, h[0], h[1])
    M = I
    for k in range(4):
        b = f'tail_0{k + 1}'; h = J[b][0]; M = M @ rotZ(tail[k], h[0], h[1]) @ (rotX(tailLift, h[1], h[2]) if k == 0 else I); D[b] = M
    return D
UPPER = ['neck_01', 'neck_02', 'neck_03', 'head', 'jaw'] + [e for e in ('ear_l', 'ear_r') if e in J] + ['tail_01', 'tail_02', 'tail_03', 'tail_04']
def pulse(t, t0, dur):                               # 0 → 1 → 0 bump inside [t0, t0 + dur]
    u = (t - t0) / dur
    return math.sin(math.pi * u) ** 2 if 0 <= u <= 1 else 0.0
def env(t, a, b, r=0.4):                             # 1 inside [a, b] with r-second ramps
    return ss(a - r, a, t) * (1 - ss(b, b + r, t))

def author(name, frames, fn, bones=UPPER, loop=True):
    act = new_action(arm, name)
    for fr in range(frames + 1):
        t = fr / FPS; ph = fr / frames
        po.reset(); po.apply(fn(t, ph)); po.key(bones, fr + 1)
    finish_action(arm, act)
    return act

def idle(t, ph):
    br = math.sin(TAU * 2 * ph)                                          # two breaths a loop
    turn = env(t, 2.2, 3.6, 0.9) * 0.32                                  # one slow look to her left
    chew = env(t, 0.4, 2.0, 0.3) + env(t, 4.6, 6.4, 0.3)
    cj = math.sin(TAU * 1.4 * t)
    sw = math.sin(TAU * 2 * ph)                                          # two lazy swishes
    tl = [0.10 * math.sin(TAU * 2 * ph - 0.5 * k) * (0.6 + 0.25 * k) for k in range(4)]
    return upper(pitch=0.02 * math.sin(TAU * ph) + 0.015 * br, yaw=turn, headY=turn * 0.4, headP=-0.03 * turn,
                 jawO=chew * (0.025 + 0.02 * max(0, cj)), jawS=chew * 0.035 * cj,
                 earL=(0.45 * pulse(t, 1.1, 0.35) + 0.25 * pulse(t, 5.0, 0.3), 0.1 * pulse(t, 1.1, 0.35)),
                 earR=(0.4 * pulse(t, 5.3, 0.35), 0.12 * pulse(t, 3.0, 0.5)),
                 tail=tl, tailLift=0.03 * (0.5 + 0.5 * sw), chest=0.012 * br)
def kneel_idle(t, ph):
    br = math.sin(TAU * 2 * ph)
    look = 0.22 * math.sin(TAU * ph) * env(t, 0.8, 5.2, 1.0)
    cj = math.sin(TAU * 8 * ph)                                          # (8 chews a loop: seamless)
    return upper(pitch=0.18 + 0.03 * math.sin(TAU * ph + 1.0) + 0.012 * br, yaw=look, headP=-0.12, headY=look * 0.5,
                 jawO=0.02 + 0.02 * max(0, cj), jawS=0.04 * cj,
                 earL=(0.2 + 0.4 * pulse(t, 2.0, 0.35), 0.15), earR=(0.2 + 0.35 * pulse(t, 4.4, 0.35), 0.15),
                 tail=[0.04 * math.sin(TAU * ph - 0.4 * k) for k in range(4)], tailLift=-0.05, chest=0.016 * br)
def head_down(t, ph):
    k = ss(0, 0.8, t)                                                     # down by 0.8 s, the lips nibble at the bottom
    nib = ss(0.65, 0.8, t) * math.sin(TAU * 4 * max(0, t - 0.65))
    return upper(pitch=0.95 * k, headP=0.25 * k, jawO=0.03 * max(0, nib), jawS=0.02 * nib, earL=(0.15 * k, 0.1 * k), earR=(0.15 * k, 0.1 * k),
                 tail=[0, 0, 0, 0])
def head_up(t, ph):
    k = ss(0, 0.6, t)
    return upper(pitch=-0.30 * k, headP=-0.20 * k + 0.05 * pulse(t, 0.55, 0.45), earL=(-0.25 * k, -0.05 * k), earR=(-0.25 * k, -0.05 * k),
                 tail=[0, 0, 0, 0], tailLift=0.05 * k)
acts = [author('idle', 210, idle), author('kneel_idle', 180, kneel_idle), author('head_down', 30, head_down, loop=False), author('head_up', 30, head_up, loop=False)]

# ---- checks written next to the GLB (check_quad.cjs reads the built model; these are the Blender-side numbers)
def loop_seam(act):
    try: curves = act.fcurves
    except AttributeError: curves = [fc for layer in act.layers for st in layer.strips for cb in st.channelbags for fc in cb.fcurves]
    return max((abs(fc.keyframe_points[0].co[1] - fc.keyframe_points[-1].co[1]) for fc in curves), default=0)
seams = {a.name: round(loop_seam(a), 6) for a in acts if a.name in ('idle', 'kneel_idle')}
if SHEETS:
    os.makedirs(SHEETS, exist_ok=True)
    snap(arm, mesh, acts[0], [1, 40, 70, 100, 150, 200], os.path.join(SHEETS, 'camel_idle_side.png'))
    snap(arm, mesh, acts[0], [1, 70, 100], os.path.join(SHEETS, 'camel_idle_front.png'), view='front')
    snap(arm, mesh, acts[2], [1, 10, 20, 31], os.path.join(SHEETS, 'camel_head_down.png'))
    snap(arm, mesh, acts[3], [1, 10, 20, 31], os.path.join(SHEETS, 'camel_head_up.png'))
out = os.path.join(OUT, 'camel_rigged.glb')
export(arm, mesh, out)
report(os.path.join(OUT, 'camel_rigged.json'), dict(
    bones_total=len(J), bones_deform=len(DEFORM), bones=list(J.keys()), verts=len(P), leg_verts=int((aLeg >= 0).sum()), leg_leak_verts=leak,
    max_influences=maxinf, ears=[e is not None for e in ears], clips={a.name: a.frame_range[1] - a.frame_range[0] for a in acts}, loop_seams=seams,
    landmarks=dict(poll=[round(v, 3) for v in poll], snout=[round(v, 3) for v in snout], neck=[[round(v, 3) for v in p] for p in neckpts],
                   tail=[[round(v, 3) for v in tail_top], [round(v, 3) for v in tail_tip]], ears=[[round(v, 3) for v in e] if e is not None else None for e in ears]),
    legs=[{k: (round(v, 3) if isinstance(v, float) else v) for k, v in lg.items()} for lg in legs],
    bytes=os.path.getsize(out), seconds=round(time.time() - T0, 1)))
