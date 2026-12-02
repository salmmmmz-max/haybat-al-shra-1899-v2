// Optional T48 simulation (--frames). Measure the same running chapter's fixed-step update with and
// without the optional frame-sampling system. GPU presentation time is measured separately on a device.
const assert = require('node:assert/strict');
const percentile = (values, p) => [...values].sort((a,b) => a - b)[Math.ceil(p * values.length) - 1];
const round = n => +n.toFixed(4);

module.exports = async function compareCountingFrames({ enter }) {
  const { ctx, page } = await enter();
  try {
    await page.getByRole('button',{name:'حسنًا',exact:true}).click();
    await page.evaluate(() => {
      localStorage.setItem('hs1899.save.v1', JSON.stringify({
        v:2,chapter:1,beat:'c1_trail',unlocked:2,flags:{},settings:{quality:'low',fps:60},
      }));
    });
    await page.reload();
    await page.locator('.menu.on[data-id=title]').waitFor({timeout:90000});
    await page.waitForFunction(() => window.__countTestGame?.net.available === true);
    await page.evaluate(() => window.__countTestGame.loop.stop());
    await page.getByRole('button',{name:'أكمل الرحلة',exact:true}).tap();
    const windows = await page.evaluate(async () => {
      const g = window.__countTestGame, dt = 1/60;
      g.loop.render = false;
      for (let n=0;n<9000;n++) {
        if (g.state.beat === 'c1_trail' && g.state.mode === 'play' && !g.input.locked && g.sys.objectives.current) break;
        if (g.state.mode === 'loading') await new Promise(resolve => setTimeout(resolve,15));
        g.loop.tick(dt);
        for (let j=0;j<10;j++) await null;
        if (n % 100 === 99) await new Promise(resolve => setTimeout(resolve,0));
      }
      function checkState() {
        if (g.state.beat !== 'c1_trail' || g.state.mode !== 'play' || g.input.locked || !g.time.scale || document.hidden) {
          throw new Error('Unmatched frame fixture: ' + JSON.stringify({beat:g.state.beat,mode:g.state.mode,locked:g.input.locked,hidden:document.hidden}));
        }
      }
      checkState();
      // The optional production sampler is the only order-1 system. Everything else, including
      // the loaded content, engine, viewport and privacy hooks, is shared by all four windows.
      const systems = g.loop.systems, samplers = systems.filter(x => x.order === 1);
      if (samplers.length !== 1) throw new Error('Expected one installed frame sampler');
      const sampler = samplers[0], position = systems.indexOf(sampler);
      const rows = Array.from({length:4}, (_,i) => ({enabled:i === 1 || i === 2,samples:[]}));
      const isolated = [];
      for (let i=0;i<32;i++) {
        const t = performance.now();
        for (let j=0;j<512;j++) sampler.sys.update(dt);
        isolated.push((performance.now()-t)/512);
      }
      // Counterbalance order in short adjacent blocks. Each condition sees every segment of the
      // same running scene; a long contiguous period could otherwise measure the gust, not the sampler.
      for (let cycle=0;cycle<72;cycle++) {
        for (let phase=0;phase<4;phase++) {
          const row = rows[cycle % 2 ? (phase+2) % 4 : phase];
          const index = systems.indexOf(sampler);
          if (row.enabled && index < 0) systems.splice(position,0,sampler);
          if (!row.enabled && index >= 0) systems.splice(index,1);
          checkState();
          const start = performance.now();
          for (let step=0;step<8;step++) g.loop.tick(dt);
          if (cycle >= 8) row.samples.push((performance.now() - start) / 8);
        }
      }
      if (!systems.includes(sampler)) systems.splice(position,0,sampler);
      return {rows,isolated,beat:g.state.beat,tier:g.quality.tier};
    });
    assert.equal(windows.beat,'c1_trail'); assert.equal(windows.tier,'low');
    const rows = windows.rows.map(({enabled,samples}) => ({
      enabled, ticks:samples.length * 8, batchMeanP50ms:round(percentile(samples,.5)), batchMeanP95ms:round(percentile(samples,.95)),
    }));
    assert(rows.every(row => row.ticks === 512));
    const on = rows.filter(r=>r.enabled).map(r=>r.batchMeanP95ms), off = rows.filter(r=>!r.enabled).map(r=>r.batchMeanP95ms);
    const delta = round((on[0]+on[1]-off[0]-off[1])/2);
    const spread = round(Math.max(Math.abs(on[0]-on[1]),Math.abs(off[0]-off[1])));
    console.log(JSON.stringify({check:'T48 simulation',method:'Interleaved ABBA / BAAB, fixed-step simulation, render off, 64 means of 8 ticks per window',
      scene:windows.beat,tier:windows.tier,samplerOnlyP95ms:round(percentile(windows.isolated,.95)),
      rows,medianP95DifferenceMs:delta,maxWithinStateP95DifferenceMs:spread,withinRepeatSpread:Math.abs(delta)<=spread}));
  } finally { await ctx.close(); }
};
