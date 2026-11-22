const { chromium } = require('/opt/node-tools/node_modules/playwright');
(async () => {
  for (const gl of [['--use-angle=swiftshader','--enable-unsafe-swiftshader'], ['--use-gl=angle','--use-angle=null'], ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-compositing']]) {
    const b = await chromium.launch({ args: [...gl, '--ignore-gpu-blocklist'] });
    const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 })).newPage();
    await p.setContent('<canvas id=c width=1477 height=682 style="width:844px;height:390px"></canvas>');
    const r = await p.evaluate(async () => {
      const gl = document.getElementById('c').getContext('webgl2'); const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const ren = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const ts = []; await new Promise(res => { const f = t => { gl.clearColor(Math.random(), 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); ts.push(t); if (ts.length < 120) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      const iv = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
      return { ren, p50: iv[iv.length >> 1], max: iv[iv.length - 1] };
    });
    console.log(gl.join(' '), JSON.stringify(r)); await b.close();
  }
})();
