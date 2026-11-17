import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatPeriods, heatValues, heatCompare } from '../shared/sales-heat.ts';
import { salesMetrics } from '../server/sales.ts';

test('90 days are 13 Monday weeks ending with the current week, which is marked in progress', () => {
  const weeks = heatPeriods('2026-11-16', 90, '2025-01-01'); // a Monday
  assert.equal(weeks.length, 13);
  assert.deepEqual(weeks.at(-1), { key: '2026-11-16', label: '11/16', from: '2026-11-16', to: '2026-11-22', partial: true, current: true });
  assert.deepEqual(weeks[0], { key: '2026-08-24', label: '8/24', from: '2026-08-24', to: '2026-08-30', partial: false, current: false });
});

test('a year is 12 calendar months ending with the current one; the month data starts in is partial', () => {
  const months = heatPeriods('2026-11-16', 365, '2026-01-10');
  assert.equal(months.length, 12);
  assert.deepEqual(months.map(m => m.key).slice(0, 3), ['2025-12', '2026-01', '2026-02']);
  assert.equal(months[0].label, '25/12'); assert.equal(months[1].label, '1月');
  assert.deepEqual(months.map(m => m.partial), [true, true, false, false, false, false, false, false, false, false, false, true]);
  assert.equal(months[1].from, '2026-01-01'); assert.equal(months[1].to, '2026-01-31');
});

test('14 and 30 days are single days ending today', () => {
  const days = heatPeriods('2026-11-16', 14, '2026-09-21');
  assert.equal(days.length, 14); assert.equal(days[0].key, '2026-11-03'); assert.equal(days.at(-1)!.current, true);
});

test('values are summed per period for units, sales and ad spend only', () => {
  const periods = heatPeriods('2026-11-16', 90, '2025-01-01');
  const values = heatValues(periods, { '2026-11-10': salesMetrics({ volume: 2, amount: '20', spend: '3' }), '2026-11-15': salesMetrics({ volume: 1, amount: '10' }), '2026-11-16': salesMetrics({ volume: 5 }) });
  assert.deepEqual(values['2026-11-09'], { units: 3, sales: 30, adSpend: 3 });
  assert.deepEqual(values['2026-11-16'], { units: 5, sales: 0, adSpend: 0 });
  assert.equal(values['2026-08-24'], undefined);
});

test('a recorded zero stays distinct from a period with no imported data', () => {
  const periods = heatPeriods('2026-11-16', 14, '2026-11-03');
  const values = heatValues(periods, { '2026-11-03': salesMetrics({ volume: 0 }) });
  assert.deepEqual(values['2026-11-03'], { units: 0, sales: 0, adSpend: 0 });
  assert.equal(values['2026-11-04'], undefined);
});

test('the change compares the last two complete periods, never one in progress', () => {
  const months = heatPeriods('2026-11-16', 365, '2025-01-01');
  assert.deepEqual(heatCompare(months), { now: ['2026-10'], before: ['2026-09'] });
});
