// node contact.cjs file.html out.png t1 t2 ... -> contact sheet (3 columns) with time labels
const { chromium } = require('playwright');
(async () => {
  const [file, out, ...ts] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file + '?t=1');
  await p.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  const data = await p.evaluate(async (ts) => {
    const cols = 3, w = 640, h = 360, rows = Math.ceil(ts.length / cols);
    const c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h; const x = c.getContext('2d');
    const src = document.getElementById('film');
    ts.forEach((t, i) => { window.__renderAt(+t); x.drawImage(src, (i % cols) * w, Math.floor(i / cols) * h, w, h); x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect((i % cols) * w, Math.floor(i / cols) * h, 120, 24); x.fillStyle = '#fff'; x.font = '16px monospace'; x.fillText(String(t), (i % cols) * w + 6, Math.floor(i / cols) * h + 17); });
    return c.toDataURL('image/png');
  }, ts);
  require('fs').writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  if (errs.length) console.log('ERRORS', errs.join('\n')); else console.log('ok');
  await b.close();
})();
