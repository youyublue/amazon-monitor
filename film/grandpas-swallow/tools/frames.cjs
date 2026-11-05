// usage: node frames.cjs file.html outdir t1 t2 ...   (renders frames via window.__renderAt)
const { chromium } = require('playwright');
(async () => {
  const [file, outdir, ...ts] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || m.text().startsWith('LOG')) errs.push(m.text()); });
  const t0 = Date.now();
  await p.goto('file://' + file + '?t=1&prof=1');
  await p.waitForFunction(() => window.__ready, null, { timeout: 180000 }).catch(e => errs.push('timeout'));
  const info = await p.evaluate(() => ({ audioMs: window.__audioMs, total: window.FILM.TOTAL, shots: window.FILM.SHOTS.map(s => [s.id, +s.start.toFixed(2), s.dur]), peak: window.__track && window.__track.peak }));
  console.log('load ms', Date.now() - t0, JSON.stringify(info));
  for (const t of ts) {
    await p.evaluate(t => window.__renderAt(+t), t);
    await p.locator('canvas#film').screenshot({ path: `${outdir}/f_${String(t).padStart(5, '0')}.png` });
  }
  // timing of a few frames
  const ms = await p.evaluate(() => { const r = []; for (const t of [5, 20, 40, 60, 75]) { const a = performance.now(); for (let i = 0; i < 6; i++) window.__renderAt(t + i / 24); r.push(((performance.now() - a) / 6).toFixed(1)); } return r; });
  console.log('ms/frame', ms.join(' '));
  if (errs.length) console.log('ERRORS:', errs.slice(0, 40).join('\n'));
  await b.close();
})();
