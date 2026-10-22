import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { SalesStore, discoverStores, importStoreSales } from '../server/sales.ts';
import { isSalesChannel, localDay, salesPlatforms, storeChannelConfig } from '../shared/sales.ts';

// LingXing's multi-platform shop list (trimmed): Amazon and Walmart stores come back too and are left to their own imports.
const shops = [
  { store_id: '127195313973887009', platform_code: '10001', name: 'YUANZHIUS-US', site_name_cn: '美国' },
  { store_id: '110711826780840960', platform_code: '10031', name: '速卖通波兰店铺2', site_name_cn: '' },
  { store_id: '110714749278306304', platform_code: '10030', name: '跨境全托管香港店铺', site_name_cn: '' },
  { store_id: '110708745209099776', platform_code: '10006', name: 'Shopee[369727802]', site_name_cn: '马来西亚' },
  { store_id: '110708745209302528', platform_code: '10006', name: 'Shopee[391354880]', site_name_cn: '越南' },
  { store_id: '110729965656160768', platform_code: '10013', name: 'ILIFE Official Store', site_name_cn: '' },
  { store_id: '110757479087546880', platform_code: '10012', name: '美客多', site_name_cn: '跨境', currency: 'USD', status: 1 },
  { store_id: '110711828808727552', platform_code: '10026', name: 'ILIFE robot store', site_name_cn: '', currency: 'CNY', status: 2 },
];
// "销量统计" rows: by store (dataType 6) or by MSKU (dataType 3), daily values in dateCollect.
const storeRow = (storeId: string, volume: number, currencyCode: string) => ({ storeId: [storeId], volumeTotal: volume, currencyCode, dateCollect: {} });
const mskuRow = (msku: string, id: string, values: Record<string, string>, extra: Record<string, unknown> = {}) => ({
  msku: [msku], mskuId: [id], mskuAndMskuId: [`${msku}/${id}`], picUrl: `https://ae-pic-a1.aliexpress-media.com/${id}.jpg`, attribute: ['WHITE/EU/Poland'],
  platformProductTitle: [`${msku} Robot Vacuum`], dateCollect: values, currencyCode: 'EUR', ...extra,
});
function fakeClient(byStore: Record<string, Record<string, Record<string, unknown>[]>> = {}, pageSize?: number) {
  const calls: { toolId: string; params: Record<string, any> }[] = [];
  return {
    calls,
    async call(toolId: string, params: Record<string, any>) {
      calls.push({ toolId, params });
      if (toolId === 'get_multi_platform_shop_list') return shops;
      if (params.dataType === '6') {
        const all = [storeRow('110711826780840960', 2816, 'EUR'), storeRow('110708745209099776', 986, 'MYR'), storeRow('110729965656160768', 16, 'EUR'), storeRow('110708745209302528', 0, 'VND')];
        return { count: all.length, statisticsList: all };
      }
      const all = byStore[params.sids[0]]?.[params.resultType] || []; const size = pageSize ?? params.pageSize;
      return { count: all.length, statisticsList: all.slice((params.pageNum - 1) * size, params.pageNum * size) };
    },
  };
}

test('platforms run Amazon, AliExpress, Walmart, then the others; stores are channels of their own', () => {
  assert.deepEqual(salesPlatforms.map(p => p.label), ['亚马逊', '速卖通', '沃尔玛', 'Shopee', 'Lazada', 'Ozon', 'Cdiscount', '美客多']);
  assert.deepEqual(salesPlatforms.find(p => p.id === 'aliexpress')!.codes, ['10005', '10029', '10030', '10031']);
  assert.equal(isSalesChannel('S-110711826780840960'), true); assert.equal(isSalesChannel('S-abc'), false);
  const info = storeChannelConfig({ channel: 'S-1', storeId: '1', platform: 'shopee', siteLabel: '马来西亚', currency: 'MYR' });
  assert.deepEqual([info.label, info.traffic, info.ads, info.stock, info.currency], ['Shopee 马来西亚', false, false, false, 'MYR']);
  // Store figures follow LingXing's own (Beijing) day.
  assert.equal(localDay('S-1', new Date('2026-10-21T17:00:00Z')), '2026-10-22');
});

test('stores that sold in the last 30 days are found and named by site, or by store and fulfilment', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  try {
    const client = fakeClient();
    const found = await discoverStores(client, sales, '2026-10-21');
    const byStore = client.calls.find(c => c.params.dataType === '6')!.params;
    assert.deepEqual([byStore.start, byStore.end, byStore.dateUnit], ['2026-09-22', '2026-10-21', 2]);
    assert.ok(!byStore.platformCodes.includes('10001') && !byStore.platformCodes.includes('10008') && byStore.platformCodes.includes('10031'));
    assert.deepEqual(found.map(s => [s.channel, s.platform, s.siteLabel, s.currency]), [
      ['S-110711826780840960', 'aliexpress', '波兰店铺2（海外托管）', 'EUR'],
      ['S-110708745209099776', 'shopee', '马来西亚', 'MYR'],
      ['S-110729965656160768', 'cdiscount', 'ILIFE Official Store', 'EUR'],
      // A platform with no store on the page yet shows its active stores before they sell (LingXing may still be syncing).
      ['S-110757479087546880', 'mercadolibre', '跨境', 'USD'],
    ]);
    assert.equal(sales.stores().length, 4);
    // A store found once stays, even in a month without sales.
    await discoverStores({ async call(toolId: string) { return toolId === 'get_multi_platform_shop_list' ? shops : { count: 0, statisticsList: [] }; } }, sales, '2026-11-30');
    assert.equal(sales.stores().length, 4);
  } finally { store.close(); }
});

test('a store import joins daily units and sales per MSKU, page by page, and fills days without sales with zero', async () => {
  const store = new Store(':memory:'); const sales = new SalesStore(store.db);
  try {
    const id = '110711826780840960';
    const client = fakeClient({ [id]: {
      '1': [mskuRow('ILIFE A30PRO', '12000057625801840', { '2026-10-19': '3', '2026-10-21': '2' }), mskuRow('ILIFE V20', '12000057638678128', { '2026-10-20': '1' })],
      '3': [mskuRow('ILIFE A30PRO', '12000057625801840', { '2026-10-19': '899.97', '2026-10-21': '599.98' }), mskuRow('ILIFE V20', '12000057638678128', { '2026-10-20': '159.99' })],
    } }, 1);
    const result = await importStoreSales(client, sales, `S-${id}`, id, '2026-10-19', '2026-10-21');
    const asked = client.calls.filter(c => c.toolId === 'platform_v2_page_list');
    assert.deepEqual(asked.map(c => [c.params.resultType, c.params.pageNum]), [['1', 1], ['1', 2], ['3', 1], ['3', 2]]);
    assert.deepEqual(asked[0].params.sids, [id]); assert.equal(asked[0].params.dataType, '3'); assert.equal(asked[0].params.dateUnit, 4);
    assert.equal(result.days, 6);
    const rows = sales.days(`S-${id}`, '2026-10-19', '2026-10-21').map(d => [d.asin, d.day, d.metrics.units, d.metrics.sales, d.metrics.currency]);
    assert.deepEqual(rows, [
      ['ILIFE A30PRO/12000057625801840', '2026-10-19', 3, 899.97, 'EUR'], ['ILIFE A30PRO/12000057625801840', '2026-10-20', 0, 0, 'EUR'], ['ILIFE A30PRO/12000057625801840', '2026-10-21', 2, 599.98, 'EUR'],
      ['ILIFE V20/12000057638678128', '2026-10-19', 0, 0, 'EUR'], ['ILIFE V20/12000057638678128', '2026-10-20', 1, 159.99, 'EUR'], ['ILIFE V20/12000057638678128', '2026-10-21', 0, 0, 'EUR'],
    ]);
    assert.deepEqual(sales.items(`S-${id}`)[0], { key: 'ILIFE A30PRO/12000057625801840', label: 'ILIFE A30PRO', image: 'https://ae-pic-a1.aliexpress-media.com/12000057625801840.jpg', url: null, note: 'WHITE/EU/Poland' });
  } finally { store.close(); }
});
