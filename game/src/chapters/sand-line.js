import * as THREE from 'three';
import { addStory } from '../content/story.ar.js';
import strings from '../content/sand-line.ar.js';
import { outsideOnSand, ringWinner, SAND_RADIUS, SAND_TARGET, createSandTactics } from '../systems/sand-line-rules.js';
import { h } from '../ui/dom.js';

const PARTNER = 'sand-line-partner';
const LEAVE = { key: 'ring.leave', value: 'exit' };

// One conforming strip. Its dark groove and raised, pale lip share one material and draw.
function markRing(G, centre) {
  const points = [], colors = [], indices = [], segments = 80;
  const radii = [SAND_RADIUS - .19, SAND_RADIUS - .13, SAND_RADIUS - .055, SAND_RADIUS];
  const tones = [0x956d42, 0x67492f, 0xe3bc81, 0xb99461].map(c => new THREE.Color(c));
  for (let i = 0; i < segments; i++) {
    const a = i * Math.PI * 2 / segments;
    for (let j = 0; j < radii.length; j++) {
      const x = centre.x + Math.sin(a) * radii[j], z = centre.z + Math.cos(a) * radii[j];
      points.push(x, G.world.terrain.heightAt(x, z) + (j === 2 ? .035 : .02), z);
      colors.push(tones[j].r, tones[j].g, tones[j].b);
      if (j === radii.length - 1) continue;
      const here = i * 4 + j, next = ((i + 1) % segments) * 4 + j;
      indices.push(here, here + 1, next, next, here + 1, next + 1);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices); geom.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  G.shade.patch(mat);
  const mark = new THREE.Mesh(geom, mat); mark.name = 'sand-line-groove'; G.scene.add(mark);
  return () => { G.scene.remove(mark); geom.dispose(); mat.dispose(); };
}

function feetOf(actor) {
  return ['Left', 'Right'].map(side => ({
    ankle: actor.root.getObjectByName(side + 'Foot'), toe: actor.root.getObjectByName(side + 'ToeBase'),
    a: new THREE.Vector3(), t: new THREE.Vector3(), outside: false, entered: -1,
  }));
}

function lineCheck(feet, centre, terrain, tick) {
  for (const foot of feet) {
    foot.ankle.getWorldPosition(foot.a); foot.toe.getWorldPosition(foot.t);
    const out = outsideOnSand(foot.a, foot.t, centre, terrain.heightAt);
    if (out && !foot.outside) foot.entered = tick;
    foot.outside = out;
  }
  return feet[0].outside && feet[1].outside;
}

/** Friendly match shared by the live camp and the isolated combat practice.
 * The score belongs to this outing. Closing a beat cleans up the cast and the line. */
export async function runSandLine(G, d, centre) {
  addStory(strings);
  const { player, raiders, cam } = G.actors, C = G.sys.combat;
  const score = { winner: 'exit', player: 0, opponent: 0 };
  const first = await d.choice('ring.intro', [{ key: 'ring.start', value: 'start' }, LEAVE]);
  if (first === 'exit') return score;
  for (;;) {
    d.objective('ring.loading', { mark: 'never', hints: [] });
    await d.wrap(Promise.all(['leader', 'sword'].map(id => G.assets.loadModel(id, true))));
    d.objectiveDone();
    if (G.assets.model('leader') && G.assets.model('sword')) break;
    if (await d.choice('ring.missing', [{ key: 'ring.again', value: 'retry' }, LEAVE]) === 'exit') return score;
  }

  if (player.mounted) await d.wrap(player.dismount());
  const start = { x: player.pos.x, z: player.pos.z, yaw: player.yaw, item: player.item, cameraYaw: cam.yaw };
  let clearMark = markRing(G, centre);
  let fight, partner, pointStatus, closed = false, holdingPoint = false;
  function releasePoint() {
    if (!holdingPoint) return;
    pointStatus?.remove(); pointStatus = null;
    holdingPoint = false; G.input.unlock('sand-line-point');
    if (G.state.mode === 'dialogue') G.setMode('play');
  }
  function clearRound() {
    if (fight && C.active === fight) fight.end();
    fight = null;
    if (partner) { partner.remove(); partner = null; }
  }
  function finish() {
    if (closed) return;
    closed = true; releasePoint(); clearRound(); clearMark(); clearMark = null; d.objectiveDone();
    player.teleport(start.x, start.z, start.yaw); player.equip(start.item);
    cam.yaw = start.cameraYaw; cam.snap();
  }
  d.onEnd(finish);
  try {
    while (score.player < SAND_TARGET && score.opponent < SAND_TARGET) {
      player.teleport(centre.x, centre.z + .92, Math.PI);
      partner = raiders.spawn(PARTNER, { model: 'leader', style: 'leader', weapon: 'sword',
        x: centre.x, z: centre.z - .92, yaw: 0, poise: 140, tint: 0xc6bca1 });
      partner.poiseLabel = G.t('ring.partnerPoise');
      const heroFeet = feetOf(player.actor), foeFeet = feetOf(partner.actor);
      if ([...heroFeet, ...foeFeet].some(f => !f.ankle || !f.toe)) {
        G.ui.hud.toast(G.t('ring.missing'), 4); return score;
      }
      cam.yaw = Math.PI; cam.snap();
      fight = C.start({ id: 'sand-line', weapon: 'sword', foes: [partner], adaptive: false, sparring: true,
        arena: { cx: centre.x, cz: centre.z, r: SAND_RADIUS + 1.4 }, patterns: { leader: { slash: 1, thrust: 0 } } });
      partner.ringR = 1.65; // a partner stays within reach instead of waiting at the raid's 2.5–4 m distance
      partner.ringTactics = createSandTactics(centre, partner, player, fight.patterns.leader);
      d.objective('ring.score', { vars: score, mark: 'never', hints: [] });
      if (!score.player && !score.opponent) G.ui.hud.toast(G.t('ring.hint'), 4);
      // A landed hit displaces the player. A blocked/parried/evaded contact cannot give the rival this push.
      const off = G.events.on('combat:hit', e => {
        if (C.active !== fight || e.foe !== partner || e.on !== 'player' || e.kind !== 'hit') return;
        const dx = player.pos.x - partner.pos.x, dz = player.pos.z - partner.pos.z, len = Math.hypot(dx, dz);
        if (len > .01) player.push(dx / len * 3.2, dz / len * 3.2);
      });
      let tick = 0, elapsed = 0, result;
      try {
        result = await d.task(dt => {
          if (G.state.mode !== 'play' || G.input.locked) return;
          elapsed += dt; tick++;
          const p = lineCheck(heroFeet, centre, G.world.terrain, tick);
          const f = lineCheck(foeFeet, centre, G.world.terrain, tick);
          const won = ringWinner(p, f);
          if (won) {
            // The scope samples the last displayed pose before actors advance on this tick.
            holdingPoint = true; G.setMode('dialogue'); G.input.lock('sand-line-point');
            return won;
          }
          // Choose before the combat director grants an attack; actor ticks advance its combat-time movement.
          partner.ringTactics.update(0);
          if (elapsed >= 45) return 'time';
        });
      } finally { off(); }
      if (result === 'player' || result === 'opponent') {
        score[result]++;
        const loser = result === 'player' ? 'opponent' : 'player';
        const feet = loser === 'player' ? heroFeet : foeFeet;
        const last = feet[0].entered > feet[1].entered ? 0 : 1, foot = feet[last];
        const terrain = G.world.terrain;
        const heelGap = foot.a.y - terrain.heightAt(foot.a.x, foot.a.z) - .12;
        const toeGap = foot.t.y - terrain.heightAt(foot.t.x, foot.t.z) - .07;
        const at = heelGap < toeGap ? foot.a : foot.t;
        G.events.emit('combat:ringPoint', { winner: result, loser, actor: loser === 'player' ? player.actor : partner.actor,
          foot: last ? 'right' : 'left', x: at.x, y: G.world.terrain.heightAt(at.x, at.z), z: at.z,
          player: score.player, opponent: score.opponent });
      }
      d.objectiveDone();
      const headline = result === 'player' || result === 'opponent' ? 'ring.point.' + result : 'ring.' + result;
      if (result !== 'time') {
        // Let the player see the scored pose before the next-round buttons take the screen.
        pointStatus = h('div', 'obj sand-line-point', G.ui.root);
        pointStatus.style.cssText = 'z-index:11;pointer-events:none';
        pointStatus.setAttribute('role', 'status');
        h('div', 'o', pointStatus, G.t(headline, score));
        try { await d.wait(.7); } finally { releasePoint(); }
      }
      if (score.player >= SAND_TARGET || score.opponent >= SAND_TARGET) {
        score.winner = result;
        break;
      }
      if (await d.choice(headline, [{ key: 'ring.next', value: 'next' }, LEAVE], score) === 'exit') break;
      clearRound();
    }
    return score;
  } finally { finish(); }
}
