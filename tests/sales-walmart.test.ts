import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { SalesStore, importWalmartSales, walmartMetrics } from '../server/sales.ts';
import { channelConfig, isSalesChannel, localDay, salesChannels, salesPlatforms } from '../shared/sales.ts';
import { thumbUrl } from '../shared/thumb.ts';

// One SKU of one day as LingXing's "Walmart 产品表现" returns it (trimmed); stock fields are today's snapshot.
const row = (sku: string, qty: number, extra: Record<string, unknown> = {}) => ({
  seller_sku: sku, platform_product_id: '20728974573', platform_product_name: `ILIFE ${sku} Robot Vacuum`, image_url: `https://i5.walmartimages.com/${sku}.jpeg`,
  item_url: `http://www.walmart.com/ip/${sku}`, platform_status: 0, sales_qty: qty, order_qty: qty, sales_amount: String(qty * 149.99), currency_code: 'USD',
  ad_spend: '0.00', ad_sales: '0.00', ad_orders: 0, ad_clicks: 0, ad_impressions: 0, acos: '0.0000', roas: '0.00', ctr: '0.0000', cpc: '0.00', ad_cvr: '0.0000',
  non_wfs_available: 90, wfs_available: 0, wfs_inbound: 140, avg_sales30d: '0.6', refund_rate: '0.0000', gross_profit: '599.96', ...extra,
});
const shops = [
  { store_id: '127195313973887009', platform_code: '10001', name: 'YUANZHIUS-US' },
  { store_id: '110745187997020672', platform_code: '10008', name: '沃尔玛3P', country_code: 'US' },
];
function fakeClient(byDay: Record<string, Record<string, unknown>[]>, pageSize?: number) {
  const calls: { toolId: string; params: Record<string, any> }[] = [];
  return {
    calls,
    async call(toolId: string, params: Record<string, any>) {
      calls.push({ toolId, params });
      if (toolId === 'get_multi_platform_shop_list') return shops;
      const all = byDay[params.start_date] || []; const size = pageSize ?? params.page_size;
      return { count: all.length, data: all.slice((params.page_num - 1) * size, params.page_num * size), total: {} };
    },
  };
}

test('Walmart is a sales channel of its own platform, next to the four Amazon sites', () => {
  assert.deepEqual(salesChannels, ['US', 'DE', 'JP', 'MX', 'WM-US']);
  assert.deepEqual(salesPlatforms.map(p => [p.label, p.channels]), [['亚马逊', ['US', 'DE', 'JP', 'MX']], ['沃尔玛', ['WM-US']]]);
  assert.equal(channelConfig['WM-US'].currency, 'USD'); assert.equal(channelConfig['WM-US'].traffic, false); assert.equal(channelConfig.US.traffic, true);
  assert.equal(isSalesChannel('WM-US'), true); assert.equal(isSalesChannel('WM'), false);
  assert.equal(localDay('WM-US', new Date('2026-10-21T03:00:00Z')), localDay('US', new Date('2026-10-21T03:00:00Z')));
});

test('Walmart metrics: sales, orders, ads and stock days from the 30-day average; no traffic figures', () => {
  const m = walmartMetrics(row('A30s-US', 4, { ad_spend: '12.50', ad_clicks: 30 }));
  assert.equal(m.units, 4); assert.equal(m.orders, 4); assert.equal(m.sales, 599.96); assert.equal(m.adSpend, 12.5); assert.equal(m.clicks, 30);
  assert.equal(m.fbaStock, 90); assert.equal(m.stockDays, 150); assert.equal(m.sessions, null); assert.equal(m.cvr, null); assert.equal(m.currency, 'USD');
  assert.equal(walmartMetrics(row('D90-US', 0, { avg_sales30d: '0.0' })).stockDays, null);
});

test('the Walmart import asks for each day on its own, only Walmart stores and published listings, page by page', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  try {
    const client = fakeClient({ '2026-10-18': [row('A30s-US', 4), row('A30 Pro-US', 1), row('V5s plus-US', 0)], '2026-10-19': [row('A30 Pro-US', 1)] }, 2);
    const result = await importWalmartSales(client, sales, '2026-10-18', '2026-10-19');
    const reports = client.calls.filter(c => c.toolId === 'platform_walmart_product_analysis_list');
    assert.deepEqual(reports.map(c => [c.params.start_date, c.params.end_date, c.params.page_num]), [['2026-10-18', '2026-10-18', 1], ['2026-10-18', '2026-10-18', 2], ['2026-10-19', '2026-10-19', 1]]);
    assert.deepEqual(reports[0].params.sids, ['110745187997020672']); assert.deepEqual(reports[0].params.product_status, ['0']); assert.equal(reports[0].params.dimension_type, 1);
    assert.equal(result.days, 4);
    assert.deepEqual(sales.days('WM-US', '2026-10-18', '2026-10-19').map(d => [d.asin, d.day, d.metrics.units]),
      [['A30 Pro-US', '2026-10-18', 1], ['A30 Pro-US', '2026-10-19', 1], ['A30s-US', '2026-10-18', 4], ['V5s plus-US', '2026-10-18', 0]]);
    assert.deepEqual(sales.items('WM-US').find(i => i.key === 'A30s-US'), { key: 'A30s-US', label: 'A30s', image: 'https://i5.walmartimages.com/A30s-US.jpeg', url: 'http://www.walmart.com/ip/A30s-US' });
    assert.deepEqual(sales.items('WM-US').map(i => i.label).sort(), ['A30 Pro', 'A30s', 'V5s plus']);
  } finally { store.close(); }
});

test('without a Walmart store nothing is asked for or stored', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  try {
    const client = { calls: 0, async call(toolId: string) { this.calls++; return toolId === 'get_multi_platform_shop_list' ? [shops[0]] : { count: 0, data: [] }; } };
    assert.equal((await importWalmartSales(client, sales, '2026-10-18', '2026-10-19')).days, 0);
    assert.equal(client.calls, 1); assert.deepEqual(sales.items('WM-US'), []);
    await assert.rejects(importWalmartSales(client, sales, '2026-07-01', '2026-10-19'), /90 天/);
  } finally { store.close(); }
});

test('Walmart pictures in lists are asked for small', () => {
  assert.equal(thumbUrl('https://i5.walmartimages.com/asr/a.jpeg'), 'https://i5.walmartimages.com/asr/a.jpeg?odnHeight=96&odnWidth=96&odnBg=FFFFFF');
  assert.equal(thumbUrl('/product-images/B0F4DKGRDN.png'), '/thumb/product-images/B0F4DKGRDN.png');
  assert.equal(thumbUrl('https://m.media-amazon.com/images/I/a.jpg'), 'https://m.media-amazon.com/images/I/a.jpg');
});
