// Smoke check of the retry and single-ASIN buttons on 前台监控, on an in-memory database with a fake collector.
//   npm run build && node scripts/retry-ui-check.ts
import express from 'express';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { SalesStore } from '../server/sales.ts';
import { salesApi } from '../server/sales-api.ts';
import { Queue } from '../server/queue.ts';
import { dayInShanghai, failedObservation } from '../server/domain.ts';

// Isolated fixture database and collector: this check never visits Amazon or changes real history.
const store = new Store(':memory:'); const asins = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0DV53XDDJ'];
store.seed(asins.map(asin => ({ asin, image: `/products/${asin}.jpeg` }))); for (const asin of asins) store.updateProduct(asin, { brand: 'ILIFE' });
let retry = false; let single = false;
let release: () => void = () => {}; const held = new Promise<void>(resolve => { release = resolve; });
let releaseSingle: () => void = () => {}; const singleHeld = new Promise<void>(resolve => { releaseSingle = resolve; });
const visits: string[] = [];
const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, settings) {
  visits.push(asin); if (single) await singleHeld; else if (retry) await held;
  const status = retry || asin === asins[0] ? 'complete' : asin === asins[1] ? 'failed' : 'partial';
  return { ...failedObservation(asin, settings.zip, status === 'failed' ? 'HTTP 404' : '', status), error: status === 'failed' ? 'HTTP 404' : null, priceCents: status === 'failed' ? null : 12999 };
} });
const source = queue.start('manual'); await queue.processing; visits.length = 0;
const ordinary = store.observations(asins[0], source.day)[0];
// A failed ASIN is tried once more at the end of the round, so the source run may hold more than one failure.
const sourceFailures = store.observations(asins[1], source.day).map(o => o.status); assert.ok(sourceFailures.length >= 1 && sourceFailures.every(s => s === 'failed'));
// Earlier the same day: a Lightning Deal (the day's lowest price) and a dearer Best Deal (listed under 另见).
store.saveObservation({ ...ordinary, id: undefined, runId: undefined, capturedAt: new Date(Date.parse(ordinary.capturedAt) - 1000).toISOString(), priceCents: 10821, currency: 'USD', activity: 'active', promotionTypes: ['LD'], dealText: 'Lightning Deal', missing: [] });
store.saveObservation({ ...ordinary, id: undefined, runId: undefined, capturedAt: new Date(Date.parse(ordinary.capturedAt) - 2000).toISOString(), priceCents: 13999, currency: 'USD', activity: 'active', promotionTypes: ['BD'], dealText: 'Best Deal', missing: [] });
const temporary = await mkdtemp(path.join(tmpdir(), 'retry-ui-'));
let legacySettings = false;
const app = express(); app.use(express.json());
app.get('/api/dashboard', (req, res) => {
  const from = String(req.query.from); const to = String(req.query.to); const days: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  const run = store.activeRun(); const lastRun = store.lastRun();
  const settings: Record<string, unknown> = { ...store.settings() }; if (legacySettings) delete settings.priceIntervalHours;
  res.json({ products: store.products(), cells: store.daily(from, to), days, today: dayInShanghai(new Date()), settings, run, lastRun, retryAsins: store.failedAsins((run || lastRun)!.id), reviewBusy: false, collectorVerificationVersion: 3, queueDeferralVersion: 2, checkoutDetectionVersion: 1, dailyLowestPriceVersion: 1, germanVisibleVersion: 1, catalogVersion: 3, marketsVersion: 1, brandVersion: 2, reviewEventsVersion: 2, reviewUnread: 0, account: null });
});
app.post('/api/runs/retry-failed', (req, res) => res.json(queue.retryFailed(req.body?.runId)));
app.post('/api/runs', (req, res) => res.json(queue.start('manual', req.body?.asins)));
app.put('/api/settings', (req, res) => res.json(store.setSettings(req.body)));
salesApi(app, { store, reviews: new ReviewStore(store.db), sales: new SalesStore(store.db), sync: { busy: false, refresh: async () => {} }, dataDir: temporary });
app.use(express.static(path.resolve('public'))); app.use(express.static(path.resolve('dist')));
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(400).json({ error: error.message }));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
const page = await browser.newPage({ viewport: { width: 1512, height: 1100 } }); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(base, { waitUntil: 'networkidle' });
  const button = page.locator('.heading-actions').getByRole('button', { name: '重采失败 1', exact: true }); await button.waitFor();
  assert.equal(await button.isEnabled(), true); assert.match(await button.getAttribute('title') || '', new RegExp(`仅重采失败项：${asins[1]}$`));
  // The failed ASIN is named by site and opens that day's record.
  assert.match(await page.locator('.finding').innerText(), new RegExp(`· 上一轮采集失败：美国 ${asins[1]}$`));
  await page.locator('.finding-link', { hasText: asins[1] }).click(); await page.getByRole('dialog').waitFor();
  assert.match(await page.getByRole('dialog').innerText(), new RegExp(asins[1]));
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
  assert.equal(await page.locator('.restart-alert').count(), 0);
  // The day's lowest price keeps the earlier Lightning Deal; the other deal seen that day is listed under 另见.
  const cell = page.getByRole('button', { name: `${asins[0]} ${source.day} 查看价格、活动、评分和评价记录` });
  assert.equal(await cell.locator('.cell-price').innerText(), '$108.21');
  assert.deepEqual(await cell.locator('.cell-sub .offer-tag').allInnerTexts(), ['LD']);
  assert.match(await cell.locator('.earlier-offers').innerText(), /^另见\s*BD \d\d:\d\d$/);
  assert.equal(await page.locator('td.promotion-tone-ld').count(), 1);
  assert.equal(await page.locator('.earlier-offers').count(), 1);
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByRole('menuitem', { name: '采集设置' }).click();
  const interval = page.getByLabel('价格巡检间隔');
  assert.equal(await interval.inputValue(), '2');
  await interval.selectOption('1');
  await page.getByRole('button', { name: '保存设置' }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(store.settings().priceIntervalHours, 1);
  const singleButton = page.getByRole('button', { name: `只更新 ${asins[0]}` });
  await page.waitForFunction(asin => document.querySelector(`button[aria-label="只更新 ${asin}"]`)?.hasAttribute('disabled') === false, asins[0]);
  assert.equal(await singleButton.isEnabled(), true);
  assert.equal(await singleButton.evaluate(el => getComputedStyle(el).opacity), '0');
  await page.locator('.product-cell').filter({ hasText: asins[0] }).hover();
  assert.equal(await singleButton.evaluate(el => getComputedStyle(el).opacity), '1');
  await page.setViewportSize({ width: 390, height: 844 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.equal(await singleButton.evaluate(el => getComputedStyle(el).opacity), '1');
  await page.setViewportSize({ width: 1512, height: 1100 }); await mkdir('output/acceptance', { recursive: true }); await page.screenshot({ path: 'output/acceptance/retry-failed-fixture.png' });
  retry = true; await button.click();
  await page.getByRole('button', { name: '正在采集', exact: true }).waitFor();
  assert.deepEqual(store.activeRun()?.asins, [asins[1]]); assert.deepEqual(visits, [asins[1]]);
  assert.equal(await page.getByRole('button', { name: '正在采集', exact: true }).isDisabled(), true);
  assert.equal(await singleButton.isDisabled(), true);
  const duplicate = await page.request.post(`${base}/api/runs/retry-failed`, { data: { runId: source.id } }); assert.equal(duplicate.status(), 400);
  release(); await queue.processing;
  await page.getByRole('button', { name: '立即采集', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^重采失败/ }).count(), 0);
  assert.doesNotMatch(await page.locator('.finding').innerText(), /采集失败/);
  assert.deepEqual(store.observations(asins[1], source.day).map(o => o.status), ['complete', ...sourceFailures]);
  assert.equal(store.observations(asins[0], source.day).length, 3); assert.equal(store.observations(asins[2], source.day).length, 1);
  const stale = await page.request.post(`${base}/api/runs/retry-failed`, { data: { runId: source.id } }); assert.equal(stale.status(), 400); assert.match((await stale.json()).error, /已更新/);
  visits.length = 0; single = true;
  await page.locator('.product-cell').filter({ hasText: asins[0] }).hover();
  await singleButton.click();
  await page.getByRole('button', { name: '正在采集', exact: true }).waitFor();
  assert.deepEqual(store.activeRun()?.asins, [asins[0]]);
  assert.deepEqual(visits, [asins[0]]);
  assert.equal(await page.getByRole('button', { name: `只更新 ${asins[2]}` }).isDisabled(), true);
  releaseSingle(); await queue.processing;
  assert.equal(store.observations(asins[0], source.day).length, 4);
  assert.equal(store.observations(asins[1], source.day).length, sourceFailures.length + 1);
  assert.equal(store.observations(asins[2], source.day).length, 1);
  assert.deepEqual(errors, []);
  legacySettings = true; await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.restart-alert').getByText(/后台程序还是旧版本/).waitFor();
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByRole('menuitem', { name: '采集设置' }).click();
  assert.equal(await page.getByRole('button', { name: '保存设置' }).isDisabled(), true);
  assert.deepEqual(errors, []);
  await writeFile('output/acceptance/retry-ui-check.json', JSON.stringify({ passed: true, cases: ['failure count, tooltip and finding line', 'earlier LD kept as the day\'s lowest price, other deal under 另见', 'price interval setting saves', 'hover and mobile single-ASIN action', 'mobile width', 'button starts only failed ASIN', 'running task blocks another retry and single update', 'success clears retry button', 'original failure and other products unchanged', 'stale run rejected', 'single update runs only selected ASIN', 'legacy backend prompts restart and blocks stale settings', 'no browser errors'] }, null, 2));
  console.log('重采失败与单独更新检查通过');
} finally { release(); releaseSingle(); await browser.close(); await queue.stop(); await new Promise<void>(resolve => server.close(() => resolve())); store.close(); await rm(temporary, { recursive: true, force: true }); }
