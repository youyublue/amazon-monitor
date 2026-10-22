import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collector, amazonSignInCookie } from '../server/collector.ts';
import { ReviewCollector } from '../server/review-collector.ts';
import type { Settings } from '../shared/types.ts';

const settings: Settings = { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2,
  enabled: true, silent: true, timezone: 'Asia/Shanghai' };

test('the sign-in cookies of every Amazon site are recognised, and nothing else', () => {
  for (const name of ['at-acbde', 'sess-at-acbmx', 'x-acbjp', 'sst-acbde', 'at-main', 'sess-at-main', 'x-main']) assert.match(name, amazonSignInCookie, name);
  for (const name of ['session-id', 'ubid-acbde', 'i18n-prefs', 'lc-acbde', 'csm-hit', 'session-token']) assert.doesNotMatch(name, amazonSignInCookie, name);
});

test('the price browser is signed out of Amazon before each product it collects', async () => {
  const collector = new Collector('/tmp/collector-signin-test'); const cleared: unknown[] = [];
  collector.open = async (market, visible, background = false) => {
    collector.context = { clearCookies: async (filter: unknown) => { cleared.push(filter); } } as unknown as Collector['context'];
    collector.page = { isClosed: () => false } as NonNullable<Collector['page']>;
    collector.market = market ?? null; collector.visible = visible ?? null; collector.background = background;
  };
  collector.navigate = async () => { throw new Error('stop before network'); };
  await assert.rejects(() => collector.capture('B0F2TF7RJP', settings, 'DE'), /stop before network/);
  await assert.rejects(() => collector.capture('B0H4PYWXWZ', settings, 'DE'), /stop before network/);
  assert.deepEqual(cleared, [{ name: amazonSignInCookie }, { name: amazonSignInCookie }]);
});

test('the verification window is signed out and says it is the price window, not for signing in', async () => {
  const collector = new Collector('/tmp/collector-signin-test'); const cleared: unknown[] = []; const banners: string[] = [];
  let url = 'about:blank';
  collector.visible = true; collector.market = 'DE';
  collector.context = { clearCookies: async (filter: unknown) => { cleared.push(filter); } } as unknown as Collector['context'];
  collector.page = {
    url: () => url, isClosed: () => false, locator: () => ({ innerText: async () => 'Weiter shoppen' }),
    goto: async (target: string) => { url = target; }, bringToFront: async () => {},
    evaluate: async (_fn: unknown, text: string) => { banners.push(text); },
  } as unknown as Collector['page'];
  collector.open = async () => {};
  await collector.openForVerification('B0F2TF7RJP', 'DE');
  assert.deepEqual(cleared, [{ name: amazonSignInCookie }]);
  assert.equal(banners.length, 1); assert.match(banners[0], /价格采集窗口.*不要登录/);
});

test('the review browser says it is the one to sign in to', async () => {
  const collector = new ReviewCollector('/tmp/collector-signin-test'); const banners: string[] = [];
  collector.open = async () => {
    collector.page = { goto: async () => {}, evaluate: async (_fn: unknown, text: string) => { banners.push(text); } } as unknown as ReviewCollector['page'];
  };
  await collector.openForLogin('B0HB8ZSCD2', 1, 'DE');
  assert.equal(banners.length, 1); assert.match(banners[0], /评论浏览器.*登录/);
});
