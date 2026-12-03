/** Still frames for capture_duel.cjs --grips. Rectangles are pinned to the original
 * 028479e phone camera in CSS pixels; both builds use the exact same field of view. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const fixtures = {
  duel: [
    { tick: 90, role: 'dhari', xy: [390, 231], title: 'ضاري في وقفة الاستعداد' },
    { tick: 156, role: 'opponent', xy: [354, 193], title: 'عقيد الغزو يستعدّ للضربة' },
    { tick: 204, role: 'dhari', xy: [436, 195], title: 'ضاري يردّ الضربة' },
  ],
  guard: [
    { tick: 139, role: 'dhari', xy: [379, 216], title: 'ضاري يرفع السيف للصدّ' },
  ],
  wadi: [
    { tick: 510, role: 'opponent', xy: [346, 188], title: 'رجل من الغزو في الشعيب' },
  ],
};

async function capture(page, scene, outputDir) {
  const ticks = [];
  for (const { tick, role, xy, title } of fixtures[scene]) {
    const sample = await page.evaluate(async ({ tick, role }) => {
      const G = window.__G;
      const state = window.duelReview;
      while (state.tick < tick) await state.frame(false);
      G.renderer.render(G.scene, G.camera);
      const foe = G.sys.combat.active.foes[0];
      const combatPlayer = G.sys.combat.player;
      const subject = role === 'dhari' ? G.actors.player : foe;
      const actor = subject.actor;
      return {
        tick,
        state: role === 'dhari' ? combatPlayer.state : foe.state,
        pose: actor.clip,
        overlay: actor.overlayClip,
        actor: role === 'dhari' ? 'dhari' : foe.id,
        camera: G.camera.position.toArray(),
        orientation: G.camera.quaternion.toArray(),
        fov: G.camera.fov,
      };
    }, { tick, role });
    const id = String(tick).padStart(4, '0');
    await page.screenshot({ path: path.join(outputDir, 'normal-' + id + '.png') });
    const source = [...xy, 44, 34];
    const data = await page.evaluate(([x, y, width, height]) => {
      const G = window.__G;
      const renderer = G.renderer;
      const nativeRatio = renderer.getPixelRatio();
      const scale = 4;
      try {
        renderer.setPixelRatio(scale);
        renderer.render(G.scene, G.camera);
        if (G.canvas.width !== 844 * scale || G.canvas.height !== 390 * scale)
          throw Error('Unexpected full-scene framebuffer size');
        const crop = document.createElement('canvas');
        crop.width = width * scale;
        crop.height = height * scale;
        crop.getContext('2d').drawImage(G.canvas, x * scale, y * scale, crop.width, crop.height, 0, 0, crop.width, crop.height);
        return crop.toDataURL('image/png').split(',')[1];
      } finally {
        renderer.setPixelRatio(nativeRatio);
      }
    }, source);
    fs.writeFileSync(path.join(outputDir, role + '-' + id + '.png'), Buffer.from(data, 'base64'));
    ticks.push({ ...sample, title, role, source });
  }
  fs.writeFileSync(path.join(outputDir, 'hands.json'), JSON.stringify({ scene, seed: 71, viewport: [844, 390], detailScale: 4, ticks }, null, 2));
}

module.exports = { capture };
