import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LogisticsStore } from '../server/logistics.ts';
import { permissionFor } from '../server/auth.ts';
import { today } from '../shared/logistics/ledger.js';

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
