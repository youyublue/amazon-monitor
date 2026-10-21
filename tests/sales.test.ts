import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { SalesStore, importSales, salesMetrics } from '../server/sales.ts';

// A daily row as LingXing's "ASIN product performance" returns it (trimmed).
const row = (asin: string, rdate: string, volume: number, extra: Record<string, unknown> = {}) => ({
  asin, rdate, volume, amount: String(volume * 100), order_items: volume, sessions: volume * 10, cvr: '0.0730', spend: '12.50', acos: '0.2285',
  acoas: '0.1392', tacos: '0.1392', roas: '4.38', clicks: 917, impressions: 75427, ctr: '0.0122', cpc: '1.44', ad_cvr: '0.0676',
  ad_order_quantity: 62, available_days: 15, afn_fulfillable_quantity: 399, avg_star: '4.2', reviews_count: 24435, currency_code: 'USD',
  gross_profit: '-877.32', return_goods_rate: '0.0090', principal_names: ['JAMIE'], item_name: 'ILIFE V2', ...extra,
});

test('daily metrics are read as numbers; missing or blank values stay unknown, not zero', () => {
  const m = salesMetrics(row('B0F4DKGRDN', '2026-10-18', 111));
  assert.equal(m.units, 111); assert.equal(m.sales, 11100); assert.equal(m.adSpend, 12.5); assert.equal(m.acos, 0.2285); assert.equal(m.cvr, 0.073);
  assert.equal(m.currency, 'USD');
  const blank = salesMetrics({ asin: 'B0F4DKGRDN', rdate: '2026-10-18', volume: 0, acos: '', spend: null });
  assert.equal(blank.units, 0); assert.equal(blank.acos, null); assert.equal(blank.adSpend, null);
});

test('a day is stored once per marketplace and ASIN; importing again replaces it', () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  try {
    sales.save('US', 'B0F4DKGRDN', '2026-10-18', salesMetrics(row('B0F4DKGRDN', '2026-10-18', 111)));
    sales.save('US', 'B0F4DKGRDN', '2026-10-18', salesMetrics(row('B0F4DKGRDN', '2026-10-18', 114)));
    sales.save('DE', 'B0F2TF7RJP', '2026-10-18', salesMetrics(row('B0F2TF7RJP', '2026-10-18', 20)));
    assert.deepEqual(sales.days('US', '2026-10-01', '2026-10-31').map(d => [d.asin, d.day, d.metrics.units]), [['B0F4DKGRDN', '2026-10-18', 114]]);
    assert.equal(sales.days('DE', '2026-10-01', '2026-10-31').length, 1);
  } finally { store.close(); }
});

test('import asks each marketplace for its own stores and ASINs, page by page, and keeps the daily rows', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  const calls: { toolId: string; params: Record<string, unknown> }[] = [];
  const client = {
    async call(toolId: string, params: Record<string, unknown>) {
      calls.push({ toolId, params });
      if (toolId === 'get_my_sids') return { list: [{ id: 2597, country_code: 'US', name: 'YUANZHIUS-US' }, { id: 7186, country_code: 'US', name: 'FANCLEAN-US-US' }, { id: 3260, country_code: 'DE', name: 'YUANZHI-EU-DE' }, { id: 3258, country_code: 'UK', name: 'YUANZHI-EU-UK' }] };
      const asins = params.search_value as string[];
      const all = asins.flatMap(a => ['2026-10-18', '2026-10-19', '2026-10-20'].map((d, i) => row(a, d, i + 1)));
      const offset = params.offset as number; const length = params.length as number;
      return { total: all.length, list: all.slice(offset, offset + length) };
    },
  };
  try {
    const result = await importSales(client, sales, [{ asin: 'B0F4DKGRDN', market: 'US' }, { asin: 'B0G5YDVR99', market: 'US' }, { asin: 'B0F2TF7RJP', market: 'DE' }], '2026-10-18', '2026-10-20', 4);
    assert.deepEqual(result, { days: 9, markets: { US: 6, DE: 3 }, missing: [] });
    const us = calls.filter(c => c.toolId === 'query_product_performance_asin_lists' && c.params.sids === '2597,7186');
    assert.equal(us.length, 2);   // 6 rows, 4 per page
    assert.equal(us[0].params.currency_code, 'USD'); assert.equal(us[0].params.date_view_type, 'day');
    assert.deepEqual(us[0].params.search_value, ['B0F4DKGRDN', 'B0G5YDVR99']);
    assert.equal(calls.find(c => c.params.sids === '3260')?.params.currency_code, 'EUR');
    assert.deepEqual(sales.days('US', '2026-10-18', '2026-10-20').filter(d => d.asin === 'B0G5YDVR99').map(d => d.metrics.units), [1, 2, 3]);
  } finally { store.close(); }
});

test('ASINs with no row at all are reported; the range is limited to 90 days', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  const client = { async call(toolId: string) { return toolId === 'get_my_sids' ? { list: [{ id: 3260, country_code: 'DE' }] } : { total: 0, list: [] }; } };
  try {
    assert.deepEqual(await importSales(client, sales, [{ asin: 'B0HGG56797', market: 'DE' }], '2026-10-18', '2026-10-20'), { days: 0, markets: { DE: 0 }, missing: ['DE B0HGG56797'] });
    await assert.rejects(() => importSales(client, sales, [], '2026-01-01', '2026-10-20'), /90 天/);
  } finally { store.close(); }
});
