import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DailyCell, Observation } from '../shared/types.ts';
import { periodChanges } from '../server/sales-context.ts';

const observation = (day: string, patch: Partial<Observation>): Observation => ({
  asin: 'B0F4DKGRDN', market: 'US', day, capturedAt: `${day}T08:00:00Z`, zip: '10001', status: 'complete', error: null, missing: [],
  priceCents: 12999, memberPriceCents: null, priceBasis: 'regular', currency: 'USD', couponText: '', estimatedPriceCents: null, dealText: '', activity: 'none',
  rating: 4.3, ratingsCount: 100, ratingsApproximate: false, ratingsRaw: '', availability: 'In Stock', raw: null, ...patch,
});
const cell = (o: Observation, outOfStock = false): DailyCell => ({ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1, availability: { outOfStock, capturedAt: o.capturedAt, rawText: '' } });

test('lists the price, promotion, BSR, rating and review changes between the first and last day', () => {
  const first = cell(observation('2026-10-14', { activity: 'active', promotionTypes: ['COUPON'], bsrRanks: [{ rank: 16, category: 'Robotic Vacuums' }] }));
  const last = cell(observation('2026-10-20', { priceCents: 10999, rating: 4.1, bsrRanks: [{ rank: 25, category: 'Robotic Vacuums' }] }));
  assert.deepEqual(periodChanges([last, first], 2), ['价格 $129.99 → $109.99', '活动结束：Coupon', 'BSR #16 → #25', '评分 4.3 → 4.1', '新增差评 2 条']);
});

test('small moves are not listed', () => {
  const first = cell(observation('2026-10-14', { bsrRanks: [{ rank: 16, category: 'x' }] }));
  const last = cell(observation('2026-10-20', { priceCents: 12609, bsrRanks: [{ rank: 18, category: 'x' }] }));
  assert.deepEqual(periodChanges([first, last], 0), []);
  assert.deepEqual(periodChanges([], 0), []);
});

test('a new promotion and an out-of-stock day are listed; yen has no decimals', () => {
  const first = cell(observation('2026-10-14', { market: 'JP', currency: 'JPY', priceCents: 3980000 }));
  const last = cell(observation('2026-10-20', { market: 'JP', currency: 'JPY', priceCents: 3480000, activity: 'active', promotionTypes: ['COUPON'] }), true);
  assert.deepEqual(periodChanges([first, last], 0), ['价格 ¥39,800 → ¥34,800', '新增活动：Coupon', '页面显示缺货']);
});
