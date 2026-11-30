import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { LogisticsBook } from '../shared/logistics/types.ts';
import { validate } from '../shared/logistics/ledger.js';
import { permissionFor } from '../server/auth.ts';
import { LogisticsStore } from '../server/logistics.ts';
import { mergeLogisticsBook } from '../server/logistics-merge.ts';
import { LogisticsSync, readLogisticsSales, readLogisticsSource } from '../server/logistics-sync.ts';

const date = '2026-11-24';
const shipment = (id: string, status: string, received = 0) => ({ shipment_id: id, shipment_status: status,
  sid: 8, gmt_create: '2026-09-01 17:00', sta_inbound_plan_id: 'p1', destination_fulfillment_center_id: 'TCY1',
  orig_ship_to_address: { ship_to_state_or_province_code: 'CA', ship_to_city: 'Stockton' },
  sta_delivery_start_date: '2026-12-01', sta_delivery_end_date: '2026-12-07', date_info: [{ status_name: 'SHIPPED', status_time: '2026-09-04' }],
  item_list: [{ sku: 'V2', msku: 'V2-A', quantity_shipped: 12, quantity_received: received, quantity_shipped_local: 0 },
    { sku: 'V2', msku: 'V2-B', quantity_shipped: 3, quantity_received: 0, quantity_shipped_local: 0 }],
});
const stock = (id: number) => ({ unique_id: id, sid: 8, sku: '', seller_sku: `A${id}`, afn_fulfillable_quantity: 4,
  afn_reserved_quantity: 2, afn_unsellable_quantity: 1 });
function sourceClient({ brokenStock = false, brokenSales = false, beforeStock }: { brokenStock?: boolean; brokenSales?: boolean; beforeStock?: () => void } = {}) {
  return { call: async (toolId: string, p: Record<string, unknown>) => {
    if (toolId === 'get_my_sids') return { list: [{ id: 7, country_code: 'DE', name: 'DE', is_concept: 1 }, { id: 8, country_code: 'US', name: 'US shop' }] };
    if (toolId === 'get_fba_stock_list') {
      assert.equal(p.sid, '8');
      if (p.offset === 0) beforeStock?.();
      return { list: p.offset === 0 ? [stock(1)] : brokenStock ? [] : [stock(2)], total: 2 };
    }
    if (toolId === 'query_product_performance_asin_lists') {
      if (brokenSales) throw new Error('销量查询失败');
      assert.equal(p.sids, '8');
      assert.equal(p.summary_field, 'msku');
      assert.equal(Date.parse(String(p.end_date)) - Date.parse(String(p.start_date)), 89 * 86400000);
      return { total: 2, list: p.offset === 0
        ? [{ msku_sid_str: 'V2-Black$|$8$|$B0123$|$V2$|$null', volume: 3, item_name: 'V2 Robot Vacuum' }]
        : [{ msku_sid_str: 'W450-US$|$8$|$B0124$|$null', volume: 0, item_name: 'W450 Robot Vacuum' }] };
    }
    assert.equal(toolId, 'get_fba_shipment_list');
    assert.equal(p.sids, '8');
    if (p.is_closed === '0') return { list: [shipment('FBA1', 'SHIPPED'), shipment('FBA2', 'WORKING')], total: 2 };
    assert.equal(Date.parse(String(p.end_date)) - Date.parse(String(p.start_date)), 59 * 86400000);
    if (p.search_field_time === 'closed_date') return { list: [shipment('FBA1', 'CLOSED', 9)], total: 1 };
    return { list: [], total: 0 };
  } };
}

test('sales cover two adjacent 90-day periods and keep the same-shop MSKU totals', async () => {
  const sales = await readLogisticsSales(sourceClient(), [8], date);
  assert.deepEqual([sales.startDate, sales.endDate], ['2026-05-29', '2026-11-24']);
  assert.deepEqual(sales.rows, [
    { sid: 8, msku: 'V2-Black', sku: 'V2', title: 'V2 Robot Vacuum', volume: 6 },
    { sid: 8, msku: 'W450-US', sku: '', title: 'W450 Robot Vacuum', volume: 0 },
  ]);
});

const original: LogisticsBook = {
  warehouses: [
    { code: 'TCY1', region: 'west', kind: 'amazon', address: 'Stockton', days: 35, seaDays: 25 },
    { code: 'LOCAL', region: 'west', kind: 'thirdParty', address: 'Stockton', days: 40 },
  ],
  batches: [
    { id: 'original', date: '2026-09-01', name: '自定义批次名', lines: [
      { shipment: 'FBA1', model: 'V2', warehouse: 'LOCAL', stage: 'awaitingClearance', qty: 15, received: 7, listed: 1,
        mode: 'sea', trip: '手工船名', arrivedAt: '2026-10-01T10:00', lx: { sid: 8, status: 'SHIPPED', received: 7, warehouse: 'TCY1' } },
    ] },
    { id: 'manual', date: '2026-09-01', name: '手工货件', lines: [{ shipment: 'FBA2', warehouse: 'TCY1', model: 'V2', qty: 8, received: 0 }] },
  ],
};

test('logistics pulls all US pages, reconciles closed shipments, and preserves local transport data', async () => {
  const data = await readLogisticsSource(sourceClient(), date);
  assert.equal(data.shipments.length, 2);
  assert.equal(data.shipments.find(s => s.id === 'FBA1')?.status, 'CLOSED');
  assert.deepEqual(data.inventory.rows.map(row => [row.id, row.available, row.reserved, row.unsellable]), [[1, 4, 2, 1], [2, 4, 2, 1]]);
  const book = mergeLogisticsBook(original, data.shipments, data.inventory, data.source);
  validate(book, date);
  assert.deepEqual(book.warehouses, original.warehouses);
  assert.deepEqual(book.batches[1], original.batches[1]);
  const batch = book.batches[0];
  const line = batch.lines[0];
  assert.equal(batch.name, '自定义批次名');
  assert.equal(line.stage, 'closed');
  assert.equal(line.received, 9);
  assert.equal(line.listed, 1);
  assert.equal(line.qty, 15);
  assert.equal(line.warehouse, 'LOCAL');
  assert.equal(line.trip, '手工船名');
  assert.equal(line.arrivedAt, '2026-10-01T10:00');
  const again = mergeLogisticsBook(book, data.shipments, data.inventory, data.source);
  assert.deepEqual(again, book);
});

test('a closed LingXing item with zero declared and positive receipts keeps the reported counts', async () => {
  const data = await readLogisticsSource(sourceClient(), date);
  const shipment = { ...data.shipments[0], id: 'FBA-ZERO', items: [{ sku: 'V2', msku: 'V2-A', decl: 0, rec: 1, local: 0 }] };
  const merged = mergeLogisticsBook(original, [shipment], data.inventory, data.source);
  validate(merged, date);
  const line = merged.batches.at(-1)!.lines[0];
  assert.deepEqual([line.qty, line.received, line.lx?.declared, line.lx?.received], [0, 1, 0, 1]);
  delete line.lx;
  assert.throws(() => validate(merged, date), /发货量/);
});

test('logistics waits until 07:30 Beijing, skips duplicate jobs, and leaves the book on data error', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const store = new LogisticsStore(db);
    store.save(0, original);
    let now = new Date('2026-11-23T23:29:00Z');
    let jobs = 0;
    const sync = new LogisticsSync({ store, configured: () => true, now: () => now, client: () => {
      jobs++;
      return sourceClient({ brokenStock: jobs === 2, brokenSales: jobs === 3, beforeStock: jobs === 1 ? () => {
        const snapshot = store.read();
        const book = { ...snapshot.book, warehouses: snapshot.book.warehouses.map(w => w.code === 'TCY1' ? { ...w, days: 37 } : w) };
        store.save(snapshot.revision, book);
      } : undefined });
    } });
    assert.equal(sync.tick(), undefined);
    now = new Date('2026-11-23T23:30:00Z');
    const started = sync.tick();
    assert.ok(sync.status().busy);
    assert.equal(sync.refresh(), started);
    await started;
    assert.equal(jobs, 1);
    assert.equal(store.read().book.warehouses[0].days, 37);
    assert.equal(sync.tick(), undefined);
    const previous = store.read();
    assert.equal(previous.book.sales?.rows[0].volume, 6);
    now = new Date('2026-11-24T23:30:00Z');
    await sync.tick();
    assert.match(sync.status().error ?? '', /分页/);
    assert.deepEqual(store.read(), previous);
    assert.equal(sync.tick(), undefined);
    now = new Date('2026-11-25T00:00:00Z');
    await sync.tick();
    assert.equal(jobs, 3);
    assert.equal(sync.status().error, null);
    assert.equal(store.read().book.inventory?.date, '2026-11-25');
    assert.equal(store.read().book.lingxing?.salesError, '销量查询失败');
    assert.deepEqual(store.read().book.sales, previous.book.sales);
    assert.equal(permissionFor('POST', '/api/logistics/sync', undefined), 'logisticsSync');
  } finally { db.close(); }
});

test('the scheduled four-site sync looks up shops once and isolates a failed market', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const store = new LogisticsStore(db);
    const shopData = [{ id: 8, country_code: 'US', name: 'US shop' }, { id: 9, country_code: 'DE', name: 'DE shop' },
      { id: 10, country_code: 'JP', name: 'JP shop' }, { id: 11, country_code: 'MX', name: 'MX shop' }];
    store.save(0,{ market: 'DE', warehouses: [], batches: [] },'DE');
    const calls: [string, number][] = [];
    const currencies = new Map([[8,'USD'], [10,'JPY'], [11,'MXN']]);
    const client = { call: async (tool: string, p: Record<string, unknown>) => {
      const sid = Number(p.sids ?? p.sid ?? 0);
      calls.push([tool, sid]);
      if (tool === 'get_my_sids') return { list: shopData };
      if (sid === 9) throw new Error('德国站货件响应异常');
      if (tool === 'get_fba_shipment_list') {
        const list = p.is_closed === '0' ? [{ ...shipment('FBA1', 'SHIPPED'), sid }] : [];
        return { list, total: list.length };
      }
      if (tool === 'get_fba_stock_list') return { list: [{ ...stock(100), sid }], total: 1 };
      assert.equal(p.currency_code, currencies.get(sid));
      return { list: [{ msku_sid_str: `V2$|$${sid}$|$ASIN$|$V2`, volume: sid, item_name: 'V2 Robot Vacuum' }], total: 1 };
    } };
    const sync = new LogisticsSync({ store, configured: () => true, now: () => new Date('2026-11-24T23:30:00Z'), client: () => client });
    await sync.tick();
    assert.equal(calls.filter(([tool])=>tool==='get_my_sids').length,1);
    assert.equal(store.read('DE').revision, 1);
    assert.match(sync.status('DE').error ?? '', /德国站/);
    assert.equal(store.read().book.warehouses[0].days, 30);
    assert.equal(store.read('JP').book.warehouses[0].days, null);
    assert.equal(store.read('JP').book.inventory?.rows[0].sid, 10);
    assert.equal(store.read('MX').book.sales?.rows[0].volume, 22);
    assert.equal(sync.status('JP').requests, 6);
    calls.length = 0;
    await sync.refresh(['MX']);
    assert.ok(calls.every(([tool, sid]) => tool === 'get_my_sids' || sid === 11));
    assert.equal(store.read('MX').revision, 2);
    assert.equal(store.read('JP').revision, 1);
  } finally { db.close(); }
});
