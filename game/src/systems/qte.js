/**
 * Close quarters (p2_combat): G.sys.combat.qte({ at, window = 0.5, tries = 2, label = 'combat.qte.stab', delay = [0.35, 0.8] }) → Promise<bool>
 * (see combat.js header). p6_motion: moved out of combat.js so it rides in the chunks of the chapters that grapple (ch1, ch3 — each
 * installs it in setup: G.sys.combat.installQte(createQte)) instead of the boot; the state stays in combat.js (ownsButton, beat end).
 */
/** env: { ui, QS: { state } (shared with combat.js), ev(name, payload), fightOf() → the fight | null } */
export function createQte(G, { ui, QS, ev, fightOf }) {
  return function qte({ at = null, window = 0.5, tries = 2, label = 'combat.qte.stab', delay = [0.35, 0.8] } = {}, sc = G.scope) {
    const Q = QS.state = { at, window, tries, left: tries, label, phase: 'wait', t: 0, wait: delay[0] + G.rng.next() * (delay[1] - delay[0]), ok: false, result: null, fails: 0 };
    const prevMode = ui.mode;
    ui.qte = Q; ui.mode = ui.mode || 'qte'; ui.strike = label;
    const done = sc.task(dt => {
      if (Q.result !== null) return Q.result;
      const pressed = G.state.mode === 'play' && (G.input.pressed('strike') || G.sys.interact.pressed);
      Q.t += dt;
      if (Q.phase === 'wait') {
        if (pressed) { Q.fails++; Q.left--; ev('combat:qte', { ok: false, early: true }); Q.t = 0; Q.wait = 0.45 + G.rng.next() * 0.4; if (Q.left <= 0) Q.result = false; return undefined; }
        if (Q.t >= Q.wait) { Q.phase = 'glint'; Q.t = 0; ev('combat:qte', { glint: true }); }
      } else if (Q.phase === 'glint') {
        if (pressed) { Q.ok = true; Q.result = true; ev('combat:qte', { ok: true }); return undefined; }
        if (Q.t >= Q.window) { Q.fails++; Q.left--; ev('combat:qte', { ok: false }); Q.phase = 'wait'; Q.t = 0; Q.wait = 0.45 + G.rng.next() * 0.35; if (Q.left <= 0) Q.result = false; }
      }
      return undefined;
    });
    // the button goes back to what owns it NOW (a fight's «اضرب» or nothing), whatever ui.mode says: an abort's teardown may have
    // nulled ui.mode before this runs (a microtask), and a stale verb would keep touch.js sending 'strike' instead of 'interact'
    const clear = () => { if (QS.state === Q) { QS.state = null; ui.qte = null; if (ui.mode === 'qte') ui.mode = null; ui.strike = fightOf() ? 'combat.btn.strike' : null; } };
    done.then(clear, clear);
    return done;
  };
}
