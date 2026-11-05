const { chromium } = require('playwright');
(async () => {
  const file = process.argv[2];
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, offline: true });
  const p = await ctx.newPage();
  const reqs = [], errs = [];
  p.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) reqs.push(r.url()); });
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const t0 = Date.now();
  await p.goto('file://' + file);
  await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  console.log('ready after', Date.now() - t0, 'ms; hint =', await p.textContent('#hint'));
  await p.screenshot({ path: process.argv[3] + '/cover.png' });
  await p.click('#playBtn');
  await p.waitForTimeout(3000);
  let st = await p.evaluate(() => ({ t: window.__player.now(), ...window.__player.state() }));
  console.log('after 3s playing:', JSON.stringify(st));
  await p.click('#pauseBtn');
  const tp = await p.evaluate(() => window.__player.now());
  await p.waitForTimeout(1200);
  const tp2 = await p.evaluate(() => window.__player.now());
  console.log('paused at', tp.toFixed(2), 'still', tp2.toFixed(2), 'state', JSON.stringify(await p.evaluate(() => window.__player.state())));
  await p.click('#pauseBtn');
  await p.waitForTimeout(1000);
  console.log('resumed ->', (await p.evaluate(() => window.__player.now())).toFixed(2));
  await p.screenshot({ path: process.argv[3] + '/playing.png' });
  await p.click('#replayBtn');
  await p.waitForTimeout(500);
  console.log('after replay ->', (await p.evaluate(() => window.__player.now())).toFixed(2));
  // frame pacing over 2 seconds
  const fr = await p.evaluate(() => new Promise(res => { let n = 0; const a = performance.now(); const f = () => { n++; if (performance.now() - a < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
  console.log('rAF fps while playing ~', fr);
  // jump near the end (seek the clock) to test the end state
  await p.evaluate(() => { window.__player.pause(); });
  console.log('external requests:', reqs.length, reqs.slice(0, 3));
  console.log('errors:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})();
