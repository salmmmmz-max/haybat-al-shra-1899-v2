/**
 * Stage — the game is always laid out in LANDSCAPE. On a touch device held in portrait (e.g. iPhone rotation lock) the
 * #stage element is sized as landscape and rotated 90°, so the player just holds the phone sideways.
 *   G.stage.w, G.stage.h      stage size in CSS px (w ≥ h on touch devices)
 *   G.stage.rotated           true while the stage is drawn rotated
 *   G.stage.toLocal(clientX, clientY, out) → out {x, y}   viewport → stage coordinates
 *   G.stage.delta(dx, dy, out) → out {x, y}               viewport delta → stage delta
 * CSS variables on #stage: --sw, --sh (px) and --sa-t/-r/-b/-l (safe-area insets mapped to the stage's orientation).
 * Emits 'resize' { w, h, rotated }. p4_stable PF-18: resize events are coalesced to one layout per frame, and a layout at an unchanged
 * size (the iOS toolbar sliding) calls neither renderer.setSize nor 'resize' — an orientation change always does (the insets move).
 */
export function createStage(G) {
  const el = document.getElementById('stage') || document.body;
  const touch = (navigator.maxTouchPoints || 0) > 0 && !(G.opts && G.opts.noRotate);
  const S = {
    el, w: 1, h: 1, rotated: false,
    toLocal(cx, cy, out) { if (S.rotated) { out.x = cy; out.y = S.h - cx; } else { out.x = cx; out.y = cy; } return out; },
    delta(dx, dy, out) { if (S.rotated) { out.x = dy; out.y = -dx; } else { out.x = dx; out.y = dy; } return out; },
    layout,
  };
  let laidOut = false, pending = 0;
  function layout() {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.round(vv ? vv.width : window.innerWidth)), vh = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    const rot = touch && vh > vw * 1.05;
    if (laidOut && rot === S.rotated && S.w === (rot ? vh : vw) && S.h === (rot ? vw : vh)) return;   // p4_stable PF-18: same size (the iOS bar moving): nothing to do
    laidOut = true;
    S.rotated = rot; S.w = rot ? vh : vw; S.h = rot ? vw : vh;
    if (el.classList) {
      el.classList.toggle('rot', rot);
      el.style.width = S.w + 'px'; el.style.height = S.h + 'px';
      el.style.setProperty('--sw', S.w + 'px'); el.style.setProperty('--sh', S.h + 'px');
    }
    G.renderer.setSize(S.w, S.h, false);
    G.camera.aspect = S.w / S.h; G.camera.updateProjectionMatrix();
    if (G.quality) G.quality.applyPixelRatio();
    G.events.emit('resize', { w: S.w, h: S.h, rotated: rot });
  }
  // p4_stable PF-18: a burst of resize events (the iOS bar, a rotation) costs one layout, at the next frame
  const later = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; layout(); }); };
  window.addEventListener('resize', later);
  // p5_smooth fix: a turn at an unchanged size (landscape ↔ the other landscape) moves the safe-area insets — and with them the buttons
  // the HUD measured (S3 caches their rects): lay out and emit 'resize' all the same
  window.addEventListener('orientationchange', () => setTimeout(() => { laidOut = false; later(); }, 150));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', later);
  return S;
}
