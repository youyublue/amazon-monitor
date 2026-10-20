import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid, shiftMonth } from '../shared/calendar.ts';

test('a month grid starts on Monday and pads with empty cells to full weeks', () => {
  const grid = monthGrid('2026-10');
  // 1 October 2026 is a Thursday: three empty cells before it
  assert.deepEqual(grid.slice(0, 4), [null, null, null, '2026-10-01']);
  assert.equal(grid.length % 7, 0);
  assert.equal(grid.filter(Boolean).length, 31);
  assert.equal(grid.at(-1) === null || grid.at(-1) === '2026-10-31', true);
  assert.deepEqual(monthGrid('2026-02').filter(Boolean).length, 28);
  assert.equal(monthGrid('2026-06')[0], '2026-06-01'); // 1 June 2026 is a Monday
});

test('months move forward and back across years', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-10', 0), '2026-10');
});
