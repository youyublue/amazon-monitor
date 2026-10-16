import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, validateSettings, zipFor } from '../server/settings.ts';

const base = { time: '07:00', priceIntervalHours: 2 as const, enabled: true, silent: true, timezone: 'Asia/Shanghai' as const };

test('old settings with only zip and deZip gain JP and MX defaults', () => {
  const s = normalizeSettings({ ...base, zip: '90003', deZip: '10115' });
  assert.deepEqual(s.zips, { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' });
  assert.equal(s.zip, '90003'); assert.equal(s.deZip, '10115');
});
test('old run snapshots without zips still resolve every marketplace', () => {
  const snapshot = { ...base, zip: '90003', deZip: '10117' };
  assert.equal(zipFor(snapshot, 'US'), '90003');
  assert.equal(zipFor(snapshot, 'DE'), '10117');
  assert.equal(zipFor(snapshot, 'JP'), '100-0001');
  assert.equal(zipFor({ ...snapshot, zips: { US: '90003', DE: '10117', JP: '150-0001', MX: '01000' } }, 'MX'), '01000');
});
test('validation checks each marketplace format and keeps legacy fields in sync', () => {
  const ok = validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' } });
  assert.equal(ok.zip, '90003'); assert.equal(ok.deZip, '10115');
  assert.throws(() => validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '1000001', MX: '06600' } }), /日本/);
  assert.throws(() => validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '100-0001' } }), /墨西哥/);
  const legacy = validateSettings({ ...base, zip: '90003', deZip: '10115' });
  assert.equal(legacy.zips.JP, '100-0001');
});
test('review times are validated and default to 08:00 and 20:00', () => {
  assert.deepEqual(normalizeSettings({ ...base, zip: '90003', deZip: '10115' }).reviewTimes, ['08:00', '20:00']);
  const ok = validateSettings({ ...base, zip: '90003', deZip: '10115', reviewTimes: ['20:00', '08:00', '08:00'] });
  assert.deepEqual(ok.reviewTimes, ['08:00', '20:00']);
  assert.throws(() => validateSettings({ ...base, zip: '90003', deZip: '10115', reviewTimes: ['25:00'] }), /评论采集时间/);
  assert.throws(() => validateSettings({ ...base, zip: '90003', deZip: '10115', reviewTimes: [] }), /评论采集时间/);
});
