/**
 * Authored trails for الفراسة.
 *   tracks.add({ id, points:[{x,z}], kind, fresh = 1, spacing, gaps: [[i0,i1]], hidden = false, reveal: metres })
 *     → { reveal(), hide(), setPing(on), progressOf(pos) → 0..1, distanceTo(pos) → m, end, remove() }
 * setPing controls off-screen reading-sense cues. The shape and visibility of the prints are independent.
 * Renders through decals.trail (one decal trail per continuous run between gaps), registers a `track` clue every ~12 m along
 * fresh trails, and — when `reveal` metres is given — shows prints by distance to the hero every tick (never by a timer):
 * radius = reveal · (firasa.amount > 0.5 ? 1 : 0.35).
 * Pure helper (unit tests): projectOnPolyline / buildPolyline.
 *
 * p2_opening (additive — tracks without these options behave exactly as before):
 *   add({ …, chunk: m })   the trail is drawn as pieces of ~`chunk` m (rounded to an even number of prints, so the left/right
 *                          pairing stays) — needed by erode(); each piece hides as a whole.
 *   add({ …, near: m })    the prints within `near` m of the hero are marked with small pooled gold glows while the eye is lit
 *                          (firasa.amount; the afterglow keeps them) — the eye brightens the NEAR prints only (EXCITEMENT §2).
 *   add({ …, gold: false }) while this track lives the eye gives no decal print any gold (tracks.update runs after firasa and sets
 *                          decals.setFirasa(0)) — Dhari's own steps stay plain; the near marks are the only gold.
 *   h.erode({ rate, from = length, to = 0, delay = 0 })   THE WIND: prints vanish from the far end. A front starts at arc `from` (m
 *                          along the trail) after `delay` s and moves back toward `to` at `rate` m/s (sim time); the prints between
 *                          the front and `from` are hidden piece by piece; the prints beyond `from` (a sheltered tail) stay.
 *   h.front · h.shelter    the hidden stretch is [front, shelter] (no erosion: front = shelter = length) · h.eroding
 *   h.frontPoint(out)      {x, z} at the front (where the sand streams over the prints) · h.pointAt(arc, out)
 *   h.stopErode()          the front stops where it is · h.pauseErode(on) holds it (a blocking dialogue) and lets it go on again
 *   h.restore(arc)         shows the hidden stretch again from `arc` on
 *                          (the trail found again in the lee of a dune: [front, arc] stays gone) and stops the erosion
 *   h.arcOf(pos) (m)       arc of the nearest trail point · h.prints → { n, xs, zs, arcs } (approximate print centres)
 */
import { Object3D } from 'three';

export const CLUE_SPACING = 12;
const _r = { t: 0, d: 0 };

/** Pure: arrays for a polyline. */
export function buildPolyline(points) {
  const n = points.length, xs = new Float32Array(n), zs = new Float32Array(n), cum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = points[i].x; zs[i] = points[i].z;
    if (i) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  return { xs, zs, cum, n, length: n ? cum[n - 1] : 0 };
}

/** Pure, allocation-free: nearest point of the polyline to (px, pz). Writes `out.t` (0..1 by arc length) and `out.d` (metres). */
export function projectOnPolyline(P, px, pz, out = _r) {
  const { xs, zs, cum, n, length } = P;
  if (n === 0) { out.t = 0; out.d = Infinity; return out; }
  let bd = Infinity, bs = 0;
  if (n === 1) { bd = Math.hypot(px - xs[0], pz - zs[0]); }
  for (let i = 0; i < n - 1; i++) {
    const ax = xs[i], az = zs[i], bx = xs[i + 1] - ax, bz = zs[i + 1] - az;
    const l2 = bx * bx + bz * bz;
    let u = l2 > 1e-9 ? ((px - ax) * bx + (pz - az) * bz) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const dx = px - ax - bx * u, dz = pz - az - bz * u, d2 = dx * dx + dz * dz;
    if (d2 < bd * bd || bd === Infinity) { bd = Math.sqrt(d2); bs = cum[i] + u * (cum[i + 1] - cum[i]); }
  }
  out.d = bd; out.t = length > 0 ? bs / length : 0;
  return out;
}

/** Pure: point at arc length `s` along the polyline → out {x, z} (clamped to the ends). */
export function pointAtArc(P, s, out = { x: 0, z: 0 }) {
  const { xs, zs, cum, n } = P;
  if (n === 0) { out.x = 0; out.z = 0; return out; }
  if (s <= 0 || n === 1) { out.x = xs[0]; out.z = zs[0]; return out; }
  for (let i = 1; i < n; i++) {
    if (cum[i] >= s) { const l = cum[i] - cum[i - 1], u = l > 1e-9 ? (s - cum[i - 1]) / l : 0; out.x = xs[i - 1] + (xs[i] - xs[i - 1]) * u; out.z = zs[i - 1] + (zs[i] - zs[i - 1]) * u; return out; }
  }
  out.x = xs[n - 1]; out.z = zs[n - 1]; return out;
}
/** Pure: the sub-polyline between arcs a and b (its ends interpolated) */
export function slicePolyline(P, a, b) {
  const out = [pointAtArc(P, a, { x: 0, z: 0 })];
  for (let i = 0; i < P.n; i++) if (P.cum[i] > a + 1e-6 && P.cum[i] < b - 1e-6) out.push({ x: P.xs[i], z: P.zs[i] });
  out.push(pointAtArc(P, b, { x: 0, z: 0 }));
  return out;
}
const PRINT_SPACING = { hero: 0.7, child: 0.5, camel: 1.1, wolf: 0.6 }, PRINT_OFF = { hero: 0.08, child: 0.05, camel: 0.28, wolf: 0.04 };
const NEAR_MARKS = 12, GOLD = 0xffc64a;
const _fp = { x: 0, z: 0 };

export function createTracks(G) {
  const list = [];
  let noGold = 0;                                           // live tracks with `gold: false`
  const T = {
    get all() { return list; },
    add(o) {
      const kind = o.kind || 'camel', fresh = o.fresh === undefined ? 1 : o.fresh, gaps = o.gaps || [];
      const pts = o.points, P = buildPolyline(pts);
      const inGap = i => gaps.some(g => i >= g[0] && i <= g[1]);
      const segs = []; let run = [];
      pts.forEach((p, i) => { if (inGap(i)) { if (run.length > 1) segs.push(run); run = []; } else run.push(p); });
      if (run.length > 1) segs.push(run);
      const opts = { fresh };
      if (o.spacing) opts.spacing = o.spacing;
      // p2_opening: a chunked trail (erode) is cut into pieces of an even number of prints; pieces[i] = { a, b, d } in arc metres
      const sp = o.spacing || PRINT_SPACING[kind] || 1, pieces = [];
      let decals;
      if (o.chunk > 0 && !gaps.length) {
        const step = Math.max(2, 2 * Math.round(o.chunk / sp / 2)) * sp;
        for (let a = 0; a < P.length - 0.05; a += step) {
          const b = Math.min(P.length, a + step), sub = slicePolyline(P, a, b - (b < P.length ? 0.02 : 0));
          pieces.push({ a, b, d: G.world.decals.trail(sub, kind, opts), shown: true });
        }
        decals = pieces.map(q => q.d);
      } else decals = segs.map(s => G.world.decals.trail(s, kind, opts));
      let hidden = !!o.hidden;
      const setVisible = b => decals.forEach(d => d.setVisible && d.setVisible(b));
      setVisible(!hidden);

      // firasa clues along the fresh, printed parts
      const clues = [];
      if (fresh > 0 && G.sys.firasa) {
        let n = 0;
        for (const s of segs) {
          let acc = CLUE_SPACING * 0.5;
          for (let i = 0; i < s.length - 1; i++) {
            const a = s[i], b = s[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
            while (acc <= l && l > 0) {
              const u = acc / l;
              const c = G.sys.firasa.addClue({ id: `${o.id}#${n++}`, at: { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u }, type: 'track', radius: 30, group: o.id });
              c._arc = projectOnPolyline(P, a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, _r).t * P.length;
              clues.push(c);
              acc += CLUE_SPACING;
            }
            acc -= l;
          }
        }
      }
      // p2_opening: approximate print centres (the decal trail's own layout without its 2–4 cm jitter) for the near marks
      const off = PRINT_OFF[kind] || 0.1, pr = { n: 0, xs: null, zs: null, arcs: null };
      if (o.near > 0) {
        const xs = [], zs = [], arcs = [], runs = pieces.length ? pieces.map(q => [q.a, q.b - (q.b < P.length ? 0.02 : 0)]) : [[0, P.length]];
        for (const [ra, rb] of runs) {
          let side = 1;
          for (let s2 = ra; s2 <= rb + 1e-6; s2 += sp) {
            const q = pointAtArc(P, s2, { x: 0, z: 0 }), q2 = pointAtArc(P, Math.min(P.length, s2 + 0.3), { x: 0, z: 0 }), q0 = pointAtArc(P, Math.max(0, s2 - 0.3), { x: 0, z: 0 });
            const dx = q2.x - q0.x, dz = q2.z - q0.z, l = Math.hypot(dx, dz) || 1;
            xs.push(q.x + dz / l * off * side); zs.push(q.z - dx / l * off * side); arcs.push(s2); side = -side;
          }
        }
        pr.n = xs.length; pr.xs = Float32Array.from(xs); pr.zs = Float32Array.from(zs); pr.arcs = Float32Array.from(arcs);
      }
      const marks = [];
      if (o.near > 0 && G.world.props && G.world.props.glow) {
        for (let i = 0; i < NEAR_MARKS; i++) {                // a glow rides an anchor the track moves (props.glow keeps its own mesh)
          const anchor = new Object3D(); anchor.position.set(pts[0].x, -100, pts[0].z); G.scene.add(anchor);
          const g = G.world.props.glow(anchor, { color: GOLD, size: kind === 'wolf' ? 0.3 : 0.42, pulse: true });
          g.set(0); marks.push({ g, anchor, a: 0 });
        }
      }
      // erosion state: the hidden stretch [hA, hB]; nothing hidden while hA = hB = length
      const er = { on: false, paused: false, rate: 0, to: 0, delay: 0, hA: P.length, hB: P.length };
      let removed = false;
      const refresh = () => {
        for (const q of pieces) {
          const show = !hidden && !(q.a < er.hB - 1e-6 && q.b > er.hA + 1e-6);
          if (show !== q.shown) { q.shown = show; if (q.d.setVisible) q.d.setVisible(show); }
        }
        for (let i = clues.length - 1; i >= 0; i--) { const c = clues[i]; if (c._arc > er.hA && c._arc < er.hB) { c.remove(); clues.splice(i, 1); } }
      };
      const h = {
        id: o.id, points: pts, kind, end: pts[pts.length - 1], length: P.length,
        setPing(on) { for (const c of clues) c.clue.ping = on; },
        get hidden() { return hidden; },
        reveal() { hidden = false; setVisible(true); if (pieces.length) { for (const q of pieces) q.shown = true; refresh(); } },
        hide() { hidden = true; setVisible(false); for (const q of pieces) q.shown = false; },
        progressOf(pos) { return projectOnPolyline(P, pos.x, pos.z, _r).t; },
        distanceTo(pos) { return projectOnPolyline(P, pos.x, pos.z, _r).d; },
        arcOf(pos) { return projectOnPolyline(P, pos.x, pos.z, _r).t * P.length; },
        pointAt(arc, out = { x: 0, z: 0 }) { return pointAtArc(P, arc, out); },
        get prints() { return pr; },
        /** tests (O-04): the near marks lit now → [{ x, z, a }] (a fresh array) */
        get nearLit() { return marks.filter(m => m.a > 0.01).map(m => ({ x: m.anchor.position.x, z: m.anchor.position.z, a: m.a })); },
        /** tests (O-04): the pieces of a chunked trail → [{ a, b, shown }] (arc metres) */
        get pieces() { return pieces.map(q => ({ a: q.a, b: q.b, shown: q.shown })); },
        // ---- the wind (p2_opening)
        erode({ rate = 1, from = P.length, to = 0, delay = 0 } = {}) {
          er.on = true; er.rate = rate; er.to = Math.max(0, to); er.delay = delay; er.hA = er.hB = Math.min(P.length, from);
        },
        get eroding() { return er.on; },
        get front() { return er.hA; },
        get shelter() { return er.hB; },
        frontPoint(out = _fp) { return pointAtArc(P, er.hA, out); },
        stopErode() { er.on = false; },
        pauseErode(on) { er.paused = !!on; },
        restore(arc) { er.on = false; er.hB = Math.max(er.hA, Math.min(er.hB, arc)); refresh(); },
        remove() {
          if (removed) return; removed = true;
          for (const d of decals) d.remove && d.remove();
          for (const c of clues) c.remove();
          for (const m of marks) { m.g.remove(); G.scene.remove(m.anchor); }
          clues.length = 0; decals.length = 0; marks.length = 0; pieces.length = 0;
          if (o.gold === false) noGold--;
          const i = list.indexOf(h); if (i >= 0) list.splice(i, 1);
        },
        _reveal: o.reveal > 0 ? o.reveal : 0, _decals: decals,
        /** per tick (tracks.update): advance the front, place the near marks */
        _tick(dt, pl, fa) {
          if (er.on && !er.paused) {
            if (er.delay > 0) er.delay -= dt;
            else { const nA = Math.max(er.to, er.hA - er.rate * dt); if (nA !== er.hA) { er.hA = nA; refresh(); } if (nA <= er.to) er.on = false; }
          }
          if (!marks.length) return;
          const r = o.near, lit = !hidden && fa > 0.02;
          let k = 0;
          if (lit) {
            // the prints ahead of him first (on the trail: arc from 1.5 m behind on), then any other print within reach
            const onT = projectOnPolyline(P, pl.pos.x, pl.pos.z, _r).d < 3, sA = _r.t * P.length - 1.5;
            for (let pass = 0; pass < 2; pass++) for (let i = 0; i < pr.n && k < marks.length; i++) {
              const a = pr.arcs[i]; if (a > er.hA && a < er.hB) continue;
              if (onT && (pass === 0 ? a < sA : a >= sA)) continue; else if (!onT && pass === 1) continue;
              const d = Math.hypot(pr.xs[i] - pl.pos.x, pr.zs[i] - pl.pos.z); if (d > r) continue;
              const m = marks[k++], x = pr.xs[i], z = pr.zs[i];
              m.anchor.position.set(x, G.world.terrain.heightAt(x, z) + 0.07, z);
              m.a = fa * Math.min(1, 1.6 * (1 - d / r)); m.g.set(m.a);
            }
          }
          for (; k < marks.length; k++) { marks[k].a = 0; marks[k].g.set(0); }
        },
      };
      if (o.gold === false) noGold++;
      if (pieces.length) refresh();
      list.push(h);
      const sc = G.scope;
      if (sc && sc !== G.rootScope && sc !== G.levelScope && !sc.closed) sc.own(h);
      return h;
    },
    clear() { for (let i = list.length - 1; i >= 0; i--) list[i].remove(); },
    onLevelUnload() { T.clear(); },
    update(dt = 0) {
      if (!list.length) return;
      const pl = G.actors.player, fa = G.sys.firasa ? G.sys.firasa.amount : 0;
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        h._tick(dt, pl, fa);
        if (!h._reveal || h.hidden) continue;
        const r = h._reveal * (fa > 0.5 ? 1 : 0.35);
        for (let k = 0; k < h._decals.length; k++) { const d = h._decals[k]; if (d.setReveal) d.setReveal(pl.pos, r); }
      }
      if (noGold > 0) G.world.decals.setFirasa(0);          // after firasa.update (ORDER 42 < 52): no gold on any print
    },
  };
  return T;
}
