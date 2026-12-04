/** R-09 uses story input and the live camera/fight/saves. The only direct placement is the chapter's own staging. */
export async function checkPassage(G, { runTo, cleanSave, resetHelp }) {
  const C = G.sys.combat, H = window.__hs;
  const waves = [], results = [], fled = [], bells = [];
  const offs = [G.events.on('combat:start', e => waves.push(e.id)), G.events.on('combat:end', e => results.push([e.id, e.result])),
    G.events.on('combat:flee', e => { if (C.active?.id === 'r_wadi.2') fled.push(e.foe.id); })];
  const sfx = G.audio.sfx;
  G.audio.sfx = (id, opt) => {
    if (id === 'sfx_bell_1' && opt?.ref === 12) bells.push(G.actors.camels.get('wadha').pos.z);
    return sfx.call(G.audio, id, opt);
  };
  async function advance(done, input, seconds) {
    for (let i = 0; i < seconds * 60; i++) {
      if (done()) return true;
      input(); G.loop.render = false; G.loop.tick(1 / 60);
      for (let k = 0; k < 6; k++) await Promise.resolve();
      if (i % 300 === 299) await new Promise(r => setTimeout(r, 0));
    }
    return done();
  }
  const idle = () => G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: [] });
  try {
    cleanSave(); resetHelp(); G.state.raidBot = 'fencer';
    const atPair = await runTo('r_wadi', () => C.active?.id === 'r_wadi.2');
    if (!atPair) return { pass: false, detail: { waves, results } };
    const earnedPair = G.save.data.cp.step === 'pair';
    const retried = await advance(() => waves.filter(x => x === 'r_wadi.2').length === 2, idle, 360);
    if (!retried) return { pass: false, detail: { earnedPair, waves, results } };
    G.state.fastText = false;
    const W = G.sys.director.level.poi('wadi'), wadha = G.actors.camels.get('wadha'), startZ = wadha.pos.z;
    const activePair = C.active.foes.map(f => f.id);
    await advance(() => false, idle, 2);
    const idleHeld = wadha.pos.z === startZ && G.sys.objectives.current?.key === 'r_wadi.passage.obj';
    // The stick is relative to the foe in focus. Approach her shoulder and
    // draw the pair to the other side. No attacks or actor teleports.
    const steer = () => {
      const pl = G.actors.player.pos, f = C.active;
      if (!f?.focus) { idle(); return; }
      const calling = G.sys.objectives.current?.key === 'r_wadi.passage.obj';
      const dx = W.x + (calling ? -2.8 : 3.25) - pl.x, dz = W.z + (calling ? -6.75 : -2) - pl.z;
      const a = Math.atan2(dx, dz) - Math.atan2(f.focus.pos.x - pl.x, f.focus.pos.z - pl.z);
      G.input.feed({ move: Math.hypot(dx, dz) > 0.28 ? { x: -Math.sin(a), y: Math.cos(a) } : { x: 0, y: 0 }, hold: [], press: [] });
    };
    const walking = await advance(() => wadha.pos.z > startZ + 1 || bells.length > 0, steer, 65);
    const pausedAt = wadha.pos.z, clock = C.clock;
    G.setPaused(true); await advance(() => false, idle, 1); G.setPaused(false);
    const paused = wadha.pos.z === pausedAt && C.clock === clock;
    const rescued = await advance(() => G.save.data.cp.step === 'rescued', steer, 60);
    const checkpoint = JSON.parse(localStorage.getItem('hs1899.save.v1')).cp;
    const toThree = await advance(() => C.active?.id === 'r_wadi.3', idle, 30);
    G.sys.director.stop(); G.state.fastText = true; G.sys.director.resumeChapter();
    const restored = await advance(() => C.active?.id === 'r_wadi.3', idle, 35);
    const safe = G.actors.camels.get('wadha');
    const restoredAtShelter = restored && safe.pos.x < W.x - 9 && !G.actors.raiders.get('w1') && !G.actors.raiders.get('w2');
    G.state.raidBot = 'fencer';
    const duel = await advance(() => G.state.beat === 'r_duel', () => H.bot.tick(1 / 60), 180);
    const crossedMetres = Math.round((bells[0] - startZ) * 100) / 100;
    const pass = earnedPair && retried && idleHeld && walking && paused && rescued && bells.length === 1 && crossedMetres > 5 &&
      fled.length === 2 && results.some(([id, r]) => id === 'r_wadi.2' && r === 'defeat') &&
      results.some(([id, r]) => id === 'r_wadi.2' && r === 'won') && checkpoint.step === 'rescued' && toThree && restoredAtShelter && duel;
    return { pass, detail: { earnedPair, retried, idleHeld, walking, paused, actor: wadha.id, skinned: !!wadha.hero, activePair, fled,
      crossedMetres, bells: bells.length, checkpoint: checkpoint.step, restoredAtShelter, duel, waves, results } };
  } finally {
    G.setPaused(false); G.audio.sfx = sfx; offs.forEach(off => off()); G.state.fastText = true;
  }
}
