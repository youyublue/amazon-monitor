import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogVersion, dashboardRefresh, mergeTodayRefresh } from '../shared/dashboard-refresh.ts';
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
test('dashboard polls request cells only when the loaded dates change', () => {
  const today = '2026-10-13';
  const range = { from: '2026-10-12', to: today };
  const saved = board([], [], today, { revisions: { generation: 'server-a', catalog: 2, today: 3, history: 5 } });
  const update = (revisions: Partial<NonNullable<Dashboard['revisions']>>) => ({
    ...saved, revisions: { ...saved.revisions!, ...revisions },
  });
  assert.equal(dashboardRefresh(saved, update({}), range), null);
  assert.equal(dashboardRefresh(saved, update({ catalog: 3 }), range), null);
  assert.notEqual(catalogVersion(saved), catalogVersion(update({ catalog: 3 })));
  assert.equal(dashboardRefresh(saved, update({ today: 4 }), range), 'today');
  assert.equal(dashboardRefresh(saved, update({ today: 4 }), { ...range, to: range.from }), null);
  assert.equal(dashboardRefresh(saved, update({ history: 6 }), range), 'full');
  assert.equal(dashboardRefresh(saved, update({ generation: 'server-b' }), range), 'full');
  assert.equal(dashboardRefresh(saved, { ...saved, today: '2026-10-14' }, range), 'full');
  assert.deepEqual(mergeTodayRefresh(saved, update({ catalog: 3, today: 4, history: 0 }), range)?.revisions,
    { generation: 'server-a', catalog: 3, today: 4, history: 5 });
});
