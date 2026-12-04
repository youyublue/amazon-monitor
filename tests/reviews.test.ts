import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { allReviewFilters, exactReviewCount, expandAllReviews, reviewSlot, ratingOnlyEstimate, reviewDate, reviewKind, reviewStars, reviewUrl, safeReviewImage, starShares, verifiedPurchase } from '../server/review-domain.ts';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewQueue } from '../server/review-queue.ts';
import { Queue } from '../server/queue.ts';
import { resolveReviewSelection, reviewRetention, type ReviewEntry, type ReviewPage, type ReviewSummary } from '../shared/reviews.ts';

const asin = 'B0HB8ZSCD2';
const filters = { sort: 'recent', reviewer: 'all_reviews', star: 'all_stars', media: 'all_contents', format: null };
const image = '2026-09-26/B0HB8ZSCD2-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png';
function summary(ratings = 4, written = 3, capturedAt = '2026-09-26T01:00:00Z'): ReviewSummary {
  return { asin, capturedAt, average: 3.9, ratingsTotal: ratings, writtenTotal: written, ratingsRaw: `${ratings} global ratings`, writtenRaw: `${written} customer reviews`, stars: { '5': 46, '4': 27, '3': 0, '2': 27, '1': 0 }, filters, filtersVerified: true, ratingOnlyEstimate: ratings - written, image, warning: null };
}
function entry(reviewId = 'R36T3DRMWYIATO', date = '2026-09-21'): ReviewEntry {
  return { asin, reviewId, author: 'A.L', title: 'Good but not great!', body: 'Review body', rating: 4, dateRaw: 'Reviewed in the United States on September 21, 2026', date, variant: '', badges: 'Amazon Vine Customer Review of Free Product', vine: true, verifiedPurchase: false, kind: 'VINE', hasMedia: false, url: `https://www.amazon.com/gp/customer-reviews/${reviewId}`, capturedAt: '2026-09-26T01:00:00Z', image, warning: null };
}
function page(entries: ReviewEntry[], hasNext = false, written = entries.length): ReviewPage { return { status: 'ready', title: 'ILIFE V2', entries, hasNext, listLoaded: true, summary: summary(4, written) }; }

test('review scope is all reviewers, all stars and all content; abbreviated totals stay unknown', () => {
  const url = new URL(reviewUrl(asin, 2));
  assert.equal(url.searchParams.get('filterByStar'), 'all_stars'); assert.equal(url.searchParams.get('formatType'), 'current_format');
  assert.equal(allReviewFilters(filters), true); assert.equal(allReviewFilters({ ...filters, star: 'five_star' }), false);
  assert.equal(allReviewFilters({ ...filters, format: 'current_format' }), true); assert.equal(allReviewFilters({ ...filters, format: 'all_formats' }), false);
  assert.equal(exactReviewCount('4 global ratings', 'ratings'), 4); assert.equal(exactReviewCount('1,800 customer reviews', 'reviews'), 1800);
  for (const raw of ['1.8k ratings', '1,80 ratings', 'about 4 ratings', '3 customer reviews']) assert.equal(exactReviewCount(raw, 'ratings'), null);
  assert.equal(ratingOnlyEstimate(summary()), 1); assert.equal(ratingOnlyEstimate({ ...summary(), filtersVerified: false }), null);
  assert.equal(ratingOnlyEstimate(summary(2, 3)), null);
  assert.equal(safeReviewImage(image), true); assert.equal(safeReviewImage('../../review-browser-profile/Cookies'), false);
});
test('review overview lists every target with its latest snapshot and distinct saved reviews', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const second = 'B0HB2HTNXQ'; reviews.addTarget(second, 'US', 'A30splus');
    const run = reviews.createRun(asin, 'manual', true);
    reviews.saveSummary(summary(), run.id, 'ILIFE V2');
    reviews.saveEntry(entry(), run.id);
    reviews.updateCoverage(run, 'complete');
    const rows = reviews.overview();
    assert.deepEqual(new Set(rows.map(row => row.target.asin)), new Set([asin, second]));
    assert.equal(rows.find(row => row.target.asin === asin)?.snapshot?.ratingsTotal, 4);
    assert.equal(rows.find(row => row.target.asin === asin)?.storedReviews, 1);
    assert.equal(rows.find(row => row.target.asin === second)?.snapshot, null);
    assert.equal(rows.find(row => row.target.asin === second)?.storedReviews, 0);
  } finally { store.close(); }
});
test('German targets keep their marketplace and SKU; German review text is parsed without guessing', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const germanAsin = 'B0H4PYWXWZ';
  try {
    reviews.addTarget(germanAsin, 'DE', 'S90-DE');
    assert.equal(reviews.targets().find(t => t.asin === germanAsin)?.market, 'DE');
    assert.equal(reviews.targets().find(t => t.asin === germanAsin)?.sku, 'S90-DE');
    reviews.addTarget(germanAsin);
    assert.equal(reviews.targets().find(t => t.asin === germanAsin)?.market, 'DE');
    assert.equal(new URL(reviewUrl(germanAsin, 2, 'DE')).hostname, 'www.amazon.de');
    const run = reviews.createRun(germanAsin, 'manual', true);
    assert.equal(run.market, 'DE');
    assert.equal(exactReviewCount('3.646 globale Bewertungen', 'ratings'), 3646);
    assert.equal(exactReviewCount('3 Kundenrezensionen', 'reviews'), 3);
    assert.equal(exactReviewCount('1 weltweite Bewertung', 'ratings'), 1);
    assert.equal(exactReviewCount('3,6k globale Bewertungen', 'ratings'), null);
    assert.equal(reviewStars('4,5 von 5 Sternen'), 4.5);
    assert.equal(reviewDate('Bewertet in Deutschland am 9. Juni 2025'), '2025-06-09');
    assert.equal(reviewDate('Rezension aus Deutschland vom 4. April 2024'), '2024-04-04');
    assert.equal(reviewKind('Verifizierter Kauf', 'Text', ''), 'VP');
    assert.equal(reviewKind('Amazon Vine Kundenrezension eines kostenlosen Produkts', 'Text', ''), 'VINE');
    assert.throws(() => reviews.updateTargetDetails(germanAsin, { market: 'US' }), /Kommentar|Historie|历史/);
    reviews.updateTargetDetails(germanAsin, { sku: 'S90-DE-2' });
    assert.equal(reviews.targets().find(t => t.asin === germanAsin)?.sku, 'S90-DE-2');
    assert.throws(() => reviews.addTarget('B000000002', 'FR' as 'US'), /美国、德国、日本或墨西哥站/);
    assert.throws(() => reviews.addTarget('B000000002', 'US', 'X'.repeat(81)), /80/);
  } finally { store.close(); }
});
test('Japanese and Mexican targets are supported; their review text is parsed from the real page wording', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    reviews.addTarget('B06XCPQTBS', 'JP'); reviews.addTarget('B0CQNWC778', 'MX');
    assert.deepEqual(reviews.targets().filter(t => t.market !== 'US').map(t => `${t.asin}:${t.market}`).sort(), ['B06XCPQTBS:JP', 'B0CQNWC778:MX']);
    assert.equal(new URL(reviewUrl('B06XCPQTBS', 1, 'JP')).hostname, 'www.amazon.co.jp');
    assert.equal(new URL(reviewUrl('B0CQNWC778', 1, 'MX')).hostname, 'www.amazon.com.mx');
    assert.deepEqual(reviews.importTargets([{ asin: 'B0D66LJV5Z', market: 'JP' }, { asin: 'B0DXPXTD87', market: 'MX' }, { asin: 'B000000009', market: 'FR' }]), ['B0D66LJV5Z', 'B0DXPXTD87']);
  } finally { store.close(); }
  // Japan
  assert.equal(exactReviewCount('3,604 件のグローバル評価', 'ratings'), 3604);
  assert.equal(exactReviewCount('3,604グローバルレーティング', 'ratings'), 3604);
  assert.equal(exactReviewCount('5つ星の中3.8つ、174件の評価', 'ratings'), 174);
  assert.equal(exactReviewCount('5つ星の中4.2つ、3,604件の評価', 'ratings'), 3604);
  assert.equal(exactReviewCount('5つ星の中4.2つ、3.6万件の評価', 'ratings'), null);
  assert.equal(exactReviewCount('1,667件の一致するカスタマーレビュー', 'reviews'), 1667);
  assert.equal(exactReviewCount('3.6万件のグローバル評価', 'ratings'), null);
  assert.equal(reviewStars('5つ星のうち1.0'), 1);
  assert.equal(reviewStars('5つ星の中3.8つ、174件の評価'), 3.8);
  assert.equal(reviewStars('星5つ中4つ'), 4);
  assert.equal(reviewStars('4.1/5'), 4.1);
  assert.equal(reviewStars('5つのうち4.1つ'), 4.1);
  assert.equal(reviewDate('2026年10月14日に日本でレビュー済み'), '2026-10-14');
  // Amazon.de/.co.jp/.com.mx in English (the ego browser's account language): day before month.
  assert.equal(reviewDate('Reviewed in Germany on 20 October 2026'), '2026-10-20');
  assert.equal(reviewDate('Reviewed in Mexico on 3 May 2025'), '2025-05-03');
  assert.equal(reviewDate('Reviewed in Japan on 31 February 2026'), null);
  assert.equal(reviewDate('2025年5月3日にアメリカ合衆国でレビュー済み'), '2025-05-03');
  assert.equal(reviewDate('2026年2月30日に日本でレビュー済み'), null);
  assert.equal(reviewKind('色: ホワイトAmazonで購入', 'テキスト', ''), 'VP');
  assert.equal(verifiedPurchase('Amazonで購入'), true);
  assert.equal(reviewKind('Vineメンバーのカスタマーレビュー（無料商品）', 'テキスト', ''), 'VINE');
  assert.equal(reviewKind('Amazon Vine先取りプログラムカスタマーによる無料商品のレビュー (詳細)', '本文', 'タイトル'), 'VINE');
  assert.deepEqual(starShares(['レビューの50％に星5つが付いています。', 'レビューの27%に星4つがついています', 'レビューの13％に星3つが付いています。']), { '5': 50, '4': 27, '3': 13, '2': null, '1': null });
  assert.deepEqual(starShares(['星5つは、レーティングの45%を表します', '星4つは、レーティングの24%を表します', '星1つは、レーティングの14%を表します']), { '5': 45, '4': 24, '3': null, '2': null, '1': 14 });
  // Mexico
  assert.equal(exactReviewCount('2,023 calificaciones globales', 'ratings'), 2023);
  assert.equal(exactReviewCount('1 calificación global', 'ratings'), 1);
  assert.equal(exactReviewCount('453 coincidencias de opiniones de clientes', 'reviews'), 453);
  assert.equal(exactReviewCount('12 opiniones de clientes', 'reviews'), 12);
  assert.equal(reviewStars('3.0 de 5 estrellas'), 3);
  assert.equal(reviewStars('4.3 de 5'), 4.3);
  assert.equal(reviewDate('Comentado en México el 15 de octubre de 2026'), '2026-10-15');
  assert.equal(reviewDate('Calificado en Estados Unidos el 3 de mayo de 2025'), '2025-05-03');
  assert.equal(reviewDate('Reseñado en México el 1 de septiembre de 2026'), '2026-09-01');
  assert.equal(reviewKind('Color: DoradoCompra verificada', 'Texto', ''), 'VP');
  assert.equal(verifiedPurchase('Compra verificada'), true);
  assert.equal(reviewKind('Reseña de cliente de Amazon Vine de un producto gratuito', 'Texto', ''), 'VINE');
  assert.deepEqual(starShares(['El 67% de las reseñas tienen 5 estrellas', 'El 18% de las reseñas tienen 4 estrellas']), { '5': 67, '4': 18, '3': null, '2': null, '1': null });
  // English and German histograms still read the same way
  assert.deepEqual(starShares(['5 stars represent 71% of rating', '4 Sterne machen 12 % aller Bewertungen aus']), { '5': 71, '4': 12, '3': null, '2': null, '1': null });
  // amazon.de labels its histogram share-first, even when the page itself is shown in English
  assert.deepEqual(starShares(['66 Prozent der Bewertungen haben 5 Sterne', '7 Prozent der Bewertungen haben 1 Sterne', '17 percent of reviews have 4 stars']), { '5': 66, '4': 17, '3': null, '2': null, '1': 7 });
  assert.equal(verifiedPurchase('Verified Purchase'), true); assert.equal(verifiedPurchase('Verifizierter Kauf'), true); assert.equal(verifiedPurchase('Vine'), false);
});
test('existing review targets migrate to US without losing their records', () => {
  const store = new Store(':memory:');
  try {
    store.db.exec("CREATE TABLE review_targets (asin TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL)");
    store.db.prepare('INSERT INTO review_targets VALUES(?,?,?,?)').run(asin, 'Existing review item', 1, '2026-09-20T00:00:00Z');
    store.db.prepare("INSERT INTO meta VALUES('review-seeded-v1','true')").run();
    const reviews = new ReviewStore(store.db);
    assert.deepEqual(reviews.targets().map(t => ({ asin: t.asin, market: t.market, sku: t.sku, image: t.image, title: t.title })), [{ asin, market: 'US', sku: '', image: null, title: 'Existing review item' }]);
    assert.equal(reviews.createRun(asin, 'manual', true).market, 'US');
  } finally { store.close(); }
});
test('German review runs and login browser use the selected marketplace', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const germanAsin = 'B0H4PYWXWZ';
  reviews.addTarget(germanAsin, 'DE');
  const seen: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async capture(_asin, _page, _silent, market) { seen.push(`capture:${market}`); return { status: 'login', title: '', summary: null, entries: [], hasNext: false, listLoaded: false }; }, async openForLogin(_asin, _page, market) { seen.push(`login:${market}`); }, async close() {} });
  try {
    queue.start(germanAsin); await queue.processing;
    await queue.openBrowser(germanAsin);
    assert.deepEqual(seen, ['capture:DE', 'login:DE']);
  } finally { await queue.stop(); store.close(); }
});
test('only explicit badges classify VP or Vine; body mentions are not badges; dates stay raw if unknown', () => {
  assert.equal(reviewKind('Amazon Vine Customer Review of Free Product', 'text', 'title'), 'VINE');
  assert.equal(reviewKind('Verified Purchase', 'text', 'title'), 'VP');
  assert.equal(reviewKind('', 'I am a Vine reviewer', 'title'), 'DIRECT');
  assert.equal(reviewKind('', '', ''), 'UNKNOWN');
  assert.equal(reviewDate('Reviewed in the United States on September 21, 2026'), '2026-09-21'); assert.equal(reviewDate('yesterday'), null);
});
test('first rating-only total is a baseline; later increments retain discovery dates and latest written date across restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'review-store-')); let store = new Store(path.join(dir, 'monitor.sqlite'));
  try {
    let reviews = new ReviewStore(store.db);
    const first = reviews.createRun(asin, 'manual', true); reviews.saveSummary(summary(), first.id, 'ILIFE V2'); reviews.saveEntry(entry(), first.id); reviews.updateCoverage(first, 'complete'); reviews.updateRun({ ...first, status: 'completed' });
    assert.equal(reviews.snapshots(asin)[0].ratingOnlyEstimate, 1); assert.equal(reviews.snapshots(asin)[0].ratingOnlyDelta, null);
    const second = reviews.createRun(asin, 'manual', true); reviews.saveSummary(summary(5, 3, '2026-09-27T01:00:00Z'), second.id, 'ILIFE V2'); reviews.saveEntry({ ...entry(), capturedAt: '2026-09-27T01:00:00Z' }, second.id); reviews.updateCoverage(second, 'complete'); reviews.updateRun({ ...second, status: 'completed' });
    assert.equal(reviews.snapshots(asin)[0].day, '2026-09-27'); assert.equal(reviews.snapshots(asin)[0].ratingsDelta, 1); assert.equal(reviews.snapshots(asin)[0].ratingOnlyDelta, 1); assert.equal(reviews.snapshots(asin)[0].latestReviewDate, '2026-09-21');
    const again = reviews.createRun(asin, 'manual', true); reviews.saveSummary(summary(5, 3, '2026-09-27T02:00:00Z'), again.id, 'ILIFE V2'); reviews.updateRun({ ...again, status: 'completed' });
    assert.equal(reviews.snapshots(asin)[0].ratingsDelta, 0); assert.equal(reviews.days(asin)[0].ratingsDelta, 1); assert.equal(reviews.days(asin)[0].ratingOnlyDelta, 1);
    store.close(); store = new Store(path.join(dir, 'monitor.sqlite')); reviews = new ReviewStore(store.db);
    assert.equal(reviews.entries(asin).length, 1); assert.equal(reviews.captures(asin, entry().reviewId).length, 2); assert.equal(reviews.entries(asin)[0].firstSeen, entry().capturedAt); assert.equal(reviews.snapshots(asin).length, 3);
    reviews.updateTarget(asin, false); assert.equal(reviews.entries(asin).length, 1);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('ratings changes remain available when written total is missing; downwards revisions are preserved', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    for (const s of [summary(), { ...summary(5), writtenTotal: null, ratingOnlyEstimate: null, capturedAt: '2026-09-27T01:00:00Z' }, summary(4, 3, '2026-09-28T01:00:00Z')]) {
      const run = reviews.createRun(asin, 'manual', true); reviews.saveSummary(s, run.id, ''); reviews.updateRun({ ...run, status: 'completed' });
    }
    const snapshots = reviews.snapshots(asin); assert.equal(snapshots[1].ratingsDelta, 1); assert.equal(snapshots[1].ratingOnlyDelta, null); assert.equal(snapshots[0].ratingsDelta, -1); assert.equal(snapshots[0].writtenDelta, null);
  } finally { store.close(); }
});
test('all pages are saved with stable IDs, and a second capture adds screenshots without duplicating reviews', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); let closed = 0;
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() { closed++; }, async capture(_asin, number) { return number === 1 ? page([entry()], true, 2) : page([entry('RSECOND', '2026-09-16')], false, 2); } });
  try {
    queue.start(asin); await queue.processing; assert.equal(reviews.lastRun(asin)?.status, 'completed'); assert.equal(reviews.entries(asin).length, 2); assert.equal(reviews.snapshots(asin)[0].latestReviewDate, '2026-09-21');
    queue.start(asin); await queue.processing; assert.equal(reviews.lastRun(asin)?.newReviews, 0); assert.equal(reviews.entries(asin).length, 2); assert.equal(reviews.captures(asin, entry().reviewId).length, 2); assert.equal(closed, 2);
  } finally { await queue.stop(); store.close(); }
});
test('a login prompt ends the run without pausing; retry limit is two and repeated pages are partial', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); let blocked = true; let attempts = 0;
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { attempts++; if (blocked) return { ...page([]), status: 'login', summary: null }; return page([entry()], true, 2); } });
  try {
    queue.start(asin); await queue.processing; assert.equal(reviews.activeRun(), null); assert.equal(reviews.lastRun(asin)?.status, 'failed'); assert.match(reviews.lastRun(asin)!.message, /登录/);
    blocked = false; queue.start(asin); await queue.processing; assert.equal(reviews.lastRun(asin)?.status, 'partial'); assert.match(reviews.lastRun(asin)!.message, /重复/); assert.equal(reviews.entries(asin).length, 1);
    attempts = 0; queue.collector.capture = async () => { attempts++; throw new Error('ERR_CONNECTION_RESET'); };
    queue.start(asin); await queue.processing; assert.equal(attempts, 3); assert.equal(reviews.lastRun(asin)?.status, 'failed'); assert.equal(reviews.entries(asin).length, 1);
  } finally { await queue.stop(); store.close(); }
});
test('missing screenshot on an earlier page cannot be hidden by a complete final page', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(_asin, number) { return number === 1 ? page([{ ...entry(), image: null }], true, 2) : page([entry('RSECOND')], false, 2); } });
  try { queue.start(asin); await queue.processing; assert.equal(reviews.lastRun(asin)?.status, 'partial'); assert.equal(reviews.snapshots(asin)[0].coverage, 'partial'); }
  finally { await queue.stop(); store.close(); }
});
test('review and price tasks exclude each other; schedules claim each target only once per slot', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); store.addProducts([asin]); store.setSettings({ ...store.settings(), reviewTimes: ['00:00'] });
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page([entry()], false, 1); } });
  queue.gapMs = () => 0;
  const priceQueue = new Queue(store, { async open() {}, async close() {}, async capture() { throw new Error('not used'); } }); priceQueue.otherBusy = () => Boolean(reviews.activeRun() || queue.processing);
  try {
    const main = store.createRun('manual', [asin]); assert.throws(() => queue.start(asin), /价格/); store.updateRun({ ...main, status: 'completed' });
    const paused = reviews.createRun(asin, 'manual', true); reviews.updateRun({ ...paused, status: 'paused', pauseReason: 'captcha' }); assert.throws(() => priceQueue.start('manual'), /评论/); assert.equal(reviews.recover(), false); await queue.cancel();
    queue.tick(); await queue.processing; const id = reviews.lastRun(asin)?.id; queue.tick(); assert.equal(reviews.lastRun(asin)?.id, id); assert.equal(reviews.lastRun(asin)?.kind, 'scheduled');
    const interrupted = reviews.createRun(asin, 'manual', true); reviews.updateRun({ ...interrupted, nextPage: 2, status: 'paused', pauseReason: 'interrupted' }); assert.equal(reviews.recover(), true); assert.equal(reviews.activeRun()?.nextPage, 2);
  } finally { await queue.stop(); store.close(); }
});
test('merged listings count rating-only against the whole family because Amazon only shows family ratings', () => {
  const merged = { ...summary(4957, 5), filters: { ...filters, format: 'current_format' }, familyWrittenTotal: 3136 };
  assert.equal(ratingOnlyEstimate(merged), 4957 - 3136);
  assert.equal(ratingOnlyEstimate({ ...merged, familyWrittenTotal: null }), null);
  assert.equal(ratingOnlyEstimate({ ...summary(42, 28), filters: { ...filters, format: 'current_format' }, familyWrittenTotal: 28 }), 14);
});
test('"Show more" is clicked until the button disappears or stops adding reviews', async () => {
  const run = async (counts: number[], buttonFor: number) => {
    let i = 0; let clicks = 0;
    const final = await expandAllReviews({ count: async () => counts[Math.min(i, counts.length - 1)], click: async () => { if (clicks >= buttonFor) return false; clicks++; i++; return true; }, pause: async () => {} });
    return { final, clicks };
  };
  assert.deepEqual(await run([10, 20, 28], 2), { final: 28, clicks: 2 });
  assert.deepEqual(await run([10], 0), { final: 10, clicks: 0 });
  // the button stays but nothing new loads: stop after two empty clicks instead of looping forever
  assert.deepEqual(await run([10, 20, 20, 20, 20], 10), { final: 20, clicks: 3 });
});
test('filtered review counts read "matching customer reviews"', () => {
  assert.equal(exactReviewCount('28 matching customer reviews', 'reviews'), 28);
  assert.equal(exactReviewCount('1,028 matching customer reviews', 'reviews'), 1028);
  assert.equal(exactReviewCount('5 matching customer reviews', 'ratings'), null);
});
test('switching the review scope to the current variant does not count as a change', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const old = reviews.createRun(asin, 'manual', true); reviews.saveSummary({ ...summary(4300, 3136), filters: { ...filters, format: 'all_formats' } }, old.id, 'ILIFE V2');
    reviews.updateRun({ ...old, status: 'completed' });
    const next = reviews.createRun(asin, 'manual', true);
    reviews.saveSummary({ ...summary(4301, 5, '2026-09-27T01:00:00Z'), filters: { ...filters, format: 'current_format' }, familyWrittenTotal: 3136 }, next.id, 'ILIFE V2');
    const snap = reviews.snapshot(next.id)!;
    assert.equal(snap.writtenDelta, null); assert.equal(snap.ratingsDelta, null); assert.equal(snap.ratingOnlyDelta, null);
  } finally { store.close(); }
});
test('reviews run in their own Beijing-time slots, twice a day by default', () => {
  assert.equal(reviewSlot(new Date('2026-10-15T23:30:00Z'), ['08:00', '20:00']), null);
  assert.equal(reviewSlot(new Date('2026-10-16T00:30:00Z'), ['08:00', '20:00']), '2026-10-16T08:00');
  assert.equal(reviewSlot(new Date('2026-10-16T12:30:00Z'), ['20:00', '08:00']), '2026-10-16T20:00');
  assert.equal(new Store(':memory:').settings().reviewTimes.join(','), '08:00,20:00');
});
test('each target is claimed once per review slot and again in the next slot', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page([entry()], false, 1); } });
  queue.gapMs = () => 0;
    queue.gapMs = () => 0;
  try {
    const morning = new Date('2026-10-16T00:30:00Z'); const evening = new Date('2026-10-16T12:30:00Z');
    queue.tick(morning); await queue.processing; const first = reviews.lastRun(asin)!;
    assert.equal(first.kind, 'scheduled'); assert.equal(first.slot, '2026-10-16T08:00');
    queue.tick(morning); await queue.processing; assert.equal(reviews.lastRun(asin)!.id, first.id);
    queue.tick(evening); await queue.processing; assert.equal(reviews.lastRun(asin)!.slot, '2026-10-16T20:00');
  } finally { await queue.stop(); store.close(); }
});
test('a target set to once a day is collected in the first slot of each day only', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page([entry()], false, 1); } });
  queue.gapMs = () => 0;
  queue.gapMs = () => 0;
  try {
    reviews.setTargetDaily(asin, true); assert.equal(reviews.targets().find(t => t.asin === asin)!.daily, true);
    queue.tick(new Date('2026-10-16T00:30:00Z')); await queue.processing; const first = reviews.lastRun(asin)!;
    queue.tick(new Date('2026-10-16T12:30:00Z')); await queue.processing; assert.equal(reviews.lastRun(asin)!.id, first.id);
    queue.tick(new Date('2026-10-17T00:30:00Z')); await queue.processing; assert.equal(reviews.lastRun(asin)!.slot, '2026-10-17T08:00');
    reviews.setTargetDaily(asin, false); assert.equal(reviews.targets().find(t => t.asin === asin)!.daily, false);
  } finally { await queue.stop(); store.close(); }
});
test('a marketplace paused after an Amazon review limit is skipped until the day after its pause ends', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page([entry()], false, 1); } });
  queue.gapMs = () => 0;
  queue.gapMs = () => 0;
  try {
    store.setSettings({ ...store.settings(), reviewPausedUntil: { US: '2026-10-28' } });
    assert.deepEqual(store.settings().reviewPausedUntil, { US: '2026-10-28' });
    queue.tick(new Date('2026-10-28T12:30:00Z')); await queue.processing; assert.equal(reviews.lastRun(asin), null);
    assert.throws(() => queue.start(asin, 'scheduled', '2026-10-28T20:00'), /美国站评论暂停到 10-28/);
    store.setSettings({ ...store.settings(), reviewPausedUntil: { US: '2099-12-31' } });
    assert.throws(() => queue.start(asin), /美国站评论已暂停.*取消暂停后恢复/);
    store.setSettings({ ...store.settings(), reviewPausedUntil: { US: '2026-10-28' } });
    queue.tick(new Date('2026-10-29T00:30:00Z')); await queue.processing; assert.equal(reviews.lastRun(asin)!.slot, '2026-10-29T08:00');
    assert.throws(() => store.setSettings({ ...store.settings(), reviewPausedUntil: { US: 'soon' } }), /暂停日期/);
    // A half-typed year from the date picker ("0202") is not a real pause date.
    assert.throws(() => store.setSettings({ ...store.settings(), reviewPausedUntil: { US: '0202-01-01' } }), /暂停日期/);
  } finally { await queue.stop(); store.close(); }
});
test('old once-a-day review schedules migrate to slots without blocking the new ones', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'review-slot-')); const file = path.join(dir, 'old.sqlite');
  let store = new Store(file); let reviews = new ReviewStore(store.db);
  try {
    store.db.exec("DROP INDEX IF EXISTS one_review_scheduled_slot; CREATE UNIQUE INDEX one_review_scheduled_day ON review_runs(asin,day) WHERE kind='scheduled'");
    store.db.prepare("INSERT INTO review_runs(asin,kind,day,status,payload,slot) VALUES(?,?,?,?,?,NULL)").run(asin, 'scheduled', '2026-10-16', 'completed', JSON.stringify({ asin, status: 'completed' }));
    store.close(); store = new Store(file); reviews = new ReviewStore(store.db);
    assert.equal(reviews.scheduledInSlot(asin, '2026-10-16T08:00'), false);
    const run = reviews.createRun(asin, 'scheduled', true, '2026-10-16', '2026-10-16T08:00');
    assert.equal(run.slot, '2026-10-16T08:00');
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('a review link is removed only when Amazon shows its not-found page', async () => {
  const { reviewLinkStatus } = await import('../server/review-domain.ts');
  const page = { httpStatus: 200, hasReview: false, login: false, captcha: false, notFound: false };
  assert.equal(reviewLinkStatus({ ...page, hasReview: true }), 'live');
  assert.equal(reviewLinkStatus({ ...page, httpStatus: 404 }), 'gone');
  assert.equal(reviewLinkStatus({ ...page, notFound: true }), 'gone');
  assert.equal(reviewLinkStatus({ ...page, httpStatus: 404, login: true }), 'login');
  assert.equal(reviewLinkStatus({ ...page, captcha: true }), 'captcha');
  assert.equal(reviewLinkStatus({ ...page, httpStatus: 503 }), 'unknown');
  assert.equal(reviewLinkStatus(page), 'unknown');
});

test('the overview carries each product\'s alerts and last run, and browser health counts login failures', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const asin = 'B0HB8ZSCD2';
    const entry = (reviewId: string, rating: number) => ({ asin, reviewId, author: 'A', title: 't', body: 'b', rating, dateRaw: '', date: '2026-10-01', variant: '', badges: '', verifiedPurchase: true, vine: false, kind: 'VP' as const, hasMedia: false, url: '', capturedAt: '2026-10-19T00:00:00Z', image: null, warning: null });
    const ok = reviews.createRun(asin, 'manual', true); reviews.saveEntry(entry('R1', 5), ok.id); reviews.saveEntry(entry('R2', 2), ok.id); reviews.saveEntry(entry('R3', 1), ok.id);
    reviews.updateRun({ ...ok, status: 'completed', finishedAt: '2026-10-19T00:10:00Z' });
    store.db.exec("UPDATE review_entries SET status='removed' WHERE reviewId='R3'");
    assert.equal(reviews.browserHealth().loginNeeded, false);
    for (const at of ['2026-10-19T12:06:00Z', '2026-10-20T00:06:00Z']) {
      const run = reviews.createRun(asin, 'scheduled', true, at.slice(0, 10), `${at.slice(0, 10)}T08:00`);
      reviews.updateRun({ ...run, status: 'failed', message: '评论页需要登录：请在服务 Mac 点“打开评论浏览器”登录亚马逊，下一个时段会自动重试', finishedAt: at });
    }
    const row = reviews.overview().find(r => r.target.asin === asin)!;
    assert.deepEqual([row.negative, row.removed, row.suspected, row.lastRun?.status], [1, 1, 0, 'failed']);
    assert.deepEqual(reviews.browserHealth(), { loginNeeded: true, failures: 2, since: '2026-10-19T12:06:00Z' });
    const fixed = reviews.createRun(asin, 'manual', true); reviews.updateRun({ ...fixed, status: 'completed', finishedAt: '2026-10-20T01:30:00Z' });
    assert.deepEqual(reviews.browserHealth(), { loginNeeded: false, failures: 0, since: null });
  } finally { store.close(); }
});

test('reviews of other colours captured by old all-variant runs are found, and family counts are not shown as this variant\'s', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const asin = 'B0H9YZ491J'; reviews.addTarget(asin, 'US', 'V2黑色');
    const filters = (format: string | null) => ({ sort: 'recent', reviewer: 'all_reviews', star: 'all_stars', media: 'all_contents', format });
    const summary = (format: string | null, ratings: number, written: number, at: string) => ({ asin, capturedAt: at, average: 4, ratingsTotal: ratings, writtenTotal: written, ratingsRaw: '', writtenRaw: `${written} customer reviews`, stars: {}, filters: filters(format), filtersVerified: true, ratingOnlyEstimate: ratings - written, image: null, warning: null });
    const entry = (reviewId: string, variant: string, date: string, at: string) => ({ asin, reviewId, author: 'A', title: 't', body: 'b', rating: 5, dateRaw: '', date, variant, badges: '', verifiedPurchase: true, vine: false, kind: 'VP' as const, hasMedia: false, url: '', capturedAt: at, image: null, warning: null });
    const family = reviews.createRun(asin, 'scheduled', true, '2026-10-11');
    reviews.saveSummary(summary('all_formats', 4300, 3136, '2026-10-11T00:50:00Z'), family.id, '');
    for (const [id, variant, date] of [['RA4S1', 'Color: A4s', '2024-03-26'], ['RA4S2', 'Color: A4s', '2025-08-11'], ['RBLK0', 'Color: Black', '2026-10-11'], ['RBLK1', 'Color: Black', '2026-10-03']]) reviews.saveEntry(entry(id, variant, date, '2026-10-11T00:50:00Z'), family.id);
    reviews.updateRun({ ...family, status: 'partial', finishedAt: '2026-10-11T00:51:00Z' });
    const own = reviews.createRun(asin, 'manual', true, '2026-10-20');
    reviews.saveSummary(summary('current_format', 4, 5, '2026-10-20T01:31:00Z'), own.id, '');
    reviews.saveEntry(entry('RBLK1', 'Color: Black', '2026-10-03', '2026-10-20T01:31:00Z'), own.id);
    // only the other colour's reviews; the black one seen only in the family run is still this variant's
    assert.deepEqual(reviews.otherVariantEntries().map(e => e.reviewId).sort(), ['RA4S1', 'RA4S2']);
    assert.equal(reviews.removeEntries(reviews.otherVariantEntries()), 2);
    assert.deepEqual(reviews.entries(asin).map(e => e.reviewId).sort(), ['RBLK0', 'RBLK1']);
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM review_captures WHERE reviewId LIKE 'RA4S%'").get()?.n, 0);
    // the old family-wide snapshot keeps ratings but its written count is the family's, not this variant's
    const old = reviews.snapshots(asin).find(s => s.runId === family.id)!;
    assert.deepEqual([old.ratingsTotal, old.writtenTotal, old.familyWrittenTotal], [4300, null, 3136]);
  } finally { store.close(); }
});

test('products above 100 written reviews switch to incremental mode, which stops at reviews already known', async () => {
  const { reviewMode, incrementalDone, reviewSignature } = await import('../server/review-domain.ts');
  assert.equal(reviewMode(100), 'full'); assert.equal(reviewMode(101), 'incremental'); assert.equal(reviewMode(null), 'full');
  const known = new Map([['R9', 'x'], ['R8', 'y']]);
  assert.equal(incrementalDone(['R1', 'R2'], known), false);
  assert.equal(incrementalDone(['R1', 'R2', 'R9'], known), true);              // reached what we already have
  assert.equal(incrementalDone(Array.from({ length: 49 }, (_, i) => `N${i}`), new Map()), false);
  assert.equal(incrementalDone(Array.from({ length: 50 }, (_, i) => `N${i}`), new Map()), true); // first run: newest 50 only
  assert.equal(incrementalDone(Array.from({ length: 200 }, (_, i) => `N${i}`), known), true);    // hard cap
  assert.equal(reviewSignature({ rating: 5, title: 'Great', body: 'Works' }), reviewSignature({ rating: 5, title: 'Great', body: 'Works' }));
  assert.notEqual(reviewSignature({ rating: 5, title: 'Great', body: 'Works' }), reviewSignature({ rating: 2, title: 'Great', body: 'Works' }));
});

test('targets carry a model and colour: recognised from titles and reviews, or set by hand', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    store.addProducts(['B0F4DKGRDN', 'B0HB2HTNXQ']);
    store.updateProduct('B0F4DKGRDN', { title: 'ILIFE V2 Robot Vacuum Cleaner, Tangle-Free Suction, White' });
    store.updateProduct('B0HB2HTNXQ', { title: 'ILIFE A30s Plus Robot Vacuum, Self-Emptying Station, 10000Pa Max Suction' });
    reviews.addTarget('B0F4DKGRDN', 'US'); reviews.addTarget('B0HB2HTNXQ', 'US');
    const run = reviews.createRun('B0HB2HTNXQ', 'manual', true);
    reviews.saveEntry({ asin: 'B0HB2HTNXQ', reviewId: 'R1', author: 'A', title: 't', body: 'b', rating: 5, dateRaw: '', date: '2026-10-01', variant: 'Color: Black', badges: '', verifiedPurchase: true, vine: false, kind: 'VP', hasMedia: false, url: '', capturedAt: '2026-10-19T00:00:00Z', image: null, warning: null }, run.id);
    const pick = (asin: string) => { const t = reviews.targets().find(x => x.asin === asin)!; return [t.model, t.color]; };
    assert.deepEqual(pick('B0F4DKGRDN'), ['V2', '白色']);
    assert.deepEqual(pick('B0HB2HTNXQ'), ['A30s Plus', '黑色']);
    reviews.updateTargetDetails('B0HB2HTNXQ', { model: 'A30s Plus 自集尘', color: '曜石黑' });
    assert.deepEqual(pick('B0HB2HTNXQ'), ['A30s Plus 自集尘', '曜石黑']);
    reviews.updateTargetDetails('B0HB2HTNXQ', { model: '', color: '' });   // cleared: back to recognised values
    assert.deepEqual(pick('B0HB2HTNXQ'), ['A30s Plus', '黑色']);
  } finally { store.close(); }
});

test('own-brand products from the watch list can be added in one go, skipping ones already tracked', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const before = reviews.targets().map(t => t.asin);
    const added = reviews.importTargets([{ asin: 'B0F4DKGRDN', market: 'US' }, { asin: 'B0F2TF7RJP', market: 'DE' }, { asin: before[0], market: 'US' }, { asin: 'B0HCY92VP5', market: 'JP' }, { asin: 'B000000009', market: 'FR' }]);
    assert.deepEqual(added, ['B0F4DKGRDN', 'B0F2TF7RJP', 'B0HCY92VP5']);
    assert.equal(reviews.targets().find(t => t.asin === 'B0F2TF7RJP')?.market, 'DE');
    assert.deepEqual(reviews.importTargets([{ asin: 'B0F4DKGRDN', market: 'US' }]), []);
  } finally { store.close(); }
});

test('reviewRetention calculates retention days from review date to removal day or today, with at least 1 day', () => {
  const base = entry('RRET1', '2026-08-27');
  assert.deepEqual(reviewRetention({ ...base, status: 'removed', removedAt: '2026-11-20T12:11:29Z' }, '2026-12-02'), {
    days: 85, startDay: '2026-08-27', endDay: '2026-11-20', fromDate: true,
  });
  assert.deepEqual(reviewRetention({ ...base, date: '2026-11-01', status: 'active' }, '2026-12-02'), {
    days: 31, startDay: '2026-11-01', endDay: '2026-12-02', fromDate: true,
  });
  assert.deepEqual(reviewRetention({ ...base, date: '2026-12-02', status: 'active' }, '2026-12-02'), {
    days: 1, startDay: '2026-12-02', endDay: '2026-12-02', fromDate: true,
  });
  assert.deepEqual(reviewRetention({ ...base, date: null, firstSeen: '2026-11-25T02:00:00Z', status: 'active' }, '2026-12-02'), {
    days: 7, startDay: '2026-11-25', endDay: '2026-12-02', fromDate: false,
  });
});

test('resolveReviewSelection keeps calendar day, daily summary, and snapshot distribution synchronized', () => {
  const snap = (runId: number, day: string, capturedAt: string) => ({ ...summary(5, 3, capturedAt), runId, day, capturedReviews: 3, coverage: 'complete' as const, latestReviewDate: '2026-12-01', latestReviewDateRaw: '', previousCapturedAt: null, ratingsDelta: 0, writtenDelta: 0, ratingOnlyDelta: 0 });
  const s3b = snap(32, '2026-12-03', '2026-12-03T12:00:00Z');
  const s3a = snap(31, '2026-12-03', '2026-12-03T01:30:00Z');
  const s2 = snap(20, '2026-12-02', '2026-12-02T05:45:00Z');
  const sOld = snap(5, '2026-09-15', '2026-09-15T05:00:00Z');
  const snapshots = [s3b, s3a, s2];
  const days = [
    { day: '2026-12-03', snapshot: s3b, ratingsDelta: 0, writtenDelta: 1, ratingOnlyDelta: -1, attempts: 2 },
    { day: '2026-12-02', snapshot: s2, ratingsDelta: 1, writtenDelta: 0, ratingOnlyDelta: 1, attempts: 1 },
    { day: '2026-09-15', snapshot: sOld, ratingsDelta: 0, writtenDelta: 0, ratingOnlyDelta: 0, attempts: 1 },
  ];

  // Default (null): latest snapshot & day.
  const initial = resolveReviewSelection(days, snapshots, null);
  assert.equal(initial.snapshot?.runId, 32);
  assert.equal(initial.pickedDay, '2026-12-03');
  assert.equal(initial.options.length, 3);

  // Picking day 2 syncs snapshot to day 2's snapshot.
  const picked2 = resolveReviewSelection(days, snapshots, days[1].snapshot.runId);
  assert.equal(picked2.snapshot?.runId, 20);
  assert.equal(picked2.pickedDay, '2026-12-02');

  // Picking an earlier capture on day 3 keeps pickedDay at 2026-12-03 while showing that snapshot.
  const picked3a = resolveReviewSelection(days, snapshots, 31);
  assert.equal(picked3a.snapshot?.runId, 31);
  assert.equal(picked3a.pickedDay, '2026-12-03');

  // Picking an older day outside the 120-snapshot window falls back to `days` and adds it to `options`.
  const pickedOld = resolveReviewSelection(days, snapshots, 5);
  assert.equal(pickedOld.snapshot?.runId, 5);
  assert.equal(pickedOld.pickedDay, '2026-09-15');
  assert.equal(pickedOld.options.some(o => o.runId === 5), true);
});
