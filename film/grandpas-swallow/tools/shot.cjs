// usage: node shot.cjs file.html out.png "?query" [wait-ms]
const { chromium } = require('playwright');
(async () => {
  const [file, out, q = '', wait = '0'] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('file://' + file + q);
  await p.waitForFunction(() => window.__ready, null, { timeout: 120000 }).catch(e => errs.push('timeout'));
  await p.waitForTimeout(+wait);
  await p.locator('canvas#film').screenshot({ path: out });
  if (errs.length) console.log('ERRORS:', errs.join('\n')); else console.log('ok', out);
  await b.close();
})();
