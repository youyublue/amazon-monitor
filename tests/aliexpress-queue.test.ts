import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AliStore } from '../server/aliexpress-store.ts';
import { AliQueue, type AliClient } from '../server/aliexpress-queue.ts';
import { VisitGate } from '../server/visit-gate.ts';
import type { AliPage } from '../shared/aliexpress.ts';

const ok = (price: number): AliPage => ({ status: 'ok', title: 'ILIFE W90 Pro', image: 'https://ae01.alicdn.com/kf/a.jpg', currency: 'PLN', price, lowest30: null, coupons: [], coupon: null, finalPrice: price });
const verification: AliPage = { ...ok(0), status: 'verification', title: '', price: null, finalPrice: null };
function fake(pages: AliPage[]) {
  const calls: string[] = [];
  const client: AliClient & { calls: string[] } = {
    calls,
    async visit(site, itemId) { calls.push(`visit ${site}/${itemId}`); return { page: pages.shift()!, shot: null }; },
    async handOff() { calls.push('handOff'); return { handedOff: false }; },
    async close() { calls.push('close'); },
  };
  return client;
}

test('products are added once per site and item, with the model name kept', () => {
  const store = new AliStore(new DatabaseSync(':memory:'));
  assert.equal(store.add([{ site: 'pl', itemId: '1' }, { site: 'pl', itemId: '2' }], 'W90 Pro').length, 2);
  assert.equal(store.add([{ site: 'pl', itemId: '1' }]).length, 0);
  assert.deepEqual(store.products().map(p => [p.itemId, p.model]), [['1', 'W90 Pro'], ['2', 'W90 Pro']]);
});

test('a run visits every active product, saves each price and the product title, then closes the space', async () => {
  const store = new AliStore(new DatabaseSync(':memory:'));
  store.add([{ site: 'pl', itemId: '1' }, { site: 'pl', itemId: '2' }]);
  const client = fake([ok(378.59), ok(234.19)]);
  const queue = new AliQueue(store, client, new VisitGate(), { pauseMs: () => 0 });
  queue.start(); await queue.processing;
  assert.deepEqual(client.calls, ['visit pl/1', 'visit pl/2', 'close']);
  assert.deepEqual(store.latest().map(o => o.finalPrice), [378.59, 234.19]);
  assert.equal(store.products()[0].title, 'ILIFE W90 Pro');
  assert.equal(queue.state.status, 'idle');
});

test('a slider stops the run without saving a price and keeps the space open for the user', async () => {
  const store = new AliStore(new DatabaseSync(':memory:'));
  store.add([{ site: 'pl', itemId: '1' }, { site: 'pl', itemId: '2' }]);
  const client = fake([verification, ok(10)]);
  const queue = new AliQueue(store, client, new VisitGate(), { pauseMs: () => 0 });
  queue.start(); await queue.processing;
  assert.equal(queue.state.status, 'verification');
  assert.deepEqual(client.calls, ['visit pl/1']);
  assert.equal(store.latest().length, 0);
  // After the user passed the slider, the run goes on from the product that was blocked.
  queue.resume(); await queue.processing;
  assert.deepEqual(client.calls.slice(1), ['visit pl/1', 'visit pl/2', 'close']);
});

test('the schedule starts one run per slot, and never while Amazon collection is busy', () => {
  const store = new AliStore(new DatabaseSync(':memory:'));
  store.add([{ site: 'pl', itemId: '1' }]);
  let busy = true;
  const queue = new AliQueue(store, fake([ok(1), ok(1)]), new VisitGate(), { pauseMs: () => 0, otherBusy: () => busy });
  const at = new Date('2026-11-05T02:10:00Z'); // 10:10 Beijing
  assert.equal(queue.tick(at), false);
  busy = false;
  assert.equal(queue.tick(at), true);
  assert.equal(queue.tick(new Date('2026-11-05T03:00:00Z')), false);
});
