import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewEvents } from '../server/review-events.ts';
import { SalesStore, salesMetrics } from '../server/sales.ts';
import { SalesSync } from '../server/sales-sync.ts';
import { defaultSalesRules, localDay, shiftDay } from '../shared/sales.ts';
import { describeEvent } from '../shared/review-event-text.ts';
import type { ReviewEvent } from '../shared/reviews.ts';
import type { Market } from '../shared/types.ts';

const stores = { list: [{ id: 2597, country_code: 'US' }, { id: 2615, country_code: 'JP' }] };
// A fake LingXing: one row per requested ASIN and day, units from `units(asin, day)`.
function fakeClient(units: (asin: string, day: string) => number = () => 10, walmart?: (day: string) => Record<string, unknown>[], storeSales?: Record<string, string>) {
  const calls: Record<string, any>[] = []; const walmartCalls: Record<string, any>[] = []; const storeCalls: Record<string, any>[] = []; let fail: string | null = null;
  return {
    calls, walmartCalls, storeCalls, failWith(message: string | null) { fail = message; },
    async call(toolId: string, params: Record<string, any>) {
      if (fail) throw new Error(fail);
      if (toolId === 'get_my_sids') return stores;
      if (toolId === 'get_multi_platform_shop_list') return [...(walmart ? [{ store_id: '110745187997020672', platform_code: '10008' }] : []), ...(storeSales ? [{ store_id: '110708745209099776', platform_code: '10006', name: 'Shopee[369727802]', site_name_cn: '马来西亚' }] : [])];
      if (toolId === 'platform_v2_page_list') {
        storeCalls.push(params);
        if (params.dataType === '6') return storeSales ? { count: 1, statisticsList: [{ storeId: ['110708745209099776'], volumeTotal: 900, currencyCode: 'MYR' }] } : { count: 0, statisticsList: [] };
        return { count: 1, statisticsList: [{ msku: ['V2'], mskuAndMskuId: ['V2/1'], dateCollect: storeSales || {}, currencyCode: 'MYR' }] };
      }
      if (toolId === 'platform_walmart_product_analysis_list') { walmartCalls.push(params); const data = walmart?.(params.start_date) ?? []; return { count: data.length, data }; }
      calls.push(params);
      const list = [];
      for (let d = params.start_date; d <= params.end_date; d = shiftDay(d, 1)) for (const asin of params.search_value) list.push({ asin, rdate: d, volume: units(asin, d), amount: '100', spend: '1' });
      return { total: list.length, list: list.slice(params.offset, params.offset + params.length) };
    },
  };
}
function setup(products: { asin: string; market: Market }[], client: ReturnType<typeof fakeClient> | null, start: string, rules = defaultSalesRules) {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const events = new ReviewEvents(store.db, reviews); const sales = new SalesStore(store.db);
  const clock = { now: new Date(start) };
  const sync = new SalesSync({ sales, events, products: () => products, client: () => client, rules: () => rules, now: () => clock.now });
  const later = (hours: number) => { clock.now = new Date(clock.now.getTime() + hours * 3600000); };
  const eventsOf = (type: string) => store.db.prepare('SELECT * FROM review_events WHERE type=?').all(type).map(r => ({ ...r, payload: JSON.parse(String(r.payload)) }) as Record<string, any>);
  return { store, sales, sync, later, eventsOf, clock };
}
// Rows for the last 30 local days, so a refresh does not backfill.
function seed(sales: SalesStore, market: Market, asin: string, now: Date, units: (day: string) => number = () => 10) {
  const today = localDay(market, now);
  for (let i = 0; i < 30; i++) { const d = shiftDay(today, -i); sales.save(market, asin, d, salesMetrics({ volume: units(d), amount: '100', spend: '1' })); }
}

test('refreshes each market every 4 hours, not more', async () => {
  const client = fakeClient(); const t = setup([{ asin: 'B0F4DKGRDN', market: 'US' }, { asin: 'B06XCPQTBS', market: 'JP' }], client, '2026-10-21T03:00:00Z');
  try {
    seed(t.sales, 'US', 'B0F4DKGRDN', t.clock.now); seed(t.sales, 'JP', 'B06XCPQTBS', t.clock.now);
    await t.sync.tick();
    assert.deepEqual(client.calls.map(c => c.sids).sort(), ['2597', '2615']);
    const us = client.calls.find(c => c.sids === '2597')!;
    assert.equal(us.start_date, shiftDay(localDay('US', t.clock.now), -6)); assert.equal(us.end_date, localDay('US', t.clock.now));
    t.later(1); await t.sync.tick(); assert.equal(client.calls.length, 2);
    t.later(3); await t.sync.tick(); assert.equal(client.calls.length, 4);
  } finally { t.store.close(); }
});

test('the refresh interval follows the 领星更新频率 setting', async () => {
  const client = fakeClient(); const t = setup([{ asin: 'B0F4DKGRDN', market: 'US' }], client, '2026-10-21T03:00:00Z', { ...defaultSalesRules, syncHours: 12 });
  try {
    seed(t.sales, 'US', 'B0F4DKGRDN', t.clock.now);
    await t.sync.tick(); assert.equal(client.calls.length, 1);
    t.later(6); await t.sync.tick(); assert.equal(client.calls.length, 1);
    t.later(6); await t.sync.tick(); assert.equal(client.calls.length, 2);
  } finally { t.store.close(); }
});

test('Walmart is refreshed alongside: 30 days the first time, then the last 7, one query per day', async () => {
  const client = fakeClient(undefined, () => [{ seller_sku: 'A30s-US', sales_qty: 2, sales_amount: '299.98', currency_code: 'USD', avg_sales30d: '1', non_wfs_available: 40 }]);
  const t = setup([], client, '2026-10-21T03:00:00Z');
  try {
    await t.sync.tick();
    const today = localDay('WM-US', t.clock.now);
    assert.equal(client.walmartCalls.length, 30); assert.equal(client.walmartCalls[0].start_date, shiftDay(today, -29));
    assert.equal(t.sales.days('WM-US', shiftDay(today, -29), today).length, 30);
    assert.ok(t.sales.state().markets['WM-US']?.lastSuccess);
    t.later(4); await t.sync.tick();
    assert.deepEqual(client.walmartCalls.slice(30).map(c => c.start_date), Array.from({ length: 7 }, (_, i) => shiftDay(localDay('WM-US', t.clock.now), i - 6)));
    await t.sync.refresh('WM-US'); assert.equal(client.walmartCalls.length, 44); assert.equal(client.calls.length, 0);
  } finally { t.store.close(); }
});

test('stores are found and refreshed with the rest: 30 days the first time, then the last 7', async () => {
  const client = fakeClient(undefined, undefined, { '2026-10-20': '4' });
  const t = setup([], client, '2026-10-21T03:00:00Z');
  try {
    await t.sync.tick();
    const today = localDay('S-110708745209099776', t.clock.now);
    const imports = () => client.storeCalls.filter(c => c.dataType === '3');
    assert.deepEqual(imports().map(c => [c.start, c.end, c.resultType]), [[shiftDay(today, -29), today, '1'], [shiftDay(today, -29), today, '3']]);
    assert.equal(t.sales.days('S-110708745209099776', '2026-10-20', '2026-10-20')[0].metrics.units, 4);
    t.later(4); await t.sync.tick();
    assert.deepEqual(imports().slice(2).map(c => c.start), [shiftDay(localDay('S-110708745209099776', t.clock.now), -6), shiftDay(localDay('S-110708745209099776', t.clock.now), -6)]);
    // Store discovery follows the refresh interval too.
    assert.equal(client.storeCalls.filter(c => c.dataType === '6').length, 2);
  } finally { t.store.close(); }
});

test('backfills 30 days for a product without rows', async () => {
  const client = fakeClient(); const t = setup([{ asin: 'B0HGG56797', market: 'US' }], client, '2026-10-21T03:00:00Z');
  try {
    await t.sync.tick();
    assert.equal(client.calls[0].start_date, shiftDay(localDay('US', t.clock.now), -29));
    assert.equal(t.sales.days('US', '2026-09-01', '2026-10-31').length, 30);
  } finally { t.store.close(); }
});

test('a long ERP outage is caught up from the last successful day', async () => {
  const client = fakeClient();
  const asin = 'B0F4DKGRDN';
  const t = setup([{ asin, market: 'US' }], client, '2026-10-21T03:00:00Z');
  try {
    seed(t.sales, 'US', asin, t.clock.now);
    await t.sync.tick();
    const lastDay = localDay('US', t.clock.now);
    client.failWith('领星密钥无效或已过期');
    t.later(24 * 9);
    await t.sync.tick();
    assert.equal(localDay('US', new Date(t.sales.state().markets.US!.lastSuccess!)), lastDay);
    client.failWith(null);
    t.later(24);
    await t.sync.tick();
    const recovered = localDay('US', t.clock.now);
    assert.equal(client.calls.at(-1)?.start_date, lastDay);
    assert.equal(client.calls.at(-1)?.end_date, recovered);
    assert.equal(t.sales.days('US', lastDay, recovered).length, 11);

    t.later(24 * 35);
    await t.sync.tick();
    const today = localDay('US', t.clock.now);
    assert.equal(client.calls.at(-1)?.start_date, shiftDay(today, -29));
  } finally { t.store.close(); }
});

test('failure keeps data, records the error and notifies once', async () => {
  const client = fakeClient(); const t = setup([{ asin: 'B0F4DKGRDN', market: 'US' }], client, '2026-10-21T03:00:00Z');
  try {
    seed(t.sales, 'US', 'B0F4DKGRDN', t.clock.now, () => 7);
    client.failWith('领星密钥无效或已过期，请在“采集设置”里更新');
    await t.sync.tick(); t.later(1); await t.sync.tick();
    assert.ok(t.sales.days('US', '2026-09-01', '2026-10-31').every(d => d.metrics.units === 7));
    assert.match(t.sales.state().markets.US?.lastError || '', /领星密钥无效/);
    assert.equal(t.eventsOf('sales_sync_failed').length, 1);
    assert.match(describeEvent(t.eventsOf('sales_sync_failed')[0] as unknown as ReviewEvent).title, /领星销量更新失败/);
    client.failWith(null); t.later(1); await t.sync.tick();
    assert.equal(t.sales.state().markets.US?.lastError, null);
  } finally { t.store.close(); }
});

test('daily summary after 09:00 local, once', async () => {
  // Tokyo 08:30 on 10-21; yesterday (10-20) and the two days before it sold 1 instead of 10.
  const start = '2026-10-20T23:30:00Z'; const yesterday = '2026-10-20';
  const units = (d: string) => d >= shiftDay(yesterday, -2) ? 1 : 10;
  const client = fakeClient((_asin, d) => units(d)); const t = setup([{ asin: 'B06XCPQTBS', market: 'JP' }], client, start);
  try {
    seed(t.sales, 'JP', 'B06XCPQTBS', t.clock.now, units);
    await t.sync.tick(); assert.equal(t.eventsOf('sales_alerts').length, 0);
    t.later(0.7); await t.sync.tick();
    const events = t.eventsOf('sales_alerts');
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].payload, { market: 'JP', label: '日本站', count: 1, items: [{ asin: 'B06XCPQTBS', type: 'drop' }] });
    assert.equal(events[0].day, yesterday);
    assert.deepEqual(describeEvent(events[0] as unknown as ReviewEvent), { title: '日本站 1 个产品销量异动', detail: '销量突然下跌' });
    t.later(1); await t.sync.tick(); assert.equal(t.eventsOf('sales_alerts').length, 1);
  } finally { t.store.close(); }
});

test('a failing refresh after 09:00 sends no anomaly summary, and stale data is not read as a drop', async () => {
  const client = fakeClient(); const t = setup([{ asin: 'B06XCPQTBS', market: 'JP' }], client, '2026-10-21T01:00:00Z');   // 10:00 JST
  try {
    seed(t.sales, 'JP', 'B06XCPQTBS', new Date('2026-10-17T01:00:00Z'));   // data ends 4 days ago
    client.failWith('领星接口错误'); await t.sync.tick();
    assert.equal(t.eventsOf('sales_sync_failed').length, 1); assert.equal(t.eventsOf('sales_alerts').length, 0);
    assert.equal(t.sales.state().notified.JP, undefined);
  } finally { t.store.close(); }
});

test('the bell only reports anomalies that are new since the last summary', async () => {
  // Same drop on two days: one summary. A new low-stock alert on day 3: a summary with only that one.
  const units = (d: string) => d >= '2026-10-18' ? 1 : 10;
  const client = fakeClient((_a, d) => units(d)); const t = setup([{ asin: 'B06XCPQTBS', market: 'JP' }], client, '2026-10-21T00:30:00Z');
  try {
    seed(t.sales, 'JP', 'B06XCPQTBS', t.clock.now, units);
    await t.sync.tick(); assert.equal(t.eventsOf('sales_alerts').length, 1);
    t.later(24); await t.sync.tick(); assert.equal(t.eventsOf('sales_alerts').length, 1);
    t.later(24);
    // Day 3: LingXing now reports 5 days of stock left.
    const original = client.call.bind(client);
    client.call = async (toolId: string, params: Record<string, any>) => { const r = await original(toolId, params); for (const row of ((r as any).list || []) as any[]) if (row.rdate === '2026-10-22') row.available_days = 5; return r; };
    await t.sync.tick();
    const events = t.eventsOf('sales_alerts');
    assert.equal(events.length, 2);
    assert.deepEqual(events[1].payload.items, [{ asin: 'B06XCPQTBS', type: 'low_stock' }]);
  } finally { t.store.close(); }
});

test('no client configured → nothing happens', async () => {
  const t = setup([{ asin: 'B0F4DKGRDN', market: 'US' }], null, '2026-10-21T03:00:00Z');
  try { await t.sync.tick(); assert.deepEqual(t.sales.state(), { markets: {}, notified: {} }); } finally { t.store.close(); }
});
