import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { SalesStore, salesMetrics } from '../server/sales.ts';
import { backfillChannel, backfillWindows } from '../server/sales-backfill.ts';

test('windows go back from the day before the earliest stored day, newest first, at most 90 days each', () => {
  assert.deepEqual(backfillWindows('2026-09-21', '2026-03-01'), [['2026-06-23', '2026-09-20'], ['2026-03-25', '2026-06-22'], ['2026-03-01', '2026-03-24']]);
  assert.deepEqual(backfillWindows('2026-03-01', '2026-03-01'), []);
});

test('a channel is filled back window by window and stops at the first failure, ready to resume', async () => {
  const sales = new SalesStore(new Store(':memory:').db);
  sales.save('DE', 'B0F4DKGRDN', '2026-09-21', salesMetrics({ volume: 1 }));
  const asked: string[][] = [];
  let failAt = 2;
  const load = async (from: string, to: string) => {
    asked.push([from, to]);
    if (asked.length === failAt) throw new Error('rate limited');
    sales.save('DE', 'B0F4DKGRDN', from, salesMetrics({ volume: 1 }));
  };
  await assert.rejects(backfillChannel(sales, 'DE', '2026-03-01', load), /rate limited/);
  assert.deepEqual(asked, [['2026-06-23', '2026-09-20'], ['2026-03-25', '2026-06-22']]);
  // Run again: it starts below what is stored now, not from the beginning.
  failAt = 0; asked.length = 0;
  await backfillChannel(sales, 'DE', '2026-03-01', load);
  assert.deepEqual(asked, [['2026-03-25', '2026-06-22'], ['2026-03-01', '2026-03-24']]);
});
