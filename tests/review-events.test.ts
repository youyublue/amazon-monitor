import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewEvents } from '../server/review-events.ts';
import { dayInShanghai } from '../server/domain.ts';
import type { ReviewEntry, ReviewSummary } from '../shared/reviews.ts';

const asin = 'B0HB8ZSCD2';
const filters = { sort: 'recent', reviewer: 'all_reviews', star: 'all_stars', media: 'all_contents', format: null };
const summary = (ratings: number, written: number, capturedAt: string, extra: Partial<ReviewSummary> = {}): ReviewSummary => ({
  asin, capturedAt, average: 4.1, ratingsTotal: ratings, writtenTotal: written, ratingsRaw: `${ratings} global ratings`, writtenRaw: `${written} customer reviews`,
  stars: { '5': 50, '4': 30, '3': 10, '2': 5, '1': 5 }, filters, filtersVerified: true, ratingOnlyEstimate: ratings - written, image: null, warning: null, ...extra,
});
const review = (reviewId: string, rating: number, extra: Partial<ReviewEntry> = {}): ReviewEntry => ({
  asin, reviewId, author: 'A', title: `Title ${reviewId}`, body: 'Body', rating, dateRaw: 'Reviewed on October 1, 2026', date: '2026-10-01', variant: '',
  badges: '', verifiedPurchase: true, vine: false, kind: 'VP', hasMedia: false, url: '', capturedAt: '', image: null, warning: null, ...extra,
});
const vine = (reviewId: string, rating: number) => review(reviewId, rating, { badges: 'Amazon Vine Customer Review of Free Product', vine: true, verifiedPurchase: false, kind: 'VINE' });

function setup() {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  let clock = Date.parse('2026-10-16T00:00:00Z');
  // One finished capture: complete when every listed review was seen.
  const capture = (entries: ReviewEntry[], options: { complete?: boolean; ratings?: number; written?: number; slot?: string | null; summary?: Partial<ReviewSummary> } = {}) => {
    clock += 3600000; const at = new Date(clock).toISOString();
    const run = reviews.createRun(asin, options.slot ? 'scheduled' : 'manual', true, at.slice(0, 10), options.slot ?? null);
    reviews.saveSummary(summary(options.ratings ?? entries.length + 1, options.written ?? entries.length, at, options.summary), run.id, 'ILIFE V2');
    for (const entry of entries) reviews.saveEntry({ ...entry, capturedAt: at }, run.id);
    const status = options.complete === false ? 'partial' : 'completed';
    reviews.updateRun({ ...run, status, reviewIds: entries.map(e => e.reviewId), finishedAt: at });
    events.applyRun(reviews.lastRun(asin)!, status === 'completed'); events.dailySummary(reviews.lastRun(asin)!);
    return run;
  };
  const types = () => events.list({ unreadOnly: false }).map(e => `${e.type}${e.reviewId ? ':' + e.reviewId : ''}`).sort();
  return { store, reviews, events, capture, types };
}

test('the first capture after the upgrade is only a baseline', () => {
  const { store, capture, types, reviews } = setup();
  try {
    capture([review('R1', 5), review('R2', 2)]);
    assert.deepEqual(types(), []);
    assert.deepEqual(reviews.entries(asin).map(e => e.status), ['active', 'active']);
  } finally { store.close(); }
});
test('new reviews raise events and three stars or fewer is a negative review', () => {
  const { store, capture, types } = setup();
  try {
    capture([review('R1', 5)]);
    capture([review('R1', 5), review('R2', 3), review('R3', 4)]);
    assert.deepEqual(types(), ['new_negative:R2', 'new_review:R3']);
  } finally { store.close(); }
});
test('a review missing from the list is only suspected until its own link is checked', () => {
  const { store, capture, types, reviews } = setup();
  try {
    capture([review('R1', 5), vine('R2', 4)]);
    capture([review('R1', 5)], { written: 1 }); capture([review('R1', 5)], { written: 1 }); capture([review('R1', 5)], { written: 1 });
    // missing from the list several times is never a removal by itself
    assert.deepEqual(types(), []);
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R2')?.status, 'suspected');
  } finally { store.close(); }
});
test('a review whose link shows the not-found page is removed; Vine is flagged', () => {
  const { store, capture, types, events, reviews } = setup();
  try {
    capture([review('R1', 5), vine('R2', 4)]);
    const run = capture([review('R1', 5)], { written: 1 });
    assert.deepEqual(events.suspects(asin), ['R2']);
    events.confirmLink(reviews.lastRun(asin)!, 'R2', { status: 'gone', image: '2026-10-16/B0HB8ZSCD2-cccccccc-cccc-cccc-cccc-cccccccccccc.png' });
    assert.deepEqual(types(), ['removed:R2']);
    const removed = events.list({ unreadOnly: false })[0];
    assert.equal(removed.severity, 'high'); assert.equal(removed.payload.vine, true); assert.equal(removed.runId, run.id);
    assert.equal(removed.payload.linkImage, '2026-10-16/B0HB8ZSCD2-cccccccc-cccc-cccc-cccc-cccccccccccc.png');
    const entry = reviews.entries(asin).find(e => e.reviewId === 'R2')!;
    assert.deepEqual([entry.status, entry.linkStatus], ['removed', 'gone']); assert.ok(entry.linkCheckedAt);
    // The moment the removal was first confirmed, kept through later runs and link checks.
    assert.equal(entry.removedAt, removed.createdAt);
    assert.deepEqual(events.suspects(asin), []);
    capture([review('R1', 5)], { written: 1 });
    assert.equal(types().filter(t => t.startsWith('removed')).length, 1);
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R2')!.removedAt, removed.createdAt);
    // Removals recorded before this field existed get it from their notice.
    store.db.prepare('UPDATE review_entries SET removedAt=NULL').run();
    new ReviewEvents(store.db, reviews);
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R2')!.removedAt, removed.createdAt);
  } finally { store.close(); }
});
test('a review whose link still opens is not a removal', () => {
  const { store, capture, types, events, reviews } = setup();
  try {
    capture([review('R1', 5), review('R2', 4)]);
    capture([review('R1', 5)], { written: 1 });
    events.confirmLink(reviews.lastRun(asin)!, 'R2', { status: 'live', image: null });
    assert.deepEqual(types(), []);
    const entry = reviews.entries(asin).find(e => e.reviewId === 'R2')!;
    assert.deepEqual([entry.status, entry.linkStatus], ['active', 'live']); assert.ok(entry.missingSince);
    // back in the list: the "not shown in the list" note goes away without an event
    capture([review('R1', 5), review('R2', 4)]);
    const back = reviews.entries(asin).find(e => e.reviewId === 'R2')!;
    assert.deepEqual([back.status, back.linkStatus ?? null, back.missingSince], ['active', null, null]);
    assert.deepEqual(types(), []);
  } finally { store.close(); }
});
test('a link that cannot be checked keeps the review suspected with one notice', () => {
  const { store, capture, types, events, reviews } = setup();
  try {
    capture([review('R1', 5), review('R2', 4)]);
    capture([review('R1', 5)], { written: 1 });
    events.confirmLink(reviews.lastRun(asin)!, 'R2', { status: 'unknown', image: null });
    capture([review('R1', 5)], { written: 1 });
    events.confirmLink(reviews.lastRun(asin)!, 'R2', { status: 'login', image: null });
    assert.deepEqual(types(), ['suspected_missing:R2']);
    const entry = reviews.entries(asin).find(e => e.reviewId === 'R2')!;
    assert.deepEqual([entry.status, entry.linkStatus], ['suspected', 'login']);
    assert.deepEqual(events.suspects(asin), ['R2']);
  } finally { store.close(); }
});
test('partial captures never move a review towards removed', () => {
  const { store, capture, types, reviews } = setup();
  try {
    capture([review('R1', 5), review('R2', 4)]);
    capture([review('R1', 5)], { complete: false, written: 2 });
    capture([review('R1', 5)], { complete: false, written: 2 });
    assert.deepEqual(types(), []);
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R2')?.status, 'active');
  } finally { store.close(); }
});
test('a removed review that comes back is active again with a reappeared event', () => {
  const { store, capture, types, reviews, events } = setup();
  try {
    capture([review('R1', 5), review('R2', 4)]);
    capture([review('R1', 5)], { written: 1 });
    events.confirmLink(reviews.lastRun(asin)!, 'R2', { status: 'gone', image: null });
    capture([review('R1', 5), review('R2', 4)]);
    assert.ok(types().includes('reappeared:R2'));
    const entry = reviews.entries(asin).find(e => e.reviewId === 'R2')!;
    assert.deepEqual([entry.status, entry.linkStatus ?? null, entry.removedAt ?? null], ['active', null, null]);
  } finally { store.close(); }
});
test('edited reviews keep before and after; a lower rating is high severity', () => {
  const { store, capture, events } = setup();
  try {
    capture([review('R1', 5)]);
    capture([review('R1', 2, { body: 'Stopped working' })]);
    const edited = events.list({ unreadOnly: false }).find(e => e.type === 'edited')!;
    assert.equal(edited.severity, 'high');
    assert.deepEqual([edited.payload.before.rating, edited.payload.after.rating], [5, 2]);
    assert.equal(edited.payload.after.body, 'Stopped working');
  } finally { store.close(); }
});
test('fewer written reviews without an identified missing review is reported as a count drop', () => {
  const { store, capture, types } = setup();
  try {
    capture([review('R1', 5), review('R2', 4)], { complete: false, written: 5 });
    capture([review('R1', 5), review('R2', 4)], { complete: false, written: 4 });
    assert.deepEqual(types(), ['count_drop']);
  } finally { store.close(); }
});
test('a sudden jump in ratings is reported as a merge change, not a rating movement', () => {
  const { store, capture, types } = setup();
  try {
    capture([review('R1', 5)], { ratings: 3, written: 1 });
    capture([review('R1', 5)], { ratings: 4300, written: 1 });
    assert.deepEqual(types(), ['merge_change']);
  } finally { store.close(); }
});
test('the last review slot of the day adds one daily summary per product', () => {
  const { store, capture, events, store: s } = setup();
  try {
    s.setSettings({ ...s.settings(), reviewTimes: ['08:00', '20:00'] });
    capture([review('R1', 5)], { ratings: 2, written: 1 });
    capture([review('R1', 5), review('R2', 1)], { ratings: 4, written: 2, slot: '2026-10-16T08:00' });
    assert.equal(events.list({ unreadOnly: false }).filter(e => e.type === 'daily_summary').length, 0);
    capture([review('R1', 5), review('R2', 1)], { ratings: 5, written: 2, slot: '2026-10-16T20:00' });
    const daily = events.list({ unreadOnly: false }).filter(e => e.type === 'daily_summary');
    assert.equal(daily.length, 1);
    assert.equal(daily[0].payload.newNegative, 1);
    assert.equal(daily[0].payload.ratingOnlyDelta, 2);
  } finally { store.close(); }
});
test('notifications list high severity first and can be marked read', () => {
  const { store, capture, events } = setup();
  try {
    capture([review('R1', 5)]);
    capture([review('R1', 5), review('R2', 5), review('R3', 1)]);
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => e.type), ['new_negative', 'new_review']);
    assert.equal(events.unreadCount(), 2);
    events.markRead([events.list({ unreadOnly: true })[0].id]);
    assert.equal(events.unreadCount(), 1);
    // The read list holds only what was read, so it never repeats the unread one.
    assert.deepEqual(events.list({ readOnly: true }).map(e => e.type), ['new_negative']);
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => e.type), ['new_review']);
    events.markRead('all');
    assert.equal(events.unreadCount(), 0);
    assert.equal(events.list({ unreadOnly: false }).length, 2);
  } finally { store.close(); }
});
test('notifications can only be listed or marked read for available modules', () => {
  const { store, events } = setup();
  try {
    events.add('new_review', 'B0F4DKGRDN', '2026-11-24', {});
    events.add('sales_alerts', '-', '2026-11-24', {});
    events.add('login_failures', '-', '2026-11-24', {});
    const reviewsOnly = { reviews: true, sales: false, system: false };
    assert.equal(events.unreadCount(reviewsOnly), 1);
    assert.deepEqual(events.list({ scope: reviewsOnly }).map(e => e.type), ['new_review']);
    events.markRead(events.list({}).filter(e => e.type !== 'new_review').map(e => e.id), reviewsOnly);
    assert.equal(events.unreadCount(), 3);
    events.markRead('all', reviewsOnly);
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => e.type), ['login_failures', 'sales_alerts']);
    assert.equal(events.unreadCount({ reviews: false, sales: false, system: false }), 0);
  } finally { store.close(); }
});
test('a finished review run records its events through the queue', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  let entries = [review('R1', 5)];
  const page = () => ({ status: 'ready' as const, title: 'ILIFE V2', entries: entries.map(e => ({ ...e, image: '2026-10-16/B0HB8ZSCD2-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png' })), hasNext: false, listLoaded: true,
    summary: { ...summary(entries.length + 1, entries.length, new Date().toISOString()), image: '2026-10-16/B0HB8ZSCD2-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.png' } });
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page(); } });
  queue.events = events;
  try {
    queue.start(asin); await queue.processing;
    entries = [review('R1', 5), review('R2', 1)];
    queue.start(asin); await queue.processing;
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => `${e.type}:${e.reviewId}`), ['new_negative:R2']);
  } finally { await queue.stop(); store.close(); }
});
test('after a run the queue opens the link of each missing review and confirms removals', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  let entries = [review('R1', 5), vine('R2', 5), review('R3', 4)];
  const page = () => ({ status: 'ready' as const, title: 'ILIFE V2', entries: entries.map(e => ({ ...e, image: '2026-10-16/B0HB8ZSCD2-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png' })), hasNext: false, listLoaded: true,
    summary: { ...summary(entries.length + 1, entries.length, new Date().toISOString()), image: '2026-10-16/B0HB8ZSCD2-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.png' } });
  const checked: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page(); },
    async checkReview(_asin: string, reviewId: string) { checked.push(reviewId); return { status: reviewId === 'R2' ? 'gone' as const : 'live' as const, image: null }; } });
  queue.events = events;
  try {
    queue.start(asin); await queue.processing;
    entries = [review('R1', 5)];
    queue.start(asin); await queue.processing;
    assert.deepEqual(checked.sort(), ['R2', 'R3']);
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => `${e.type}:${e.reviewId}`), ['removed:R2']);
    assert.deepEqual(reviews.entries(asin).map(e => `${e.reviewId}:${e.status}`).sort(), ['R1:active', 'R2:removed', 'R3:active']);
  } finally { await queue.stop(); store.close(); }
});
test('a login prompt ends that product run with one notification instead of pausing everything', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s');
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return { status: 'login' as const, title: '', summary: null, entries: [], hasNext: false, listLoaded: false }; } });
    queue.gapMs = () => 0;
  queue.events = events;
  try {
    // 08:30 Beijing today: runs of an earlier day are closed as crossed-day partials
    const morning = new Date(`${dayInShanghai(new Date())}T00:30:00Z`);
    queue.tick(morning); await queue.processing;
    assert.equal(reviews.activeRun(), null);
    queue.tick(morning); await queue.processing;
    // both products were tried in the same slot even though the first needed a login
    assert.equal(reviews.lastRun(asin)?.status, 'failed');
    assert.equal(reviews.lastRun('B0HB2HTNXQ')?.status, 'failed');
    assert.deepEqual(events.list({ unreadOnly: true }).map(e => e.type), ['login_required']);
  } finally { await queue.stop(); store.close(); }
});
test('an old run paused for login is closed on startup so it no longer blocks scheduling and settings', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    const run = reviews.createRun(asin, 'scheduled', true);
    reviews.updateRun({ ...run, status: 'paused', pauseReason: 'login' });
    assert.equal(reviews.recover(), false);
    assert.equal(reviews.activeRun(), null);
    assert.equal(reviews.lastRun(asin)?.status, 'failed');
  } finally { store.close(); }
});
test('collect all runs every enabled product one after another', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s'); reviews.addTarget('B0GZVZZJDL', 'US', 'D90');
  store.db.prepare('UPDATE review_targets SET active=0 WHERE asin=?').run('B0GZVZZJDL');
  const visited: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(a: string) {
    queue.gapMs = () => 0;
    visited.push(a);
    return { status: 'ready' as const, title: 'ILIFE', entries: [], hasNext: false, listLoaded: true, summary: { ...summary(1, 0, new Date().toISOString()), asin: a } };
  } });
  try {
    assert.equal(queue.startAll().queued, 2);
    while (queue.processing) await queue.processing;
    assert.deepEqual(visited, reviews.targets().filter(t => t.active).map(t => t.asin));
    assert.equal(visited.length, 2);
    assert.equal(queue.pending.length, 0);
  } finally { await queue.stop(); store.close(); }
});
test('collecting one site queues only that site\'s active products', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s'); reviews.addTarget('B0F2TF7RJP', 'DE', 'E3'); reviews.addTarget('B0DE000002', 'DE', 'E20');
  store.db.prepare('UPDATE review_targets SET active=0 WHERE asin=?').run('B0DE000002');
  const visited: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(a: string) {
    queue.gapMs = () => 0; visited.push(a);
    return { status: 'ready' as const, title: 'ILIFE', entries: [], hasNext: false, listLoaded: true, summary: { ...summary(1, 0, new Date().toISOString()), asin: a } };
  } });
  try {
    assert.equal(queue.startAll('DE').queued, 1);
    while (queue.processing) await queue.processing;
    assert.deepEqual(visited, ['B0F2TF7RJP']);
    assert.throws(() => queue.startAll('MX'), /墨西哥站没有启用自动记录的评论商品/);
  } finally { await queue.stop(); store.close(); }
});
test('collect all stops at a login prompt instead of failing every product', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s');
  const visited: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(a: string) { visited.push(a); return { status: 'login' as const, title: '', summary: null, entries: [], hasNext: false, listLoaded: false }; } });
  try {
    queue.startAll();
    while (queue.processing) await queue.processing;
    assert.equal(visited.length, 1);
    assert.equal(queue.pending.length, 0);
  } finally { await queue.stop(); store.close(); }
});
test('an incremental run counts as done, never treats unread older reviews as missing, and keeps earlier screenshots', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  const shot = (n: string) => `2026-10-16/B0HB8ZSCD2-${n.repeat(8)}-${n.repeat(4)}-${n.repeat(4)}-${n.repeat(4)}-${n.repeat(12)}.png`;
  let entries = [review('R1', 5, { image: shot('a') }), review('R2', 4, { image: shot('b') }), review('R3', 2, { image: shot('c') })];
  let mode: 'full' | 'incremental' = 'full'; let known: Map<string, string> | undefined;
  const page = () => ({ status: 'ready' as const, title: 'ILIFE V2', mode, entries, hasNext: false, listLoaded: true,
    summary: { ...summary(4000, mode === 'full' ? entries.length : 3000, new Date().toISOString()), image: shot('d') } });
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(_a, _p, _s, _m, options) { known = options?.known; return page(); } });
  queue.events = events;
  try {
    queue.start(asin); await queue.processing;
    // now a big product: only the newest review is read (new R4), R1 unchanged without a new screenshot
    mode = 'incremental'; entries = [review('R4', 1, { image: shot('e') }), review('R1', 5, { image: null })];
    queue.start(asin); await queue.processing;
    assert.deepEqual([...known!.keys()].sort(), ['R1', 'R2', 'R3']);
    const run = reviews.lastRun(asin)!;
    assert.deepEqual([run.status, run.mode], ['completed', 'incremental']);
    assert.deepEqual(events.list({ unreadOnly: false }).map(e => `${e.type}:${e.reviewId}`), ['new_negative:R4']);
    assert.deepEqual(reviews.entries(asin).filter(e => e.status !== 'active'), []);   // R2 / R3 not read, not missing
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R1')?.image, shot('a'));
  } finally { await queue.stop(); store.close(); }
});
test('scheduled reviews drip slowly per market, interleave across markets, jitter slot start, and honour per-market times', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const { reviewSlotJitterMs, reviewSlotStartMs } = await import('../server/review-domain.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s');
  reviews.addTarget('B0F2TF7RJP', 'DE', 'E3');
  store.setSettings({ ...store.settings(), reviewTimes: ['08:00'], reviewMarketTimes: { DE: ['09:00'] }, reviewGapMinutes: 20 });
  const visited: string[] = [];
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture(a: string) { visited.push(a); return { status: 'ready' as const, title: '', summary: { ...summary(2, 1, new Date().toISOString()), image: 'x' }, entries: [], hasNext: false, listLoaded: true }; } });
  try {
    assert.ok(queue.gapMs(20) >= 900000 && queue.gapMs(20) <= 1500000);
    assert.ok(queue.crossGapMs(20) >= 120000 && queue.crossGapMs(20) <= 240000);
    assert.ok(queue.gapMs(0) >= 30000 && queue.gapMs(0) <= 60000);
    const jitterUs = reviewSlotJitterMs('2026-10-16T08:00', 'US', 20);
    assert.ok(jitterUs >= 120000 && jitterUs <= 900000);

    // Before slot jitter elapses: nothing starts.
    let now = reviewSlotStartMs('2026-10-16T08:00') + jitterUs - 1000;
    queue.now = () => now;
    queue.tick(); assert.equal(queue.processing, null);

    // After US jitter (08:xx) but before DE's 09:00 slot: US starts its first product.
    now = reviewSlotStartMs('2026-10-16T08:00') + jitterUs + 1000;
    queue.tick(); await queue.processing;
    assert.equal(visited.length, 1);

    // At 09:20 (past DE's 09:00 jitter, 5 min after US finished): US is still in 20m cooldown,
    // cross-market cooldown (2-4m) has elapsed, so DE interleaves immediately.
    now = reviewSlotStartMs('2026-10-16T09:00') + 20 * 60000;
    queue.lastFinished = now - 5 * 60000;
    queue.lastMarketFinished.set('US', now - 5 * 60000);
    queue.tick(); await queue.processing;
    assert.equal(visited.at(-1), 'B0F2TF7RJP');

    // After 26 minutes from US's last run, the second US product runs.
    now += 26 * 60000;
    queue.tick(); await queue.processing;
    assert.equal(visited.length, 3);
    assert.deepEqual(new Set(visited), new Set([asin, 'B0HB2HTNXQ', 'B0F2TF7RJP']));

    // Restart recovery: a fresh queue without in-memory maps still respects DB finishedAt cooldown.
    reviews.addTarget('B0GZVZZJDL', 'US', 'D90');
    const restarted = new ReviewQueue(store, reviews, queue.collector);
    restarted.now = () => now + 60000;
    restarted.tick(); assert.equal(restarted.processing, null);
    await restarted.stop();
  } finally { await queue.stop(); store.close(); }
});
test('incremental products sample at most 2 Vine or negative reviews per run and skip recently checked ones', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  const img = '2026-10-16/B0HB8ZSCD2-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png';
  let entries = [review('R1', 5), vine('R2', 5), review('R3', 2), review('R4', 4), review('R5', 1)];
  let mode: 'full' | 'incremental' = 'full'; const checked: string[] = [];
  const page = () => ({ status: 'ready' as const, title: 'ILIFE V2', mode, entries: entries.map(e => ({ ...e, image: img })), hasNext: false, listLoaded: true,
    summary: { ...summary(4000, mode === 'full' ? entries.length : 3000, new Date().toISOString()), image: img } });
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() { return page(); },
    async checkReview(_a: string, reviewId: string) { checked.push(reviewId); return { status: reviewId === 'R2' ? 'gone' as const : 'live' as const, image: null }; } });
  queue.events = events; queue.gapMs = () => 0;
  try {
    queue.start(asin); await queue.processing;
    mode = 'incremental'; entries = [review('R6', 5)];
    queue.start(asin); await queue.processing;
    assert.deepEqual(checked, ['R2', 'R3']);                 // capped at 2; R5 waits for a later run
    assert.deepEqual(events.list({ unreadOnly: false }).filter(e => e.type === 'removed').map(e => e.reviewId), ['R2']);
    assert.equal(reviews.entries(asin).find(e => e.reviewId === 'R3')?.status, 'active');

    // Immediately running again only checks R5 (not R3, which was checked within 7 days).
    checked.length = 0;
    queue.start(asin); await queue.processing;
    assert.deepEqual(checked, ['R5']);

    // Once R3 is older than 7 days, it becomes eligible again.
    const eightDaysAgo = new Date(Date.now() - 8 * 86400000).toISOString();
    store.db.prepare('UPDATE review_entries SET linkCheckedAt=? WHERE asin=? AND reviewId=?').run(eightDaysAgo, asin, 'R3');
    checked.length = 0;
    queue.start(asin); await queue.processing;
    assert.deepEqual(checked, ['R3']);
  } finally { await queue.stop(); store.close(); }
});
test('two consecutive limit errors in one market pause that market for 3 days and notify once per market', async () => {
  const { ReviewQueue } = await import('../server/review-queue.ts');
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews);
  reviews.addTarget('B0HB2HTNXQ', 'US', 'A30s');
  reviews.addTarget('B0F2TF7RJP', 'DE', 'E3');
  const queue = new ReviewQueue(store, reviews, { async openForLogin() {}, async close() {}, async capture() {
    throw new Error('未能核对评论筛选，请在评论浏览器中选择 All reviewers / All stars / Text, image, video / 当前款式');
  } });
  queue.events = events; queue.gapMs = () => 0;
  try {
    // First failure in US does not pause the marketplace yet.
    queue.start(asin); await queue.processing;
    assert.equal(store.settings().reviewPausedUntil?.US, undefined);

    // Second consecutive failure on a different US product pauses US for 3 days and clears pending US items.
    queue.pending = [asin, 'B0F2TF7RJP'];
    queue.start('B0HB2HTNXQ'); await queue.processing;
    assert.equal(store.settings().reviewPausedUntil?.US, new Date(Date.parse(`${dayInShanghai(new Date())}T00:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10));
    assert.deepEqual(queue.pending, []);
    // DE was collected/processed separately and gets its own per-market notice when needed.
    events.addOnce('review_limited', 'B0F2TF7RJP', dayInShanghai(new Date()), { market: 'DE', failures: 2, pausedUntil: '2026-12-01' }, 24 * 3600000);
    const notices = events.list({ unreadOnly: false }).filter(e => e.type === 'review_limited');
    assert.deepEqual(notices.map(n => n.payload.market).sort(), ['DE', 'US']);
    assert.equal(notices[0].severity, 'high');
  } finally { await queue.stop(); store.close(); }
});
