import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LogisticsStore } from '../server/logistics.ts';
import { permissionFor } from '../server/auth.ts';
import { today } from '../shared/logistics/ledger.js';
import { modelCatalog } from '../shared/logistics/inventory.js';
import type { LogisticsInventoryRow, LogisticsLine, LogisticsSale } from '../shared/logistics/types.ts';

test('logistics saves shared data across store instances and refuses stale or invalid writes', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const store = new LogisticsStore(db);
    assert.equal(store.read().revision, 0);
    const book = {
      warehouses: [{ code: 'WEST', address: 'California', kind: 'amazon', region: 'west', days: 30 }],
      batches: [{ id: 'one', name: '第一批', date: today(),
        lines: [{ shipment: 'FBA1', warehouse: 'WEST', model: 'V2', qty: 80, received: 10, listed: 2, stage: 'sailing' }] }],
      inventory: { market: 'US', date: today(), rows: [
        {id: 1, sid: 1, store: 'US', sku: 'S90Pro', msku: 'SKU1', available: 50, reserved: 3, unsellable: 0},
      ]},
    };
    assert.equal(store.save(0, book)?.revision, 1);
    assert.equal(store.save(0, {warehouses: [], batches: []}), null);
    assert.throws(() => store.save(1, {...book, warehouses: []}), /目的仓/);
    assert.throws(() => store.save(1, {...book, inventory: {...book.inventory, date: '2026-02-30'}}), /库存快照/);
    const reopened = new LogisticsStore(db).read();
    assert.equal(reopened.revision, 1);
    assert.deepEqual(reopened.book, book);
    assert.equal(permissionFor('GET', '/api/logistics/book', undefined), null);
    assert.equal(permissionFor('PUT', '/api/logistics/book', undefined), 'logisticsEdit');
  } finally {
    db.close();
  }
});

test('legacy US logistics data migrates once and each market has its own revision', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE logistics_book(id INTEGER PRIMARY KEY, revision INTEGER, updatedAt TEXT, book TEXT);
      INSERT INTO logistics_book VALUES (1, 12, '2026-11-29T23:30:00Z', '{"warehouses":[],"batches":[],"modelOverrides":{"machine:V2":{"active":true}}}');`);
    const store = new LogisticsStore(db);
    assert.equal(store.read().revision, 12);
    assert.equal(store.read().book.modelOverrides?.['machine:V2'].active, true);
    const japan = { market: 'JP', warehouses: [{ code: 'NRT1', region: 'local', kind: 'amazon', days: null, address: 'Chiba' }], batches: [] };
    assert.equal(store.save(0, japan, 'JP')?.revision, 1);
    assert.equal(store.save(0, japan, 'JP'), null);
    assert.throws(() => store.save(0, japan, 'DE'), /当前站点/);
    assert.throws(() => store.save(0, {...japan, inventory: { market: 'US', date: today(), rows: [] }}, 'JP'), /库存快照/);
    assert.equal(store.read('DE').revision, 0);
    assert.equal(store.save(12, {...store.read().book, modelOverrides: {} })?.revision, 13);
    const reopened = new LogisticsStore(db);
    assert.equal(reopened.read().revision, 13);
    assert.deepEqual(reopened.read('JP').book, japan);
  } finally { db.close(); }
});

test('the logistics catalog separates accessories, groups machine variants, and retains zero-transit models', () => {
  const line = (model: string, msku = model, shipmentName = ''): LogisticsLine => ({
    shipment: 'FBA1', warehouse: 'WEST', model, qty: 10, received: 0,
    lx: { sid: 1, shipmentName, items: [{ sku: model, msku, decl: 10, rec: 0, local: 0 }] },
  });
  const stock = (id: number, msku: string, available: number): LogisticsInventoryRow => ({
    id, sid: 1, store: 'US', sku: '', msku, available, reserved: 0, unsellable: 0,
  });
  const sale = (msku: string, title: string, volume: number): LogisticsSale => ({ sid: 1, sku: '', msku, title, volume });
  const shipments = [line('V2', 'SKU1', 'STA-V2-500-2'), line('V2-US-Black'), line('D90-RB01'), line('BUNDLE', 'BUNDLE', 'STA-Part-536')];
  const sales = [sale('SKU1', 'ILIFE V2 Robot Vacuum with a Replacement Filter', 7), sale('V2-US-Black', 'ILIFE V2 Robot Vacuum', 3),
    sale('D90-RB01', 'Roller Brush Replacement for ILIFE D90 Cordless Vacuum', 4), sale('W450-US', 'ILIFE Shinebot W450 Floor Washing Robot', 0),
    sale('ILIFES8V-USA', 'ILIFE V8s Robot Vacuum and Mop Combo', 0), sale('V10-Pro-White', 'V10 Pro Robot Vacuum', 1)];
  const stockRows = [stock(1,'SKU1',5), stock(2,'V10-Pro-White',0), stock(3,'D90-RB01',18), stock(4,'BUNDLE',9)];
  const models = modelCatalog(shipments, stockRows, sales);
  assert.deepEqual(models.filter(model => model.active).map(model => model.name), ['V2', 'V10 Pro']);
  const v2 = models.find(model => model.name === 'V2')!;
  assert.deepEqual([v2.lines.length, v2.available, v2.volume], [2, 5, 10]);
  assert.equal(models.find(model => model.name === 'V10 Pro')?.stock[0].available, 0);
  assert.deepEqual(models.filter(model => model.kind === 'accessory').map(model => model.name), ['D90-RB01', 'BUNDLE']);
  assert.ok(models.some(model => model.name === 'V8s' && model.kind === 'machine' && !model.active));
  const overrides = { 'machine:W450': { active: true }, 'machine:V2': { active: false } };
  assert.deepEqual(modelCatalog(shipments, stockRows, sales, overrides).filter(model => model.active).map(model => model.name).sort(), ['V10 Pro', 'W450']);
});

test('localised listing titles distinguish machines from replacement parts', () => {
  const sale = (msku: string, title: string): LogisticsSale => ({ sid: 1, sku: '', msku, title, volume: 1 });
  const models = modelCatalog([], [], [
    sale('robot-de', 'ZACO V5s Staubsaugroboter mit Zubehör'), sale('item-de', 'Ersatzbürsten für Staubsaugroboter'),
    sale('cleaner-de', 'EASINE D90 Akku Nass Trockensauger'), sale('replacement-de', 'E20 Pro Roboterstaubsauger Ersatz-Seitenbu\u0308rsten 4pcs'),
    sale('robot-jp', 'ILIFE V3s Pro ロボット掃除機'), sale('item-jp', 'V3s Pro 掃除機用 交換用フィルター'),
    sale('robot-mx', 'ILIFE A30 Pro Robot Aspirador con accesorios'), sale('item-mx', 'Accesorios de repuesto para robot aspirador'),
    sale('cloth-mx', 'ILIFE T20S Pan\u0303o de fregado 5pcs'),
  ]);
  assert.deepEqual(models.filter(model => model.active).map(model => model.name), ['V5s', 'D90', 'V3s Pro', 'A30 Pro']);
  assert.deepEqual(models.filter(model => model.kind === 'accessory').map(model => model.name), ['item-de', 'replacement-de', 'item-jp', 'item-mx', 'cloth-mx']);
});
