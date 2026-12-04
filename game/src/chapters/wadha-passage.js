import { goal, toast } from './kit.js';

// Facing north from the arena, Wadha waits behind the left-hand raider. Her lane
// runs south through the pair, then out to shelter on the west bank.
export function wadhaPassage(G, field) {
  const x = field.W.x - 1.3, z = field.W.z;
  const entry = { x, z: z - 8 }, crossing = { x, z: z - 1.9 };
  const shelter = { x: x - 8.7, z: z + 0.4 };
  const wadha = G.actors.camels.get('wadha');
  const walk = (to, speed) => wadha.follow(to, { dist: 0.1, speed });
  const at = p => Math.hypot(wadha.pos.x - p.x, wadha.pos.z - p.z);
  return {
    stage(cold) {
      if (cold) { wadha.stop(); wadha.place(entry.x, entry.z, 0); }
      else walk(entry, 3.5);
    },
    restore() { wadha.stop(); wadha.place(shelter.x, shelter.z, Math.PI); },
    async play(d, fight) {
      const player = G.actors.player;
      const opts = { at: wadha.root, mark: 'never', hintAfter: [8, 17] };
      d.onEnd(() => wadha.stop());
      goal(d, 'r_wadi.passage.obj', opts);
      let approached = false, called = false, walking = false, walked = false, clearFor = 0, rescued = false;
      const watch = d.spawn(branch => branch.task(dt => {
        if (fight.result || fight.endResult) { wadha.stop(); return true; }
        if (G.state.mode !== 'play' || G.sys.combat.ui.offer) return;
        // She recognises Dhari only when he comes up to her. Following raiders
        // wandering out of the lane on their own must never complete the wave.
        if (!called) {
          approached ||= G.input.moveMag > 0.15;
          if (!approached || at(entry) > 0.9 || Math.hypot(player.pos.x - wadha.pos.x, player.pos.z - wadha.pos.z) > 3.3) return;
          called = true;
          goal(d, 'r_wadi.clear.obj', opts);
          toast(G, 'r_wadi.clear.call', 3.5);
        }
        // Only the lane still ahead of her matters. A foe physically shoved or
        // drawn aside stops blocking it; one returning in front makes her halt.
        let blocked = false;
        for (const foe of fight.foes) {
          if (!foe.out && Math.abs(foe.pos.x - x) < 1.45 && foe.pos.z > wadha.pos.z - 0.55 && foe.pos.z < crossing.z + 0.7) {
            blocked = true; break;
          }
        }
        const near = Math.hypot(player.pos.x - x, player.pos.z - (z - 4.7)) < 6;
        const stance = G.sys.combat.player.state;
        const canCross = near && !blocked && stance !== 'down' && stance !== 'getup';
        clearFor = canCross ? clearFor + dt : 0;
        if (walking && !canCross) { wadha.stop(); walking = false; }
        if (!walking && clearFor >= 0.65) {
          walk(crossing, 3.2); walking = true;
          if (!walked) { walked = true; goal(d, 'r_wadi.escort.obj', opts); }
        }
        if (walking && wadha.pos.z >= crossing.z - 0.75) {
          rescued = true;
          G.audio.sfx('sfx_bell_1', { at: wadha.pos, ref: 12, volume: 0.8 });
          toast(G, 'r_wadi.crossed', 4);
          walk(shelter, 3.5);
          for (const foe of fight.foes) if (!foe.out) foe.flee(wadha.pos, 22).catch(() => {});
          fight.win();
          return true;
        }
      }));
      const result = await fight.done;
      watch.cancel();
      if (!rescued && result.result === 'won') walk({ x: field.H.x - 1.5, z: field.H.z + 1.2 }, 3);
      else if (!rescued) wadha.stop();
      return { result, rescued };
    },
  };
}
