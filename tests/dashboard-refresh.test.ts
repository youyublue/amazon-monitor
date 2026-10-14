import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeTodayRefresh } from '../shared/dashboard-refresh.ts';
import type { DailyCell, Dashboard } from '../shared/types.ts';

const cell = (asin: string, day: string, priceCents: number) => ({ asin, day, attempts: 1, selected: null, latest: { priceCents } } as unknown as DailyCell);
const board = (days: string[], cells: DailyCell[], today: string, extra: Partial<Dashboard> = {}) => ({ products: [], days, cells, settings: {}, run: null, lastRun: null, today, ...extra } as unknown as Dashboard);

test("a refresh replaces only today's cells and keeps the loaded history", () => {
  const full = board(['2026-10-12', '2026-10-13'], [cell('A', '2026-10-12', 100), cell('A', '2026-10-13', 200)], '2026-10-13');
  const todayOnly = board(['2026-10-13'], [cell('A', '2026-10-13', 250), cell('B', '2026-10-13', 300)], '2026-10-13', { run: { id: 9 } as Dashboard['run'] });
  const merged = mergeTodayRefresh(full, todayOnly, { from: '2026-10-12', to: '2026-10-13' });
  assert.deepEqual(merged?.days, ['2026-10-12', '2026-10-13']);
  assert.deepEqual(merged?.cells.map(c => [c.asin, c.day, (c.latest as { priceCents: number }).priceCents]), [['A', '2026-10-12', 100], ['A', '2026-10-13', 250], ['B', '2026-10-13', 300]]);
  assert.equal(merged?.run?.id, 9);
});
test('when today is outside the selected range only the status fields update', () => {
  const full = board(['2026-09-01'], [cell('A', '2026-09-01', 100)], '2026-10-13');
  const todayOnly = board(['2026-10-13'], [cell('A', '2026-10-13', 250)], '2026-10-13', { run: { id: 9 } as Dashboard['run'] });
  const merged = mergeTodayRefresh(full, todayOnly, { from: '2026-09-01', to: '2026-09-01' });
  assert.deepEqual(merged?.cells.map(c => c.day), ['2026-09-01']);
  assert.equal(merged?.run?.id, 9);
});
test('a new calendar day asks for a full reload instead of merging', () => {
  const full = board(['2026-10-13'], [cell('A', '2026-10-13', 100)], '2026-10-13');
  const nextDay = board(['2026-10-14'], [cell('A', '2026-10-14', 120)], '2026-10-14');
  assert.equal(mergeTodayRefresh(full, nextDay, { from: '2026-10-13', to: '2026-10-13' }), null);
  assert.equal(mergeTodayRefresh(null, nextDay, { from: '2026-10-13', to: '2026-10-13' }), null);
});
