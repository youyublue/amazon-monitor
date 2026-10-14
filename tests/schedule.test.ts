import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countdownText, nextPriceSlot } from '../shared/schedule.ts';

test('the next price slot follows whole hours from the base time in Beijing time', () => {
  // 09:30 Beijing, every 2 hours from 00:00 → 10:00 Beijing
  assert.equal(nextPriceSlot(new Date('2026-10-14T01:30:00Z'), '00:00', 2).toISOString(), '2026-10-14T02:00:00.000Z');
  // exactly 10:00 Beijing → the following slot
  assert.equal(nextPriceSlot(new Date('2026-10-14T02:00:00Z'), '00:00', 2).toISOString(), '2026-10-14T04:00:00.000Z');
  // 23:30 Beijing → 00:00 the next Beijing day
  assert.equal(nextPriceSlot(new Date('2026-10-14T15:30:00Z'), '00:00', 2).toISOString(), '2026-10-14T16:00:00.000Z');
  // a 07:00 base every 2 hours runs on odd hours: 00:30 Beijing → 01:00
  assert.equal(nextPriceSlot(new Date('2026-10-13T16:30:00Z'), '07:00', 2).toISOString(), '2026-10-13T17:00:00.000Z');
  // once a day at 09:00: 10:00 Beijing → 09:00 the next day
  assert.equal(nextPriceSlot(new Date('2026-10-14T02:00:00Z'), '09:00', 24).toISOString(), '2026-10-15T01:00:00.000Z');
  // hourly
  assert.equal(nextPriceSlot(new Date('2026-10-14T01:05:00Z'), '00:00', 1).toISOString(), '2026-10-14T02:00:00.000Z');
});
test('the countdown reads in hours and minutes', () => {
  assert.equal(countdownText(72 * 60000 + 30000), '还有 1 小时 12 分');
  assert.equal(countdownText(2 * 3600000), '还有 2 小时');
  assert.equal(countdownText(5 * 60000 + 1000), '还有 5 分钟');
  assert.equal(countdownText(30000), '即将开始');
  assert.equal(countdownText(-1000), '即将开始');
});
