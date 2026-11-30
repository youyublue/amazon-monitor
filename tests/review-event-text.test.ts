import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeEvent } from '../shared/review-event-text.ts';
import type { ReviewEvent } from '../shared/reviews.ts';

const event = (type: ReviewEvent['type'], payload: Record<string, unknown>): ReviewEvent => ({ id: 1, asin: 'B0HB8ZSCD2', reviewId: 'R1', runId: 1, day: '2026-10-16', type, severity: 'high', createdAt: '2026-10-16T00:30:00Z', readAt: null, payload });

test('events read as one line each', () => {
  assert.deepEqual(describeEvent(event('new_negative', { rating: 2, kind: 'DIRECT', author: 'Sam', title: 'Broke in a week', hasMedia: true })),
    { title: '新增差评 2★', detail: '直评 · 未显示 VP · 含图片/视频 · Sam · 「Broke in a week」' });
  assert.equal(describeEvent(event('removed', { rating: 5, vine: true, kind: 'VINE', lastSeen: '2026-10-15T12:00:00Z' })).title, 'Vine 掉评 5★');
  assert.equal(describeEvent(event('removed', { rating: 4, vine: false, kind: 'VP' })).title, '掉评 4★');
  assert.equal(describeEvent(event('edited', { before: { rating: 5 }, after: { rating: 2 } })).title, '评论被修改 5★→2★');
  assert.equal(describeEvent(event('count_drop', { writtenDelta: -2 })).title, '文字评论减少 2 条，待确认具体评论');
  assert.equal(describeEvent(event('login_required', {})).title, '评论浏览器需要重新登录');
  assert.deepEqual(describeEvent(event('review_limited', { market: 'US', failures: 2, pausedUntil: '2026-12-01' })),
    { title: '美国站评论疑似被限流，已自动暂停', detail: '连续 2 个商品未能核对评论筛选（常见于精简版限流页），已自动暂停至 2026-12-01；可在“采集设置”中调整恢复日期' });
  assert.equal(describeEvent(event('daily_summary', { newReviews: 3, newNegative: 1, removed: 1, vineRemoved: 1, ratingOnlyDelta: 2 })).detail, '新增 3 条（差评 1）· 掉评 1（Vine 1）· 点星 +2');
  assert.equal(describeEvent(event('daily_summary', { newReviews: 0, newNegative: 0, removed: 0, vineRemoved: 0, ratingOnlyDelta: null })).detail, '新增 0 条（差评 0）· 掉评 0（Vine 0）· 点星 未取得');
});
test('removal and pending-check notices say what the review link showed', () => {
  const removed = describeEvent(event('removed', { rating: 5, vine: true, kind: 'VINE', lastSeen: '2026-10-14T08:01:41Z', linkCheckedAt: '2026-10-16T12:10:00Z' }));
  assert.match(removed.detail, /原评论链接已打不开（核对于 2026\/10\/16 20:10:00）/);
  const pending = describeEvent(event('suspected_missing', { rating: 4, kind: 'VP', lastSeen: '2026-10-14T08:01:41Z', reason: 'login' }));
  assert.equal(pending.title, '评论从列表消失，原链接待核对 4★');
  assert.match(pending.detail, /核对时评论浏览器需要登录，下次采集后再核对$/);
});

test('sales notices name the platform and site', () => {
  assert.equal(describeEvent(event('sales_alerts', { market: 'WM-US', count: 2, items: [{ type: 'drop' }] })).title, '沃尔玛美国 2 个产品销量异动');
  assert.equal(describeEvent(event('sales_alerts', { market: 'DE', count: 1, items: [] })).title, '德国站 1 个产品销量异动');
  assert.equal(describeEvent(event('sales_sync_failed', { market: 'WM-US', error: '超时' })).detail, '沃尔玛美国：超时');
  // Store channels carry their name in the notice.
  assert.equal(describeEvent(event('sales_alerts', { market: 'S-110711826780840960', label: '速卖通 波兰店铺2（海外托管）', count: 1, items: [] })).title, '速卖通 波兰店铺2（海外托管） 1 个产品销量异动');
});
