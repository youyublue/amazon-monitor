import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReviewCollector } from '../server/review-collector.ts';
import type { ReviewPage } from '../shared/reviews.ts';

const page = (status: ReviewPage['status']): ReviewPage => ({ status, title: '', summary: null, entries: [], hasNext: false, listLoaded: status === 'ready' });

test('a silent run that lands on the sign-in page refreshes the session in a hidden real browser and tries again', async () => {
  const collector = new ReviewCollector('/tmp/review-session-test'); const calls: string[] = [];
  const results: ReviewPage['status'][] = ['login', 'ready'];
  collector.captureOnce = async () => { const status = results.shift()!; calls.push(`capture:${status}`); return page(status); };
  collector.refreshSession = async () => { calls.push('refresh'); return 'ready'; };
  assert.equal((await collector.capture('B0HB8ZSCD2', 1, true, 'US')).status, 'ready');
  assert.deepEqual(calls, ['capture:login', 'refresh', 'capture:ready']);
});

test('when the hidden real browser is also signed out, the run reports the login prompt without retrying', async () => {
  const collector = new ReviewCollector('/tmp/review-session-test'); const calls: string[] = [];
  collector.captureOnce = async () => { calls.push('capture'); return page('login'); };
  collector.refreshSession = async () => { calls.push('refresh'); return 'login'; };
  assert.equal((await collector.capture('B0HB8ZSCD2', 1, true, 'US')).status, 'login');
  assert.deepEqual(calls, ['capture', 'refresh']);
});

test('visible runs and CAPTCHA pages are not retried', async () => {
  const collector = new ReviewCollector('/tmp/review-session-test'); let refreshed = 0;
  collector.refreshSession = async () => { refreshed++; return 'ready'; };
  collector.captureOnce = async () => page('login');
  assert.equal((await collector.capture('B0HB8ZSCD2', 1, false, 'US')).status, 'login');
  collector.captureOnce = async () => page('captcha');
  assert.equal((await collector.capture('B0HB8ZSCD2', 1, true, 'US')).status, 'captcha');
  assert.equal(refreshed, 0);
});
