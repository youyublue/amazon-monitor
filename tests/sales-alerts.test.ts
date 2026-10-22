import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSalesRules, localDay, normalizeSalesRules, salesSyncChoices, shiftDay, type SalesMetrics } from '../shared/sales.ts';
import { median, salesAlerts } from '../server/sales-alerts.ts';

const blank: SalesMetrics = { units: 0, orders: 0, sales: 0, currency: 'USD', sessions: 0, cvr: null, adSpend: 0, adOrders: 0, acos: null, acoas: null, tacos: null, roas: null,
  clicks: 0, impressions: 0, ctr: null, cpc: null, adCvr: null, stockDays: null, fbaStock: null, rating: null, reviews: null, returnRate: null, grossProfit: null };
const day = (units: number, extra: Partial<SalesMetrics> = {}): SalesMetrics => ({ ...blank, units, ...extra });
// 17 consecutive days ending 2026-10-20 (local yesterday).
const days = Array.from({ length: 17 }, (_, i) => shiftDay('2026-10-20', i - 16));
const series = (asin: string, values: (SalesMetrics | undefined)[]) => new Map([[asin, Object.fromEntries(values.map((v, i) => [days[i], v]).filter(([, v]) => v))]]);
const usual = (n: number, last3: SalesMetrics[]) => [...Array.from({ length: 14 }, () => day(n)), ...last3];

test('median ignores promo spikes', () => {
  assert.equal(median([10, 10, 60, 60, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]), 10);
  assert.equal(median([]), null);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('drop below half of the usual level', () => {
  const values = usual(10, [day(4), day(4), day(4)]); values[3] = day(60); values[4] = day(60);
  const alerts = salesAlerts('US', days, series('B0F4DKGRDN', values), defaultSalesRules);
  assert.deepEqual(alerts.map(a => [a.type, a.asin, a.summary]), [['drop', 'B0F4DKGRDN', '近 3 天日均 4 件，平时 10 件（▼ 60%）']]);
});

test('small sellers and new products do not alert', () => {
  assert.deepEqual(salesAlerts('US', days, series('A', usual(2, [day(0), day(0), day(0)])), defaultSalesRules), []);
  const fresh: (SalesMetrics | undefined)[] = [...Array(12).fill(undefined), day(20), day(20), day(1), day(1), day(1)];
  assert.deepEqual(salesAlerts('US', days, series('B', fresh), defaultSalesRules).filter(a => a.type === 'drop' || a.type === 'surge'), []);
});

test('surge', () => {
  const alerts = salesAlerts('US', days, series('A', usual(10, [day(25), day(25), day(25)])), defaultSalesRules);
  assert.deepEqual(alerts.map(a => [a.type, a.summary]), [['surge', '近 3 天日均 25 件，平时 10 件（▲ 150%）']]);
});

test('low stock', () => {
  const low = usual(10, [day(10), day(10), day(10, { stockDays: 12 })]);
  assert.deepEqual(salesAlerts('US', days, series('A', low), defaultSalesRules).map(a => [a.type, a.summary]), [['low_stock', 'FBA 可售约 12 天']]);
  assert.deepEqual(salesAlerts('US', days, series('A', usual(10, [day(10), day(10), day(10, { stockDays: null })])), defaultSalesRules), []);
  // Walmart stock is not FBA stock.
  assert.deepEqual(salesAlerts('WM-US', days, series('A30s-US', low), defaultSalesRules).map(a => a.summary), ['可售约 12 天']);
  const soldOut = usual(10, [day(10), day(10), day(10, { stockDays: 0 })]);
  assert.deepEqual(salesAlerts('WM-US', days, series('V2-US', soldOut), defaultSalesRules).map(a => a.summary), ['可售库存为 0']);
  assert.deepEqual(salesAlerts('US', days, series('A', soldOut), defaultSalesRules).map(a => a.summary), ['FBA 可售库存为 0']);
});

test('idle ads in local currency', () => {
  const idle = usual(0, [day(0, { adSpend: 15 }), day(0, { adSpend: 10 }), day(0, { adSpend: 10 })]);
  assert.deepEqual(salesAlerts('US', days, series('A', idle), defaultSalesRules).map(a => [a.type, a.summary]), [['idle_ads', '连续 3 天 0 单，广告花费 $35']]);
  assert.deepEqual(salesAlerts('JP', days, series('A', idle), defaultSalesRules), []);
});

test('acos up', () => {
  const values = (lastSpend: number) => Array.from({ length: 17 }, (_, i) => day(10, { sales: 1000 / 7, adSpend: (i >= 10 ? lastSpend : 100) / 7 }));
  assert.deepEqual(salesAlerts('US', days, series('A', values(160)), defaultSalesRules).map(a => [a.type, a.summary]), [['acos_up', 'ACoAS 10.0% → 16.0%（近 7 天花费 $160）']]);
  assert.deepEqual(salesAlerts('US', days, series('A', values(90)), defaultSalesRules), []);
});

test('null and zero metrics never alert or divide', () => {
  const nulls = Array.from({ length: 17 }, () => ({ ...blank, units: null, sales: null, adSpend: null }));
  assert.deepEqual(salesAlerts('US', days, series('A', nulls), defaultSalesRules), []);
  const zeroSales = Array.from({ length: 17 }, () => day(5, { sales: 0, adSpend: 50 }));
  const alerts = salesAlerts('US', days, series('A', zeroSales), defaultSalesRules);
  assert.ok(alerts.every(a => !/NaN|Infinity/.test(a.summary)));
});

test('a zero usual level never gives a NaN drop, even with minBaseline 0', () => {
  const rules = { ...defaultSalesRules, minBaseline: 0 };
  const alerts = salesAlerts('DE', days, series('B0HGG56797', usual(0, [day(0), day(0), day(0)])), rules);
  assert.deepEqual(alerts.filter(a => a.type === 'drop' || a.type === 'surge'), []);
});

test('localDay uses the marketplace time zone', () => {
  const now = new Date('2026-10-20T16:30:00Z');
  assert.equal(localDay('JP', now), '2026-10-21');
  assert.equal(localDay('US', now), '2026-10-20');
  assert.equal(shiftDay('2026-10-01', -1), '2026-09-30');
});

test('rules are validated', () => {
  assert.equal(normalizeSalesRules({}).stockDays, 20);
  assert.equal(normalizeSalesRules({ idleSpend: { US: 50 } }).idleSpend.JP, 4500);
  assert.throws(() => normalizeSalesRules({ dropRatio: 1.5 }), /销量提醒规则/);
  assert.throws(() => normalizeSalesRules({ stockDays: 0 }), /销量提醒规则/);
});

test('the LingXing refresh interval defaults to 4 hours and never goes below 2', () => {
  assert.equal(normalizeSalesRules({}).syncHours, 4);
  assert.deepEqual(salesSyncChoices, [2, 4, 6, 12, 24]);
  for (const hours of salesSyncChoices) assert.equal(normalizeSalesRules({ syncHours: hours }).syncHours, hours);
  for (const bad of [1, 0.5, 0, 3, 48, '4']) assert.throws(() => normalizeSalesRules({ syncHours: bad }), /销量提醒规则/);
});
