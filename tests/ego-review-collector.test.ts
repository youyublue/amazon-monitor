import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EgoReviewCollector, ReviewRouter, checkScript, loadScript, loginScript, shotScript } from '../server/ego-review-collector.ts';
import { normalizeSettings, validateSettings } from '../server/settings.ts';
import type { RawReviewPage } from '../server/review-collector.ts';

const asin = 'B0HB8ZSCD2';
const card = (reviewId: string, body = 'Works well') => ({ reviewId, author: 'A.L', title: 'Good', body, ratingRaw: '4.0 out of 5 stars', dateRaw: 'Reviewed in the United States on September 21, 2026', variant: '', badges: 'Verified Purchase', hasMedia: false });
const page = (entries = [card('R1AAA'), card('R2BBB')]): RawReviewPage => ({ status: 'ready', title: 'ILIFE V2', productAsin: asin, averageRaw: '4.1 out of 5', ratingsRaw: '136 global ratings', writtenRaw: '2 customer reviews',
  filters: { sort: 'recent', reviewer: 'all_reviews', star: 'all_stars', media: 'all_contents', format: 'current_format' }, histogram: ['5 stars represent 60% of rating'], entries, hasNext: false, listLoaded: true } as RawReviewPage);
const reply = (value: unknown) => `__STARMAP_EGO__${JSON.stringify(value)}`;

test('every generated review script is valid JavaScript for ego', () => {
  for (const source of [loadScript('星图评论', asin, 'US', 1, ['R1AAA']), shotScript('星图评论', { summary: '/tmp/s.png', reviews: [['R1AAA', '/tmp/r.png']] }, true), checkScript('星图评论', 'DE', 'R1AAA', '/tmp/c.png'), loginScript('星图评论', asin, 'MX', 1)])
    assert.doesNotThrow(() => new Function(`return async () => {${source}}`));
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /taskSpace\("星图评论-星图评论"/);
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /fullReviewLimit = 100/);
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /5000 \+ Math\.floor\(Math\.random\(\) \* 4001\)/);
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /select\[name=/);
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /article\.arp-review/);
  assert.match(loadScript('星图评论', asin, 'US', 1, []), /arp-load-more-reviews/);
  assert.match(shotScript('星图评论', { summary: '/tmp/s.png', reviews: [['R1AAA', '/tmp/r.png']] }, true), /ratings-histogram-view/);
  assert.match(shotScript('星图评论', { summary: '/tmp/s.png', reviews: [['R1AAA', '/tmp/r.png']] }, true), /data-review-id/);
  assert.match(checkScript('星图评论', 'JP', 'R1AAA', '/tmp/c.png'), /arp-review-/);
  assert.match(loginScript('星图评论', asin, 'US', 1), /await task\.handOff\(\)/);
  // ego screenshot clips are in page coordinates: element boxes must include the scroll offset.
  assert.match(shotScript('星图评论', { summary: '/tmp/s.png', reviews: [] }, false), /y: r\.y \+ scrollY/);
});

test('reviews stay on Chrome until a marketplace is switched on, and need a profile other than the price profile', () => {
  assert.deepEqual(normalizeSettings({}).egoReviewMarkets, []); assert.equal(normalizeSettings({}).egoReviewProfile, '星图评论');
  assert.throws(() => validateSettings({ ...normalizeSettings({}), egoProfile: '星图采集', egoReviewProfile: '星图采集' }), /不能和价格采集资料相同/);
  const calls: string[] = [];
  const fake = (name: string) => ({ openForLogin: async () => {}, close: async () => {}, capture: async () => { calls.push(name); return { status: 'login' } as never; } });
  const router = new ReviewRouter(fake('chrome'), fake('ego'), market => market !== 'US');
  void router.capture(asin, 1, true, 'US'); void router.capture(asin, 1, true, 'DE');
  assert.deepEqual(calls, ['chrome', 'ego']);
});

test('a review page read in ego keeps every review with its screenshot and the family written count', async () => {
  const ego = new EgoReviewCollector('/tmp/ego-review-test'); const scripts: string[] = [];
  ego.run = async (source: string) => {
    scripts.push(source);
    if (source.includes('expandAllReviews')) return reply({ raw: page(), url: `https://www.amazon.com/product-reviews/${asin}?pageNumber=1`, mode: 'full' });
    return reply({ done: { summary: true, R1AAA: true, R2BBB: false }, familyWrittenRaw: '5 customer reviews' });
  };
  const result = await ego.capture(asin, 1, true, 'US');
  assert.equal(result.status, 'ready'); assert.equal(result.entries.length, 2);
  assert.match(result.entries[0].image || '', /^\d{4}-\d{2}-\d{2}\/B0HB8ZSCD2-/);
  assert.equal(result.entries[1].image, null); assert.match(result.entries[1].warning || '', /截图保存失败/);
  assert.ok(result.summary?.image); assert.equal(result.summary?.familyWrittenTotal, 5);
  assert.match(scripts[1], /all_formats/);
});

test('incremental runs skip screenshots of known unchanged reviews', async () => {
  const ego = new EgoReviewCollector('/tmp/ego-review-test'); let shots = '';
  ego.run = async (source: string) => {
    if (source.includes('expandAllReviews')) return reply({ raw: page(), url: `https://www.amazon.com/product-reviews/${asin}`, mode: 'incremental' });
    shots = source; return reply({ done: { summary: true, R2BBB: true }, familyWrittenRaw: null });
  };
  const result = await ego.capture(asin, 1, true, 'US', { known: new Map([['R1AAA', '4|Good|Works well']]) });
  assert.equal(result.entries[0].image, null); assert.ok(result.entries[1].image);
  assert.doesNotMatch(shots, /R1AAA/); assert.match(shots, /R2BBB/);
});

test('a space waiting for the user, a sign-in page and a wrong product are handled like the review Chrome', async () => {
  const ego = new EgoReviewCollector('/tmp/ego-review-test');
  ego.run = async () => reply({ handedOff: true });
  assert.equal((await ego.capture(asin, 1, true, 'US')).status, 'login');
  ego.run = async () => reply({ raw: { ...page(), status: 'login' }, url: 'https://www.amazon.com/ap/signin' });
  assert.equal((await ego.capture(asin, 1, true, 'US')).status, 'login');
  ego.run = async () => reply({ raw: page(), url: 'https://www.amazon.com/product-reviews/B000000000' });
  await assert.rejects(() => ego.capture(asin, 1, true, 'US'), /站点或 ASIN 不符/);
});

test('a removed review is proven by its own link and keeps the screenshot', async () => {
  const ego = new EgoReviewCollector('/tmp/ego-review-test');
  ego.run = async () => reply({ seen: { httpStatus: 404, hasReview: false, login: false, captcha: false, notFound: true }, shot: true });
  const gone = await ego.checkReview(asin, 'R1AAA', 'US');
  assert.equal(gone.status, 'gone'); assert.ok(gone.image);
  ego.run = async () => reply({ seen: { httpStatus: 200, hasReview: true, login: false, captcha: false, notFound: false }, shot: false });
  assert.deepEqual(await ego.checkReview(asin, 'R1AAA', 'US'), { status: 'live', image: null });
});

test('the review space is finished after each product', async () => {
  const scripts: string[] = []; const ego = new EgoReviewCollector('/tmp', () => '星图评论');
  ego.run = async (script: string) => { scripts.push(script); return '__STARMAP_EGO__{"ok":true}'; };
  await ego.close();
  assert.equal(scripts.length, 1); assert.match(scripts[0], /"星图评论-星图评论"/); assert.match(scripts[0], /finish\(/);
});
