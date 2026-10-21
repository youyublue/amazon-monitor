// Smoke check of the 评论监控 page in a real browser, on a temporary database (no Amazon, no real data/).
//   npm run build && node scripts/review-ui-check.ts
import { ReviewEvents } from '../server/review-events.ts';
import express from 'express';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { starShares } from '../server/review-domain.ts';
import { ReviewQueue } from '../server/review-queue.ts';
import { ReviewImageWorker } from '../server/review-images.ts';
import { reviewApi } from '../server/review-api.ts';
import { readReviewPage } from '../server/review-collector.ts';
import { dayInShanghai } from '../server/domain.ts';
import type { ReviewEntry, ReviewKind, ReviewSummary } from '../shared/reviews.ts';

const root = process.cwd(); const temporary = await mkdtemp(path.join(tmpdir(), 'review-ui-'));
const store = new Store(path.join(temporary, 'test.sqlite')); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
store.addProducts(['B0GDXV2KJ4', 'B0GGRSMXKN'], {}, 'ILIFE');
const asin = 'B0HB8ZSCD2'; const other = 'B0HB2HTNXQ'; reviews.addTarget(other, 'US', 'A30splus');
const now = Date.now(); const yesterdayAt = new Date(now - 86400000).toISOString(); const todayAt = new Date(now - 60000).toISOString(); const today = dayInShanghai(todayAt);
const shot = (target: string, mark: string) => `${today}/${target}-${mark.repeat(8)}-${mark.repeat(4)}-${mark.repeat(4)}-${mark.repeat(4)}-${mark.repeat(12)}.png`;
const reviewImage = shot(asin, 'a'); const distributionImage = shot(asin, 'b');
const filters = { sort: 'recent', reviewer: 'all_reviews', star: 'all_stars', media: 'all_contents', format: 'current_format' };
const summary = (target: string, ratings: number, written: number, capturedAt: string): ReviewSummary => ({ asin: target, capturedAt, average: 4.2, ratingsTotal: ratings, writtenTotal: written, ratingsRaw: `${ratings} global ratings`, writtenRaw: `${written} customer reviews`, stars: { '5': 60, '4': 20, '3': 5, '2': 10, '1': 5 }, filters, filtersVerified: true, ratingOnlyEstimate: ratings - written, image: distributionImage, warning: null });
const entry = (target: string, reviewId: string, kind: ReviewKind, rating: number, date: string, capturedAt: string): ReviewEntry => ({ asin: target, reviewId, author: `Author ${reviewId}`, title: `Title ${reviewId}`, body: `Body ${reviewId}`, rating, dateRaw: `Reviewed in the United States on ${date}`, date, variant: '', badges: kind === 'VINE' ? 'Amazon Vine Customer Review of Free Product' : kind === 'VP' ? 'Verified Purchase' : '', vine: kind === 'VINE', verifiedPurchase: kind === 'VP', kind, hasMedia: false, url: `https://www.amazon.com/gp/customer-reviews/${reviewId}`, capturedAt, image: reviewImage, warning: null });
// Yesterday R1, R2 and R4; today R1, R2 and the new 2-star R3, while R4 is gone (marked removed after the link check).
function record(target: string, at: string, ratings: number, written: number, list: [string, ReviewKind, number, string][]) {
  const run = reviews.createRun(target, 'manual', true); reviews.saveSummary(summary(target, ratings, written, at), run.id, 'ILIFE V2 Robot Vacuum');
  for (const [id, kind, rating, date] of list) reviews.saveEntry(entry(target, id, kind, rating, date, at), run.id);
  reviews.updateCoverage(run, 'complete'); reviews.updateRun({ ...run, status: 'completed', finishedAt: at });
}
record(asin, yesterdayAt, 100, 3, [['R1', 'VINE', 4, '2026-10-10'], ['R2', 'VP', 5, '2026-10-15'], ['R4', 'DIRECT', 5, '2026-10-05']]);
record(asin, todayAt, 104, 4, [['R1', 'VINE', 4, '2026-10-10'], ['R2', 'VP', 5, '2026-10-15'], ['R3', 'VP', 2, '2026-10-20']]);
store.db.prepare("UPDATE review_entries SET status='removed', linkStatus='gone', linkCheckedAt=? WHERE asin=? AND reviewId='R4'").run(todayAt, asin);
record(other, todayAt, 50, 1, [['R9', 'VP', 5, '2026-10-18']]);
const entries = reviews.entries(asin); const snapshot = reviews.snapshots(asin)[0];
const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { throw new Error('UI test does not collect Amazon'); } });
const images = new ReviewImageWorker(store, reviews, { async lookupImage() { return null; }, async close() {} }, async () => '');
const app = express(); app.use(express.json());
app.get('/api/dashboard', (req, res) => {
  const from = String(req.query.from); const to = String(req.query.to); const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  res.json({ products: store.products(), cells: store.daily(from, to), days, today: dayInShanghai(new Date()), settings: store.settings(), run: null, lastRun: store.lastRun(), reviewUnread: events.unreadCount(), account: null });
});
reviewApi(app, store, reviews, queue, images, temporary, events);
app.use(express.static(path.join(root, 'public'))); app.use(express.static(path.join(root, 'dist')));
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(400).json({ error: error.message }));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
const address = server.address() as { port: number }; const base = `http://127.0.0.1:${address.port}`;
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  const page = await browser.newPage({ viewport: { width: 1512, height: 1100 } }); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setContent(`<select id="sort-order-dropdown"><option value="recent">Most recent</option></select><select id="reviewer-type-dropdown"><option value="all_reviews">All reviewers</option></select><select id="star-count-dropdown"><option value="all_stars">All stars</option></select><select id="media-type-dropdown"><option value="all_contents">Text, image, video</option></select><div id="cm_cr-product_info"><a href="/dp/${asin}">ILIFE V2</a><span data-hook="rating-out-of-text">3.9 out of 5</span></div><span data-hook="total-review-count">4 global ratings</span><ul id="histogramTable"><li aria-label="5 stars represent 46% of rating">5 star 46%</li><li aria-label="3 stars represent 0% of rating">3 star 0%</li></ul><table id="histogramTable" style="display:none"></table><span data-hook="cr-filter-info-review-rating-count">3 customer reviews</span><ul id="cm_cr-review_list"><li id="RTEST" data-hook="review"><span class="a-profile-name">Reviewer</span><a data-hook="review-title"><i data-hook="review-star-rating"><span class="a-icon-alt">4.0 out of 5 stars</span></i><span>Title</span></a><span data-hook="review-date">Reviewed in the United States on September 21, 2026</span><span data-hook="avp-badge">Verified Purchase</span><span data-hook="review-body"><div class="video-block" style="display:none">The media could not be loaded.</div><span>I mention Vine in the body.<br/>Second line.</span></span></li></ul>`);
  const dom = await page.evaluate(readReviewPage); assert.equal(starShares(dom.histogram)['5'], 46); assert.equal(starShares(dom.histogram)['3'], 0); assert.equal(dom.entries[0].title, 'Title'); assert.equal(dom.entries[0].badges, 'Verified Purchase'); assert.equal(dom.entries[0].body, 'I mention Vine in the body.\nSecond line.'); assert.equal(dom.entries[0].hasMedia, true); assert.equal(dom.productAsin, asin); assert.equal(dom.filters.star, 'all_stars');
  // Screenshots the review API serves from the temporary directory.
  for (const [file, width, height] of [[reviewImage, 600, 200], [distributionImage, 400, 300]] as const) {
    await mkdir(path.join(temporary, 'review-screenshots', today), { recursive: true });
    await page.setViewportSize({ width, height }); await page.setContent(`<h1 style="font:32px sans-serif">${file}</h1>`); await page.screenshot({ path: path.join(temporary, 'review-screenshots', file) });
  }
  await page.setViewportSize({ width: 1512, height: 1100 });
  await page.goto(base, { waitUntil: 'networkidle' }); await page.getByRole('heading', { name: '每日总览', exact: true }).waitFor();
  await page.locator('.main-nav').getByRole('button', { name: '评论监控', exact: true }).click(); await page.getByRole('heading', { name: '评论监控', exact: true }).waitFor();
  assert.equal(await page.locator('.main-nav [aria-current="page"]').innerText(), '评论监控');
  const detail = page.locator(`#review-detail-${asin}`);
  await detail.locator('.review-card').first().waitFor();
  await page.waitForFunction(() => /全部留存 2/.test(document.querySelector('.reviews-content .finding')?.textContent || ''));
  assert.match(await page.locator('.reviews-content .finding').innerText(), /^下次采集 (今天|明天) \d\d:\d\d · 最近 .+：全部留存 2 · 部分 0$/);
  assert.match(await page.locator('.rv-toolbar').innerText(), /美国站\s*2/);

  // Product cards: one per US target, with totals, changes and attention chips.
  const cards = page.locator('.rv-card'); assert.equal(await cards.count(), 2);
  const card = cards.filter({ hasText: asin });
  assert.equal(await card.getAttribute('aria-pressed'), 'true');
  assert.match(await card.locator('.rv-metrics').innerText(), /ratings\s*104\s*\+4\s*文字评论\s*4\s*\+1\s*点星（估算）\s*100\s*\+3/);
  assert.deepEqual(await card.locator('.rv-chip').allInnerTexts(), ['差评 1', '已掉评 1']);
  assert.match(await card.locator('.rv-card-foot').innerText(), new RegExp(`最新评论 ${snapshot.latestReviewDate}`));

  // Detail: stat grid, attention list, calendar and the review list.
  assert.match(await detail.locator('.rv-detail-head p').innerText(), new RegExp(`${asin} · 美国站`));
  const stats = detail.locator('.stat-grid > div');
  assert.equal(await stats.nth(0).locator('strong').innerText(), String(snapshot.ratingsTotal));
  assert.match(await stats.nth(0).locator('small').innerText(), /当日变化 \+4/);
  assert.match(await stats.nth(1).innerText(), /本机已留存 4 条 · 其中 Vine 1 条/);
  assert.equal(await stats.nth(3).locator('strong').innerText(), '1'); assert.equal(await stats.nth(4).locator('strong').innerText(), '1');
  assert.equal(await detail.locator('.stat-alert').count(), 2);
  assert.equal(await detail.locator('.review-latest-date').innerText(), snapshot.latestReviewDate);
  const attention = detail.locator('.review-attention .attention-row');
  assert.equal(await attention.count(), 2);
  assert.match(await attention.nth(0).innerText(), /已掉评[\s\S]*Title R4/); assert.match(await attention.nth(1).innerText(), /差评[\s\S]*2★[\s\S]*Title R3/);
  const calendar = detail.locator('.rv-cal');
  const todayCell = calendar.locator('.rv-cal-cell.today');
  assert.equal(await todayCell.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await todayCell.locator('.rv-cal-lines i').allInnerTexts(), ['ratings +4', '文字 +1', '点星 +3']);
  assert.match(await calendar.locator('.rv-cal-day').innerText(), /综合评分\s*4.2 ★[\s\S]*ratings\s*104 \+4/);
  await calendar.getByRole('button', { name: '列表', exact: true }).click();
  assert.equal(await calendar.locator('.review-daily-scroll th').nth(1).innerText(), '综合评分');
  assert.equal(await calendar.locator('.review-daily-scroll tbody tr').first().locator('td').nth(1).innerText(), `${snapshot.average!.toFixed(1)} ★`);
  await calendar.getByRole('button', { name: '日历', exact: true }).click(); await calendar.locator('.rv-cal-grid').waitFor();
  assert.equal(await detail.locator('.review-card').count(), entries.length);
  assert.equal(await detail.locator('.review-card.status-removed').count(), 1);
  await detail.getByRole('button', { name: /^VP · 已验证购买/ }).click(); assert.equal(await detail.locator('.review-card').count(), entries.filter(e => e.kind === 'VP').length);
  await detail.getByRole('button', { name: /^全部 \d/ }).click(); assert.equal(await detail.locator('.review-card').count(), entries.length);
  await detail.getByLabel('按状态筛选').selectOption('removed'); assert.equal(await detail.locator('.review-card').count(), 1);
  await detail.getByLabel('按状态筛选').selectOption('all');
  await detail.getByLabel('按星级筛选').selectOption('negative'); assert.equal(await detail.locator('.review-card').count(), 1);
  await detail.getByLabel('按星级筛选').selectOption('all');
  await attention.nth(1).click(); await page.locator(`#review-${asin}-R3.review-highlight`).waitFor();

  // Other product: its own detail and reviews; then back.
  await cards.filter({ hasText: other }).click();
  await page.locator(`#review-detail-${other} .review-card`).first().waitFor();
  assert.equal(await page.locator('.review-card').count(), reviews.entries(other).length);
  await cards.filter({ hasText: asin }).click(); await detail.locator('.review-card').first().waitFor();
  assert.equal(await detail.locator('.stat-grid strong').first().innerText(), String(snapshot.ratingsTotal));

  // Evidence: review screenshot, capture history, distribution screenshot at no more than its own width.
  const first = detail.locator('.review-card').filter({ hasText: 'Title R1' });
  await first.locator('summary').click();
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.review-card .evidence-image')].some(img => img.complete && img.naturalWidth > 0));
  await first.getByRole('button', { name: '读取历史截图', exact: true }).click();
  await first.locator('.capture-links > div').first().waitFor(); assert.equal(await first.locator('.capture-links > div').count(), 2);
  const starPositions = await detail.locator('.star-bars > div').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().top - row.parentElement!.getBoundingClientRect().top)));
  await detail.getByText('查看原始分布截图', { exact: true }).click(); await page.waitForFunction(() => { const img = document.querySelector<HTMLImageElement>('.review-distribution .evidence-image'); return Boolean(img?.complete && img.naturalWidth); });
  const imageSize = await detail.locator('.review-distribution .evidence-image').evaluate(img => ({ width: img.getBoundingClientRect().width, naturalWidth: (img as HTMLImageElement).naturalWidth }));
  assert.ok(imageSize.width <= imageSize.naturalWidth + 2, 'distribution screenshot must not be enlarged beyond its original width');
  assert.deepEqual(await detail.locator('.star-bars > div').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().top - row.parentElement!.getBoundingClientRect().top))), starPositions);
  await first.locator('summary').click();
  await mkdir('output/acceptance', { recursive: true }); await page.screenshot({ path: 'output/acceptance/reviews-desktop.png', fullPage: true });
  // Unknown paths cannot expose profile files, even if the basename is requested.
  assert.equal((await page.request.get(`${base}/api/reviews/image?file=../../review-browser-profile/Cookies`)).status(), 404);

  // A German target with a SKU: the 德国站 tab opens on it; rename, then pause.
  await page.getByRole('button', { name: '新增 ASIN', exact: true }).click(); await page.getByLabel('新增评论 ASIN').fill('B000000001'); await page.getByLabel('评论站点').selectOption('DE'); await page.getByLabel('自定义 SKU 名称').fill('TEST-DE'); await page.getByRole('button', { name: '添加', exact: true }).click();
  const added = page.locator('#review-detail-B000000001'); await added.locator('.rv-detail-head p').getByText(/TEST-DE · 德国站/).waitFor();
  assert.equal(await page.locator('.rv-toolbar [aria-pressed="true"]').innerText().then(t => t.replace(/\s+/g, '')), '德国站1');
  assert.equal(reviews.targets().find(t => t.asin === 'B000000001')?.market, 'DE');
  assert.equal(reviews.targets().find(t => t.asin === 'B000000001')?.sku, 'TEST-DE');
  assert.match(await added.locator('.review-detail-actions a').getAttribute('href') || '', /amazon\.de\/dp\/B000000001/);
  await added.getByRole('button', { name: '编辑名称', exact: true }).click(); await page.getByLabel('编辑 SKU 名称').fill('TEST-DE-2'); await page.getByRole('button', { name: '保存', exact: true }).click();
  await added.locator('.rv-detail-head p').getByText(/TEST-DE-2/).waitFor();
  await added.getByRole('button', { name: '暂停自动记录', exact: true }).click(); await added.getByRole('button', { name: '启用自动记录', exact: true }).waitFor();
  assert.equal(reviews.targets().find(t => t.asin === 'B000000001')?.active, false);
  assert.match(await page.locator('.rv-card.paused').innerText(), /已暂停/);

  await page.locator('.rv-toolbar').getByRole('button', { name: /^美国站/ }).click(); await cards.filter({ hasText: asin }).click();
  await detail.locator('.review-card').first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: 'output/acceptance/reviews-mobile.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'horizontal page scroll at 390px');
  await page.locator('.main-nav').getByRole('button', { name: '每日总览', exact: true }).click(); await page.getByRole('heading', { name: '每日总览', exact: true }).waitFor();
  await page.waitForFunction(n => document.querySelectorAll('.data-table tbody tr').length === n, store.products().length);
  assert.deepEqual(errors, []);
  await writeFile('output/acceptance/review-ui-check.json', JSON.stringify({ passed: true, asin, storedReviews: entries.length, cases: ['DOM filter and badge extraction', 'health line', 'product cards with changes and chips', 'stat grid and attention list', 'calendar and list view', 'kind, status and star filters', 'attention jumps to the review', 'switching products', 'review and distribution images', 'capture history', 'German target add, rename and pause', 'image path guard', 'mobile width', 'overview navigation', 'no browser errors'] }, null, 2));
  console.log('评论监控页面检查通过');
} finally { await browser?.close(); await images.stop(); await queue.stop(); await new Promise<void>(resolve => server.close(() => resolve())); store.close(); await rm(temporary, { recursive: true, force: true }); }
