// Normal title, a physical first tap, then a return from a browser-imposed interruption.
// Only the second half imposes a gesture policy. Playback and the mixer are native in both.
module.exports = async function gestureAudio(browser, base) {
  const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  try {
    await page.addInitScript(() => {
      const result = window.__gestureAudio = { sources: [], media: [], fresh: 0, denied: 0 };
      window.addEventListener('pointerup', event => {
        if (event.isTrusted) { result.trusted = true; setTimeout(() => { result.trusted = false; }, 0); }
      }, true);
      const AC = window.AudioContext || window.webkitAudioContext;
      const resume = AC.prototype.resume, play = HTMLMediaElement.prototype.play;
      AC.prototype.resume = function () {
        if (result.restrict && !result.trusted) {
          result.denied++;
          return Promise.reject(new DOMException('Fresh gesture required', 'NotAllowedError'));
        }
        if (result.restrict) result.fresh++;
        return resume.call(this);
      };
      HTMLMediaElement.prototype.play = function () {
        if (!result.media.includes(this)) result.media.push(this);
        if (result.restrict && !result.trusted) return Promise.reject(new DOMException('Fresh gesture required', 'NotAllowedError'));
        return play.call(this);
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (!this.loop && this.buffer) result.sources.push(this.buffer);
        return start.apply(this, args);
      };
    });
    await page.goto(base + '/?dev=1&q=low');
    const settings = page.getByRole('button', { name: 'الإعدادات', exact: true }).first();
    await settings.waitFor();
    const before = await page.evaluate(() => window.__G.audio.state);
    await settings.tap();
    await page.waitForTimeout(450);
    const first = await page.evaluate(async () => {
      const G = window.__G, probe = window.__gestureAudio;
      const ref = G.assets.manifest.audio.sfx_ui_tap;
      const encoded = await (await fetch('/assets/' + ref.url)).arrayBuffer();
      // Decode the reference at each candidate's native rate. MP3 padding differs between browsers.
      for (const buffer of probe.sources) {
        const ctx = new OfflineAudioContext(1, 1, buffer.sampleRate);
        const expected = await ctx.decodeAudioData(encoded.slice(0));
        if (expected.length !== buffer.length) continue;
        const refData = expected.getChannelData(0), actual = buffer.getChannelData(0);
        if (actual.every((sample, i) => Math.abs(sample - refData[i]) < 1e-5)) return true;
      }
      return false;
    });
    await page.evaluate(async () => {
      const G = window.__G;
      await G.assets.loadAudio('music_coldopen');
      G.audio.music('music_coldopen', { fade: 0 });
    });
    const activeMusic = () => window.__gestureAudio.media.some(el => el.src.startsWith('blob:') && el.duration > 2 && !el.paused && el.currentTime > 0);
    await page.waitForFunction(activeMusic, null, { timeout: 10000 });
    await page.evaluate(() => window.__G.audio.suspend());
    await page.waitForFunction(() => window.__G.audio.state === 'suspended');
    await page.touchscreen.tap(2, 2);
    await page.waitForFunction(() => !window.__gestureAudio.trusted);
    const stayedSilent = await page.evaluate(() => window.__G.audio.state === 'suspended');
    await page.evaluate(() => { window.__gestureAudio.restrict = true; window.__G.audio.resume(); });
    const denied = await page.evaluate(() => window.__G.audio.state === 'suspended' && window.__gestureAudio.denied > 0);
    await page.touchscreen.tap(2, 2);
    await page.waitForTimeout(350);
    const restored = await page.evaluate(() => window.__G.audio.state === 'running' && window.__gestureAudio.fresh > 0);
    const music = await page.evaluate(activeMusic);
    await page.evaluate(() => { window.__G.save.settings.sfx = 0; window.__G.save.commit(); });
    await page.reload();
    await settings.tap();
    await page.waitForTimeout(350);
    const muted = await page.evaluate(() => window.__G.save.settings.sfx === 0 && !window.__gestureAudio.sources.length);
    return { pass: before === 'none' && first && stayedSilent && denied && restored && music && muted, before, first, stayedSilent, denied, restored, music, muted };
  } finally {
    await page.close();
  }
};
