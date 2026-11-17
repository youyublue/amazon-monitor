// Smoke check of the 销量 page in a real browser, on a temporary database (no LingXing, no Amazon).
//   npm run build && node scripts/sales-ui-check.ts
import express from 'express';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewEvents } from '../server/review-events.ts';
import { SalesStore, salesMetrics } from '../server/sales.ts';
import { salesApi } from '../server/sales-api.ts';
import { dayInShanghai } from '../server/domain.ts';
import { localDay, shiftDay } from '../shared/sales.ts';

const root = process.cwd(); const temporary = await mkdtemp(path.join(tmpdir(), 'sales-ui-'));
const store = new Store(path.join(temporary, 'test.sqlite')); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
const sales = new SalesStore(store.db);
store.addProducts(['B0F4DKGRDN', 'B0G5YDVR99']); store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' }); store.updateProduct('B0G5YDVR99', { brand: 'ILIFE' });
const today = localDay('US', new Date()); const yesterday = shiftDay(today, -1);
for (let i = 0; i < 30; i++) {
  const day = shiftDay(today, -i);
  sales.save('US', 'B0F4DKGRDN', day, salesMetrics({ volume: day >= shiftDay(yesterday, -2) ? 2 : 40, amount: '4000', spend: '400', sessions: 500, available_days: 30, currency_code: 'USD' }));
  sales.save('US', 'B0G5YDVR99', day, salesMetrics({ volume: 20, amount: '2000', spend: '200', sessions: 300, available_days: 12, currency_code: 'USD' }));
}
sales.save('US', 'B0F4DKGRDN', shiftDay(today, -65), salesMetrics({ volume: 5, amount: '500', currency_code: 'USD' }));
sales.save('US', 'B0F4DKGRDN', shiftDay(today, -350), salesMetrics({ volume: 3, amount: '300', currency_code: 'USD' }));
// The last refresh succeeded today, a later one failed: the header shows both.
sales.setState({ markets: { US: { lastSuccess: new Date().toISOString(), lastError: '领星接口错误' } }, notified: {} });
const app = express(); app.use(express.json());
app.get('/api/dashboard', (req, res) => {
  const from = String(req.query.from); const to = String(req.query.to); const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  res.json({ products: store.products(), cells: store.daily(from, to), days, today: dayInShanghai(new Date()), settings: store.settings(), run: null, lastRun: null, reviewUnread: events.unreadCount(), account: null });
});
salesApi(app, { store, reviews, sales, sync: { busy: false, refresh: async () => {} }, dataDir: temporary });
app.use(express.static(path.join(root, 'public'))); app.use(express.static(path.join(root, 'dist')));
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(400).json({ error: error.message }));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  for (const width of [1440, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } }); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '销量罗盘', exact: true }).click();
    await page.getByRole('heading', { name: '销量罗盘', exact: true }).waitFor();
    const cards = page.locator('.sales-alert');
    await cards.first().waitFor();
    assert.match(await page.locator('.sales-content .page-heading p').innerText(), /领星更新失败：领星接口错误.*上次成功/);
    const text = await cards.allInnerTexts();
    assert.ok(text.some(t => t.includes('销量突然下跌') && t.includes('近 3 天日均 2 件，平时 40 件')), text.join('\n'));
    assert.ok(text.some(t => t.includes('库存不够') && t.includes('FBA 可售约 12 天')), text.join('\n'));
    assert.match(await page.locator('.sales-tabs').innerText(), /美国站\s*⚠\s*2/);
    assert.match(await page.locator('.sales-nav [aria-label="平台"]').innerText(), /亚马逊[\s\S]*沃尔玛/);
    assert.equal(await page.locator('.sales-table tbody tr').count(), 2);
    await page.getByRole('button', { name: '热力表', exact: true }).click();
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 14);
    assert.match(await page.locator('.sales-heat thead').innerText(), /进行中/);
    await page.getByRole('button', { name: '近30天', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.sales-heat thead th.sales-day').length === 30);
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 30);
    await page.waitForFunction(() => { const el = document.querySelector('.sales-heat-scroll'); return el && el.scrollWidth > el.clientWidth && el.scrollLeft > 0; });
    for (const days of [91, 366]) await page.route(`**/api/sales?market=US&days=${days}`, async route => {
      await new Promise(resolve => setTimeout(resolve, 250)); await route.continue();
    });
    const controls = page.locator('.sales-heat-controls'); await controls.scrollIntoViewIfNeeded();
    const top = () => controls.evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await page.getByRole('button', { name: '近90天·按周', exact: true }).click();
    await page.locator('.sales-heat-scroll[aria-busy="true"]').waitFor();
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 30);
    assert.ok(Math.abs((await top()) - before) < 8, `range controls moved while loading 90 days at ${width}px: ${before} → ${await top()}`);
    await page.waitForFunction(() => document.querySelectorAll('.sales-heat thead th.sales-day').length === 13);
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 13);
    assert.ok(Math.abs((await top()) - before) < 8, `range controls moved after loading 90 days at ${width}px: ${before} → ${await top()}`);
    await page.getByRole('button', { name: '近1年·按月', exact: true }).click();
    await page.locator('.sales-heat-scroll[aria-busy="true"]').waitFor();
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 13);
    assert.ok(Math.abs((await top()) - before) < 8, `range controls moved while loading one year at ${width}px: ${before} → ${await top()}`);
    await page.waitForFunction(() => document.querySelectorAll('.sales-heat thead th.sales-day').length === 12);
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 12);
    assert.ok(Math.abs((await top()) - before) < 8, `range controls moved after loading one year at ${width}px: ${before} → ${await top()}`);
    let requests = 0; page.on('request', request => { if (request.url().includes('/api/sales?')) requests++; });
    await page.getByRole('button', { name: '近14天', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.sales-heat thead th.sales-day').length === 14);
    assert.equal(await page.locator('.sales-heat thead th.sales-day').count(), 14);
    await page.getByRole('button', { name: '近90天·按周', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.sales-heat thead th.sales-day').length === 13);
    assert.equal(requests, 0, 'loaded history should be reused without another request');
    await page.getByRole('button', { name: '近14天', exact: true }).click();
    // The total row also sums the last 7 days and compares them with the 7 before.
    const totalCells = await page.locator('.sales-total td').allInnerTexts();
    assert.match(totalCells.at(-2) || '', /^\d[\d,]*$/); assert.match(totalCells.at(-1) || '', /[▲▼—]/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `horizontal page scroll at ${width}px`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('销量页面检查通过');
} finally { await browser?.close(); server.close(); store.close(); await rm(temporary, { recursive: true, force: true }); }
