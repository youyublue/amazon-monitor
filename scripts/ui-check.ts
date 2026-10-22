// Smoke check of the 前台监控 page in a real browser, on a temporary database (no Amazon, no LingXing).
//   npm run build && node scripts/ui-check.ts
import express from 'express';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { SalesStore } from '../server/sales.ts';
import { salesApi } from '../server/sales-api.ts';
import { dayInShanghai, failedObservation } from '../server/domain.ts';
import { evidenceImagePattern } from '../server/screenshot-store.ts';
import { readProductPage } from '../server/collector.ts';
import { pageRules } from '../shared/markets.ts';
import type { Observation } from '../shared/types.ts';

const root = process.cwd(); const temporary = await mkdtemp(path.join(tmpdir(), 'ui-check-'));
const store = new Store(path.join(temporary, 'test.sqlite')); const reviews = new ReviewStore(store.db); const sales = new SalesStore(store.db);
const own = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0EASINE01']; const competitor = 'B0DV53XDDJ'; const german = ['B0H4PYWXWZ', 'B0F2TF7RJP', 'B0GTP9GG42', 'B0H3Z1CSKH'];
store.addProducts([...own, competitor]); store.addProducts(german, Object.fromEntries(german.map(asin => [asin, 'DE' as const])));
store.updateProduct(own[0], { brand: 'ILIFE' }); store.updateProduct(own[1], { brand: 'ILIFE' }); store.updateProduct(own[2], { brand: 'EASINE' }); store.updateProduct(competitor, { brand: 'Roborock' });
for (const asin of german) store.updateProduct(asin, { active: false });
store.setSettings({ time: '08:30', priceIntervalHours: 4, enabled: true, silent: true, zips: { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' } });
const now = Date.now(); const todayAt = new Date(now - 60000).toISOString(); const yesterdayAt = new Date(now - 86400000).toISOString();
const today = dayInShanghai(todayAt); const yesterday = dayInShanghai(yesterdayAt);
const observation = (asin: string, capturedAt: string, patch: Partial<Observation>): Observation => ({ ...failedObservation(asin, '90003', '', 'complete', capturedAt), error: null, missing: [], currency: 'USD', priceBasis: 'regular', activity: 'none', ...patch });
const bsr = (rank: number) => ({ bsrRanks: [{ rank, category: 'Robotic Vacuums' }], bsrText: `#${rank} in Robotic Vacuums` });
// The screenshot of today's B0GDXV2KJ4 record, served the way the real service serves evidence.
const evidence = `${today}/${own[0]}-1-abcdef12.png`; assert.match(evidence, evidenceImagePattern);
store.saveObservation(observation(own[0], yesterdayAt, { priceCents: 49999, rating: 4.4, ratingsCount: 1200, ...bsr(1500) }));
store.saveObservation(observation(own[0], todayAt, { priceCents: 44999, priceBasis: 'display', activity: 'active', promotionTypes: ['LD'], dealText: 'Lightning Deal', strikethroughPresent: true, referencePriceCents: 59999, referencePriceLabel: 'List Price', rating: 4.5, ratingsCount: 1212, ...bsr(1200), evidence: { image: evidence, ocr: [], warning: null, sources: {} } }));
for (const at of [yesterdayAt, todayAt]) {
  store.saveObservation(observation(own[1], at, { priceCents: 29999, rating: 4.6, ratingsCount: 800, ...bsr(800) }));
  store.saveObservation(observation(own[2], at, { priceCents: 19999, rating: 4.1, ratingsCount: 90 }));
  store.saveObservation(observation(competitor, at, { priceCents: 39999, rating: 4.3, ratingsCount: 5000, ...bsr(300) }));
}
const app = express(); app.use(express.json());
app.get('/api/dashboard', (req, res) => {
  const from = String(req.query.from); const to = String(req.query.to); const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  res.json({ products: store.products(req.query.archived === 'true'), cells: store.daily(from, to), days, today: dayInShanghai(new Date()), settings: store.settings(), run: null, lastRun: null, retryAsins: [], reviewBusy: false, collectorVerificationVersion: 3, queueDeferralVersion: 2, checkoutDetectionVersion: 1, dailyLowestPriceVersion: 1, germanVisibleVersion: 1, catalogVersion: 3, marketsVersion: 1, brandVersion: 2, reviewEventsVersion: 2, reviewUnread: 0, account: null });
});
app.get('/api/history/:asin', (req, res) => res.json(store.observations(String(req.params.asin), String(req.query.day))));
app.get('/api/evidence/:id/image', (req, res) => {
  const row = store.db.prepare('SELECT * FROM observations WHERE id=?').get(Number(req.params.id));
  const image = row ? store.decodeObservation(row).evidence?.image : null;
  if (!image || !evidenceImagePattern.test(image)) { res.status(404).json({ error: '这次记录没有保存截图' }); return; }
  res.sendFile(path.join(temporary, 'screenshots', image), { cacheControl: false });
});
salesApi(app, { store, reviews, sales, sync: { busy: false, refresh: async () => {} }, dataDir: temporary });
app.use(express.static(path.join(root, 'public'))); app.use(express.static(path.join(root, 'dist')));
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(400).json({ error: error.message }));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  const page = await browser.newPage({ viewport: { width: 1512, height: 1100 } }); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  // Regression fixture from the live page: Amazon leaves .a-offscreen blank.
  await page.setContent('<span id="productTitle">Robot vacuum</span><input id="ASIN" value="B0GGRSMXKN"><div id="buybox">In stock</div><div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen"> </span><span class="a-price-symbol">$</span><span class="a-price-whole">499<span>.</span></span><span class="a-price-fraction">99</span></span><span class="a-price a-text-price"><span class="a-offscreen">$699.99</span></span></div>');
  assert.equal((await page.evaluate(readProductPage, pageRules.US)).priceText, '$499.99');
  await mkdir(path.join(temporary, 'screenshots', today), { recursive: true });
  await page.setViewportSize({ width: 600, height: 300 }); await page.setContent('<h1 style="font:40px sans-serif">Product page</h1>');
  await page.screenshot({ path: path.join(temporary, 'screenshots', evidence) }); await page.setViewportSize({ width: 1512, height: 1100 });

  const rows = page.locator('.data-table tbody tr');
  const rowCount = (n: number) => page.waitForFunction(n => document.querySelectorAll('.data-table tbody tr').length === n, n);
  const cell = (asin: string, day: string) => page.getByRole('button', { name: `${asin} ${day} 查看价格、活动、评分和评价记录` });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '前台监控', exact: true }).waitFor();
  for (const name of ['前台监控', '评论监控', '销量罗盘']) assert.equal(await page.locator('.main-nav').getByRole('button', { name, exact: true }).count(), 1);
  assert.equal(await page.locator('.main-nav [aria-current="page"]').innerText(), '前台监控');
  await rowCount(own.length);
  assert.equal(await page.locator('.restart-alert').count(), 0);
  assert.match(await page.locator('.page-heading .next-run').innerText(), /^下次巡检 /);
  // Without failures the line under the title only says when the next price check runs.
  assert.match(await page.locator('.finding').innerText(), /^下次巡检 [^·]+$/);
  assert.equal(await page.getByRole('button', { name: /^重采失败/ }).count(), 0);
  assert.match(await page.locator('.market-tabs').innerText(), /美国\s*4[\s\S]*德国\s*4/);
  assert.match(await page.locator('.side-toggle').innerText(), /我方\s*3\s*竞品\s*1/);

  // Day cells: the price, the change against yesterday, offer tags, strikethrough; compact notes list only what moved.
  const changed = cell(own[0], today);
  assert.equal(await changed.locator('.cell-price').innerText(), '$449.99−50.00');
  assert.equal(await changed.locator('.cell-price.promoted.changed').count(), 1);
  assert.equal(await changed.locator('.cell-sub s').innerText(), '$599.99');
  assert.deepEqual(await changed.locator('.offer-tag').allInnerTexts(), ['LD']);
  assert.match(await changed.locator('.cell-notes').innerText(), /BSR #1,200\s*▲300[\s\S]*评分 4.4 → 4.5[\s\S]*评论 \+12/);
  assert.equal(await page.locator('td.promotion-tone-ld').count(), 1);
  const steady = cell(own[1], today);
  assert.equal(await steady.locator('.cell-price').innerText(), '$299.99');
  assert.equal(await steady.locator('.no-offer').innerText(), '无活动');
  assert.equal(await steady.locator('.cell-notes').count(), 0);
  assert.equal(await page.locator('.data-table thead th').nth(1).innerText(), `${Number(today.slice(5, 7))}/${Number(today.slice(8))} 今天`);

  await page.getByRole('searchbox', { name: '搜索商品' }).fill(own[0]); await rowCount(1);
  await changed.click();
  const history = page.getByRole('dialog'); await history.waitFor();
  assert.match(await history.locator('h2').innerText(), new RegExp(`${today} · 采集记录`));
  const latest = history.locator('.history-card').first();
  assert.match(await latest.innerText(), /活动价[\s\S]*\$449\.99[\s\S]*List Price \$599\.99[\s\S]*Lightning Deal/);
  await latest.getByText('查看本次商品截图').click();
  await page.waitForFunction(() => { const image = document.querySelector<HTMLImageElement>('.history-card .evidence-image'); return Boolean(image?.complete && image.naturalWidth > 0); });
  await history.getByRole('button', { name: '关闭', exact: true }).click(); await history.waitFor({ state: 'detached' });
  await page.getByRole('searchbox', { name: '搜索商品' }).fill(''); await rowCount(own.length);
  await mkdir('output/acceptance', { recursive: true }); await page.screenshot({ path: 'output/acceptance/interface-overview.png' });

  // 选项: all fields, brand, BSR sort, day order, date range, export link and the caption.
  await page.getByRole('button', { name: '选项', exact: true }).click(); await page.locator('.table-options').waitFor();
  await page.getByRole('button', { name: '全部字段', exact: true }).click();
  assert.match(await steady.locator('.cell-notes').innerText(), /BSR #800[\s\S]*★ 4.6 · 800 评/);
  assert.match(await steady.locator('.price-label').innerText(), /^当天最低/);
  await page.getByRole('button', { name: '只看变化', exact: true }).click(); assert.equal(await steady.locator('.cell-notes').count(), 0);
  await page.getByLabel('按品牌筛选').selectOption('EASINE'); await rowCount(1);
  assert.match(await rows.first().innerText(), new RegExp(own[2]));
  await page.getByLabel('按品牌筛选').selectOption(''); await rowCount(own.length);
  assert.match(await rows.first().locator('.asin-link').innerText(), new RegExp(own[0]));
  await page.getByLabel('排序方式').selectOption('bsr');
  assert.deepEqual(await rows.locator('.asin-link').allInnerTexts(), [own[1], own[0], own[2]]);
  await page.getByLabel('排序方式').selectOption('default');
  await page.getByRole('button', { name: '最早在左', exact: true }).click();
  assert.match(await page.locator('.data-table thead th').last().innerText(), /今天$/);
  await page.getByRole('button', { name: '最新在左', exact: true }).click();
  assert.match(await page.locator('.data-table thead th').nth(1).innerText(), /今天$/);
  assert.equal(await page.getByLabel('结束日期').inputValue(), today);
  await page.getByLabel('开始日期').fill(yesterday);
  await page.waitForFunction(() => document.querySelectorAll('.data-table thead th').length === 3);
  const exportHref = await page.getByRole('link', { name: '导出 Excel' }).getAttribute('href') || '';
  assert.match(exportHref, new RegExp(`^/api/export\\?from=${yesterday}&to=${today}&archived=false&market=US&side=own&brand=$`));
  await page.getByRole('button', { name: '口径说明', exact: true }).click(); assert.match(await page.locator('.table-caption').innerText(), /BSR 取 Robotic Vacuums/);
  await page.getByRole('button', { name: '选项', exact: true }).click(); assert.equal(await page.locator('.table-options').count(), 0);

  await page.locator('.side-toggle').getByRole('button', { name: /^竞品/ }).click(); await rowCount(1);
  assert.match(await page.locator('.finding').innerText(), /^下次巡检 [^·]+$/);
  await page.getByRole('button', { name: '放大表格' }).click(); await page.locator('.table-section.table-focused').waitFor();
  await page.keyboard.press('Escape'); await page.locator('.table-section.table-focused').waitFor({ state: 'detached' });

  // 设置 menu: collection settings show what is stored; the watch list shows the paused German products.
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const menu = page.getByRole('menu');
  assert.match(await menu.getByRole('menuitem', { name: /关注清单/ }).innerText(), /关注清单\s*8/);
  assert.equal(await menu.getByRole('menuitem', { name: '账号管理' }).count(), 0);
  await menu.getByRole('menuitem', { name: '采集设置' }).click();
  const settings = page.getByRole('dialog'); await settings.waitFor();
  assert.equal(await settings.getByLabel('美国站配送邮编').inputValue(), '90003');
  assert.equal(await settings.getByLabel('德国站配送邮编').inputValue(), '10115');
  assert.equal(await settings.getByLabel('巡检基准时间').inputValue(), '08:30');
  assert.equal(await settings.getByLabel('价格巡检间隔').inputValue(), '4');
  await settings.getByText(/领星接口：未配置/).waitFor();
  await settings.getByRole('button', { name: '关闭', exact: true }).click(); await settings.waitFor({ state: 'detached' });
  await page.locator('.market-tabs').getByRole('button', { name: /^德国/ }).click(); await rowCount(german.length);
  assert.equal(await page.locator('.tiny-status', { hasText: '已暂停' }).count(), german.length);
  await page.getByRole('button', { name: '设置', exact: true }).click(); await page.getByRole('menuitem', { name: /关注清单/ }).click();
  const watch = page.getByRole('dialog'); await watch.waitFor();
  assert.match(await watch.locator('.manage-toolbar').innerText(), /德国站 · 已关注 4 \/ 50[\s\S]*监控中 0 · 已暂停 4/);
  for (const asin of german) assert.equal(await watch.locator('.manage-row').filter({ hasText: asin }).getByRole('button', { name: '启用', exact: true }).count(), 1);
  await watch.getByRole('button', { name: '关闭', exact: true }).click();

  await page.locator('.market-tabs').getByRole('button', { name: /^美国/ }).click(); await page.locator('.side-toggle').getByRole('button', { name: /^我方/ }).click(); await rowCount(own.length);
  for (const width of [390, 1512]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `horizontal page scroll at ${width}px`);
    if (width === 390) await page.screenshot({ path: 'output/acceptance/interface-mobile.png' });
  }
  assert.deepEqual(errors, []);
  await writeFile('output/acceptance/ui-check.json', JSON.stringify({ passed: true, cases: ['visible price fallback', 'top bar pages', 'finding line', 'market and side tabs', 'change-only day cells', 'search', 'history screenshot', 'all fields, brand, BSR sort, day order, date range, export link, caption', 'table focus', 'persisted settings', 'four German ASINs paused', 'mobile overflow', 'no browser errors'] }, null, 2));
  console.log('前台监控页面检查通过');
} finally { await browser?.close(); server.close(); store.close(); await rm(temporary, { recursive: true, force: true }); }
