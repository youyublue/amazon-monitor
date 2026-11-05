// node mcontact.cjs file.html out.png clipIndex t1 t2 ...
const { chromium } = require('playwright');
(async () => {
  const [file, out, ci, ...ts] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('file://' + file); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  if (process.env.CROP) await p.evaluate(([c, n, ch]) => { window.__crop = c; window.__cols = n; window.__ch = ch; }, [JSON.parse(process.env.CROP), +(process.env.COLS || 6), +(process.env.CH || 420)]);
  const data = await p.evaluate(([ci, ts]) => {
    const crop = window.__crop || [0, 0, 1920, 1080], cols = Math.min(window.__cols || 4, ts.length), h = window.__ch || 270, w = Math.round(h * crop[2] / crop[3]), rows = Math.ceil(ts.length / cols);
    const c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h; const x = c.getContext('2d'); const src = document.getElementById('film');
    ts.forEach((t, i) => { window.__clipFrame(+ci, +t); x.drawImage(src, crop[0], crop[1], crop[2], crop[3], (i % cols) * w, Math.floor(i / cols) * h, w, h); x.fillStyle = '#000'; x.font = '14px monospace'; x.fillText(String(t), (i % cols) * w + 6, Math.floor(i / cols) * h + 16); });
    return c.toDataURL('image/png');
  }, [ci, ts]);
  require('fs').writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'ok');
  await b.close();
})();
