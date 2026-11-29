"""P6-ANIMALS — shared helpers for the scripted Blender rigs (rig_camel.py, rig_wolf.py).

Run with an external Blender-as-a-module venv (not a repo dependency):
    python3.13 -m venv venv-bpy && venv-bpy/bin/pip install bpy==5.3.0
    venv-bpy/bin/python -I game/tools/blender/rig_camel.py      (writes game/assets-src/animals/camel_rigged.glb + .json)
Toolchain record (H5): docs/briefs/ANIMALS-ANIMATION-SPEC.md, "Toolchain".

Body space = the game's: metres, x = the animal's left, y up, z forward (facing +Z), feet on y = 0, centred on x/z — the same
normalisation tools/assets.mjs gives a static model (fit axis/metres, yaw, centre, ground). Blender space = (x, -z, y).
Every pose is written as a body-space 4x4 delta per bone (posed = delta @ rest); a clip keys ONLY the bones it moves (critique M7):
a bone a clip does not key keeps what the game's runtime writes (the solver's legs and trunk, the look, the spring chain).
Export: one glTF animation per NLA track, export_anim_slide_to_zero (the first key at t = 0, Nit 1), no materials (the texture
comes from the raw source in tools/assets.mjs), no .blend (M11).
"""
import bpy, numpy as np, math, json, os, time
from mathutils import Matrix, Vector

FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.normpath(os.path.join(HERE, '..', '..'))
RAW = os.path.join(GAME, '.cache', 'raw')
OUT = os.path.join(GAME, 'assets-src', 'animals')
SRC = json.load(open(os.path.join(GAME, 'assets.sources.json')))

ss = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, (x - e0) / (e1 - e0))))
ssv = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0.0, 1.0))
clamp = lambda x, a, b: max(a, min(b, x))
TAU = 2 * math.pi

Cb = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)      # body -> Blender
Cbi = np.linalg.inv(Cb)
def b2bl(p): return Vector((p[0], -p[2], p[1]))


def load_raw(model_id):
    """import the raw source of `model_id` (the file tools/assets.mjs caches) and normalise it to body space exactly as the
    pipeline does for a static model: fit.meters along fit.axis (glTF axes, before yaw), centred on x/z, on y = 0, turned by yaw.
    Returns (mesh object with transforms applied, P body-space vertex array)."""
    m = SRC['models'][model_id]
    path = os.path.join(RAW, model_id + '.glb')
    if not os.path.exists(path):
        raise SystemExit(f'missing {path}: run `node tools/assets.mjs {model_id}` once (it downloads the raw source)')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    assert len(meshes) == 1, 'one mesh expected'
    ob = meshes[0]
    for o in list(bpy.context.scene.objects):                      # keep only the mesh (importer empties go)
        if o is not ob: bpy.data.objects.remove(o, do_unlink=True)
    co = np.array([v.co[:] for v in ob.data.vertices]); W = np.array(ob.matrix_world)
    Pw = (np.c_[co, np.ones(len(co))] @ W.T)[:, :3]
    g = np.c_[Pw[:, 0], Pw[:, 2], -Pw[:, 1]]                          # Blender world -> glTF
    mn, mx = g.min(0), g.max(0)
    fit = m.get('fit', {'axis': 'max', 'meters': 1})
    ext = mx - mn
    dim = ext.max() if fit['axis'] == 'max' else ext['xyz'.index(fit['axis'])]
    s = fit['meters'] / dim
    off = np.array([-(mn[0] + mx[0]) / 2 * s, -mn[1] * s, -(mn[2] + mx[2]) / 2 * s])
    yaw = m.get('yaw', 0.0); c, si = math.cos(yaw), math.sin(yaw)
    # glTF -> body: Ry(yaw) (s g + off); as a Blender-space matrix applied to the object's world matrix
    Ry = np.array([[c, 0, si, 0], [0, 1, 0, 0], [-si, 0, c, 0], [0, 0, 0, 1]])
    Sg = np.diag([s, s, s, 1.0]); Sg[:3, 3] = off
    Cg = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)  # Blender -> glTF
    M = Cb @ Ry @ Sg @ Cg                                             # Blender world -> body -> Blender
    ob.matrix_world = Matrix(M.tolist()) @ ob.matrix_world
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)   # (custom normals turn with it)
    ob.name = model_id
    P = np.array([[v.co.x, v.co.z, -v.co.y] for v in ob.data.vertices])
    return ob, P


def set_positions(ob, P):
    for i, v in enumerate(ob.data.vertices): v.co = b2bl(P[i])
    ob.data.update()


def leg_landmarks(P, S, padj=0.07):
    """quadruped.js rigOf(), the same bands: per leg the column centres at the girdle / elbow / knee / fetlock / pad heights, and the
    per-vertex leg id + girdle weight (aLeg / aLegW) — so the skinned legs bend exactly where rig B bends the crowd's"""
    legOf = lambda x, z: (0 if z > S['split'] else 2) + (0 if x > 0 else 1)
    LEGID = np.array([legOf(x, z) for x, z in zip(P[:, 0], P[:, 2])])
    def band(L, lo, hi):
        mk = (P[:, 1] >= lo) & (P[:, 1] < hi) & (P[:, 2] >= S['tailCut']) & (LEGID == L)
        return (float(P[mk, 0].mean()), float(P[mk, 2].mean())) if mk.any() else (0.2 if L % 2 == 0 else -0.2, 0.35 if L < 2 else -0.7)
    legs = []
    for L in range(4):
        front = L < 2; gy = S['girdle'][0 if front else 1]
        pad, fet, kn, el = band(L, 0, 0.08), band(L, S['fetlock'] - 0.06, S['fetlock'] + 0.06), band(L, S['knee'] - 0.07, S['knee'] + 0.07), band(L, S['elbow'] - 0.12, S['elbow'] - 0.02)
        legs.append(dict(front=front, x=el[0], gy=gy, gz=el[1] + (0.04 if front else -0.04), ey=S['elbow'], ez=el[1], ky=S['knee'], kz=kn[1], kx=kn[0],
                         fy=S['fetlock'], fz=fet[1], fx=fet[0], px=pad[0], pz=pad[1], py=padj))
    aLeg = np.full(len(P), -1); aLegW = np.zeros(len(P))
    for i, (x, y, z) in enumerate(P):
        if y >= S['band'][1] or z < S['tailCut']: continue
        L = LEGID[i]; lg = legs[L]
        if y < S['band'][0]: aLeg[i] = L; aLegW[i] = 1; continue
        dist = math.hypot((x - lg['x']) * 1.4, z - lg['ez']); w = (1 - ss(S['band'][0], S['band'][1], y)) * (1 - ss(0.18, 0.42, dist))
        if w > 0.002: aLeg[i] = L; aLegW[i] = w
    return legs, aLeg, aLegW, LEGID


def build_armature(name, J):
    """J: bone -> (head, tail, parent, deform), body space"""
    arm_data = bpy.data.armatures.new(name); arm = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (h, t, par, dfm) in J.items():
        eb = arm_data.edit_bones.new(n); eb.head = b2bl(h); eb.tail = b2bl(t); eb.use_deform = dfm
        d = (eb.tail - eb.head).normalized(); ax = Vector((1, 0, 0)).cross(d)
        if ax.length > 1e-4: eb.align_roll(ax)
    for n, (h, t, par, dfm) in J.items():
        if par: arm_data.edit_bones[n].parent = arm_data.edit_bones[par]; arm_data.edit_bones[n].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def skin(mesh, arm, weights, deform):
    """weights: per vertex {bone: w}; at most 4, normalised"""
    for n in deform: mesh.vertex_groups.new(name=n)
    for i, wd in enumerate(weights):
        for k, v in wd.items(): mesh.vertex_groups[k].add([i], float(v), 'REPLACE')
    mesh.parent = arm
    mod = mesh.modifiers.new('Armature', 'ARMATURE'); mod.object = arm


def top4(d):
    top = sorted(d.items(), key=lambda kv: -kv[1])[:4]; tot = sum(v for _, v in top) or 1
    return {k: v / tot for k, v in top if v / tot > 1e-3}


# ------------------------------------------------------------------ body-space transforms about points
def rotX(a, cy, cz):           # sagittal: + carries the part below the pivot forward (quadruped.js rot())
    c_, s_ = math.cos(a), math.sin(a); M = np.eye(4)
    M[1, 1], M[1, 2], M[2, 1], M[2, 2] = c_, s_, -s_, c_
    p = np.array([0, cy, cz]); M[:3, 3] = p - M[:3, :3] @ p; return M
def rotZ(a, cx, cy):           # roll / abduction in the (x, y) plane
    c_, s_ = math.cos(a), math.sin(a); M = np.eye(4); M[0, 0], M[0, 1], M[1, 0], M[1, 1] = c_, -s_, s_, c_
    p = np.array([cx, cy, 0]); M[:3, 3] = p - M[:3, :3] @ p; return M
def rotY(a, cx, cz):           # yaw about a vertical axis (+ turns toward +x, the animal's left)
    c_, s_ = math.cos(a), math.sin(a); M = np.eye(4); M[0, 0], M[0, 2], M[2, 0], M[2, 2] = c_, s_, -s_, c_
    p = np.array([cx, 0, cz]); M[:3, 3] = p - M[:3, :3] @ p; return M
def trans(x, y, z): M = np.eye(4); M[:3, 3] = (x, y, z); return M
def scaleAbout(sx, sy, sz, c):
    M = np.diag([sx, sy, sz, 1.0]); p = np.array(c, float); M[:3, 3] = p - M[:3, :3] @ p; return M


class Poser:
    """writes body-space deltas as pose-bone basis values and keys only the listed bones"""
    def __init__(self, arm, J):
        self.arm, self.J = arm, J
        self.pb = arm.pose.bones
        self.rest = {b.name: Matrix(b.bone.matrix_local) for b in self.pb}
        for b in self.pb: b.rotation_mode = 'QUATERNION'
        self.order = list(J.keys())                                   # parents first (J is written in that order)
    def apply(self, D):
        posed = {}
        for n in self.order:
            par = self.J[n][2]
            Dg = D.get(n)
            if Dg is None: Dg = D.get('@' + par) if par and ('@' + par) in D else None
            Mp = (Matrix((Cb @ Dg @ Cbi).tolist()) @ self.rest[n]) if Dg is not None else ((posed[par] @ self.rest[par].inverted() @ self.rest[n]) if par else self.rest[n])
            posed[n] = Mp
            basis = self.rest[n].inverted() @ (self.rest[par] @ posed[par].inverted() @ Mp if par else Mp)
            loc, rot, _ = basis.decompose()
            self.pb[n].location = loc; self.pb[n].rotation_quaternion = rot
        return posed
    def key(self, bones, frame, loc=False):
        for n in bones:
            self.pb[n].keyframe_insert('rotation_quaternion', frame=frame)
            if loc: self.pb[n].keyframe_insert('location', frame=frame)
    def reset(self):
        for b in self.pb: b.location = (0, 0, 0); b.rotation_quaternion = (1, 0, 0, 0)


def new_action(arm, name):
    act = bpy.data.actions.new(name); act.use_fake_user = True
    if not arm.animation_data: arm.animation_data_create()
    arm.animation_data.action = act
    return act


def finish_action(arm, act):
    """linear keys (one per frame already) and an NLA track named after the clip"""
    try:
        curves = act.fcurves
    except AttributeError:                                            # Blender 5 layered actions
        curves = [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]
    for fc in curves:
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'
    arm.animation_data.action = None
    tr = arm.animation_data.nla_tracks.new(); tr.name = act.name
    st = tr.strips.new(act.name, 1, act); st.name = act.name


def export(arm, mesh, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    arm.animation_data.action = None
    for tr in arm.animation_data.nla_tracks: tr.mute = False
    mesh.data.materials.clear()
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_anim_slide_to_zero=True, export_skins=True, export_yup=True,
                              export_force_sampling=True, export_frame_step=1, export_def_bones=False, export_materials='NONE',
                              export_texcoords=True, export_normals=True, export_morph=False, export_optimize_animation_size=True,
                              export_optimize_animation_keep_anim_armature=True)


def segdist(P, a, b):
    a, b = np.array(a, float), np.array(b, float); ab = b - a
    t = np.clip(((P - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
    return np.linalg.norm(P - (a[None, :] + t[:, None] * ab[None, :]), axis=1)


def report(path, data):
    json.dump(data, open(path, 'w'), indent=1, default=float)
    print(json.dumps({k: v for k, v in data.items() if k not in ('legs',)}, indent=1, default=float))


def snap(arm, mesh, act, frames, path, view="side", sc=60.0, W=200, H=190):
    """silhouette sheet of an action (numpy rasteriser, no GPU): side (forward to the left) or front view; near side darker"""
    import zlib, struct
    arm.animation_data.action = act
    for tr in arm.animation_data.nla_tracks: tr.mute = True
    dg = bpy.context.evaluated_depsgraph_get()
    tris = np.array([p.vertices[:] for p in mesh.data.polygons if len(p.vertices) == 3])
    img = np.full((H, W * len(frames)), 255, np.uint8)
    for j, fr in enumerate(frames):
        bpy.context.scene.frame_set(fr); dg.update(); ev = mesh.evaluated_get(dg); me = ev.to_mesh()
        V = np.array([v.co[:] for v in me.vertices]); ev.to_mesh_clear()
        if view == 'side': X = V[:, 1] * sc + W / 2 + j * W; depth = V[:, 0]
        else: X = -V[:, 0] * sc + W / 2 + j * W; depth = -V[:, 1]
        Y = H - 10 - V[:, 2] * sc
        for t in tris:
            xs, ys = X[t], Y[t]; x0, x1, y0, y1 = int(max(0, xs.min())), int(min(W * len(frames) - 1, xs.max() + 1)), int(max(0, ys.min())), int(min(H - 1, ys.max() + 1))
            if x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            (ax, bx_, cx), (ay, by, cy) = xs, ys
            den = (by - cy) * (ax - cx) + (cx - bx_) * (ay - cy)
            if abs(den) < 1e-9: continue
            l1 = ((by - cy) * (gx - cx) + (cx - bx_) * (gy - cy)) / den; l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den; l3 = 1 - l1 - l2
            ins = (l1 >= 0) & (l2 >= 0) & (l3 >= 0)
            shade = 70 if depth[t].mean() > 0 else 150
            sub = img[y0:y1 + 1, x0:x1 + 1]; sub[ins] = np.minimum(sub[ins], shade)
        img[H - 10, j * W:(j + 1) * W] = 0
    raw = b''.join(b'\x00' + img[r].tobytes() for r in range(img.shape[0]))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', img.shape[1], img.shape[0], 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    for tr in arm.animation_data.nla_tracks: tr.mute = False
    arm.animation_data.action = None
