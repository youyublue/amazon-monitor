import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { EgoCollector, LookupRouter, MarketRouter, captureScript, egoSearchPath, finishScript, lookupScript, parseEgoOutput, statusScript, verifyScript } from '../server/ego-collector.ts';
import { normalizeSettings, validateSettings } from '../server/settings.ts';
import type { Market, Observation, RawPage, Settings } from '../shared/types.ts';

const onePixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const settings = (egoMarkets: Market[] = []): Settings => ({ ...normalizeSettings({}), egoMarkets });
const raw = (patch: Partial<RawPage> = {}): RawPage => ({
  url: 'https://www.amazon.com.mx/dp/B0HB8ZSCD2', selectedAsin: 'B0HB8ZSCD2', title: 'ILIFE V2', image: null, locationText: 'Enviar a Ciudad De... 06600',
  priceText: '$5,004.15', priceBasis: 'display', memberPriceText: '', referencePriceText: '', strikethroughPresent: false, ratingText: '4.3 de 5 estrellas', countText: '(1,234)',
  bylineText: '', bsrText: '', pointsText: '', couponTexts: [], dealTexts: [], codeTexts: [], checkoutTexts: [], availabilityText: 'Disponible.',
  productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false, ...patch,
} as RawPage);

test('ego collection is off until a marketplace is switched on, in the 采集专用 profile by default', () => {
  assert.deepEqual(normalizeSettings({}).egoMarkets, []);
  assert.equal(normalizeSettings({}).egoProfile, '采集专用');
  const saved = validateSettings({ ...normalizeSettings({}), egoMarkets: ['MX'], egoProfile: ' 采集专用 ' });
  assert.deepEqual(saved.egoMarkets, ['MX']); assert.equal(saved.egoProfile, '采集专用');
  assert.throws(() => validateSettings({ ...normalizeSettings({}), egoMarkets: ['BR'] }), /ego 采集站点/);
});

test('only the marketplaces switched to ego go to ego; the rest stay on Chrome', async () => {
  const calls: string[] = [];
  const fake = (name: string) => ({ capture: async (asin: string) => { calls.push(`${name}:${asin}`); return {} as Observation; }, open: async () => {}, close: async () => {} });
  const router = new MarketRouter(fake('chrome'), fake('ego'));
  await router.capture('B0MX', settings(['MX']), 'MX');
  await router.capture('B0US', settings(['MX']), 'US');
  await router.capture('B0MX', settings([]), 'MX');
  assert.deepEqual(calls, ['ego:B0MX', 'chrome:B0US', 'chrome:B0MX']);
});

test('the ego script opens the product in the named profile and never changes the address while signed in', () => {
  const script = captureScript({ asin: 'B0HB8ZSCD2', market: 'MX', zip: '06600', profile: '采集专用', shot: '/tmp/x.png' });
  assert.match(script, /https:\/\/www\.amazon\.com\.mx\/dp\/B0HB8ZSCD2/);
  assert.match(script, /p\.name === "采集专用"/);
  assert.match(script, /taskSpace\("星图采集-采集专用"/);
  assert.match(script, /space\.profileId !== profile\.id/);
  assert.match(script, /space \? await taskSpace\(space\.id\)/);
  // A space the user is operating (after a hand-off) is never taken back by the program.
  assert.match(script, /space\.ownership !== "agent"\) out\(\{ handedOff: true \}\)/);
  assert.match(script, /!raw\.signedIn && !zipShown\(raw\)/);
  assert.match(captureScript({ asin: 'B0H4PYWXWZ', market: 'DE', zip: '10115', profile: '采集专用', shot: '/tmp/x.png' }), /const currency = "EUR"[\s\S]*#switch-currency=/);
  // Every generated script must be valid JavaScript for ego's runtime.
  for (const market of ['US', 'DE', 'JP', 'MX'] as const) assert.doesNotThrow(() => new Function(`return async () => {${captureScript({ asin: 'B0HB8ZSCD2', market, zip: market === 'JP' ? '100-0001' : '10115', profile: '采集专用', shot: '/tmp/x.png' })}}`), market);
  for (const extra of [statusScript('采集专用', 'DE'), verifyScript('采集专用', 'DE', 'B0HB8ZSCD2')]) assert.doesNotThrow(() => new Function(`return async () => {${extra}}`));
});

test('ego output is read from its marker line; anything else is an error', () => {
  assert.deepEqual(parseEgoOutput('noise\n__STARMAP_EGO__{"error":"x"}\n'), { error: 'x' });
  assert.throws(() => parseEgoOutput('Error: cannot connect'), /ego 浏览器没有返回结果：Error: cannot connect/);
});

test('a background process with a minimal PATH can find the installed ego CLI', () => {
  const inherited = ['/usr/bin', '/bin'].join(path.delimiter);
  const userBin = path.join(homedir(), '.local', 'bin');
  const expanded = [inherited, userBin].join(path.delimiter);
  assert.equal(egoSearchPath(inherited), expanded);
  assert.equal(egoSearchPath(expanded), expanded);
  assert.equal(egoSearchPath(''), userBin);
});

test('an ego page becomes an observation with its screenshot; a signed-in profile is rejected', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ego-'));
  try {
    const ego = new EgoCollector(dir); ego.lastVisit = 0;
    ego.recognizeEvidence = async (o: Observation) => o;
    const reply = (page: RawPage) => async (script: string) => { writeFileSync(script.match(/path: "([^"]+\.png)"/)![1], Buffer.from(onePixelPng, 'base64')); return `__STARMAP_EGO__${JSON.stringify({ raw: page, zipError: '' })}`; };
    ego.run = reply(raw());
    const ok = await ego.capture('B0HB8ZSCD2', settings(['MX']), 'MX');
    assert.equal(ok.status, 'complete'); assert.equal(ok.priceCents, 500415); assert.match(ok.evidence!.image, /B0HB8ZSCD2/);
    ego.lastVisit = 0; ego.run = reply(raw({ signedIn: true }));
    assert.equal((await ego.capture('B0HB8ZSCD2', settings(['MX']), 'MX')).status, 'mismatch');
    ego.lastVisit = 0; ego.run = async () => '__STARMAP_EGO__{"error":"ego 浏览器里没有名为「采集专用」的资料"}';
    await assert.rejects(() => ego.capture('B0HB8ZSCD2', settings(['MX']), 'MX'), /没有名为「采集专用」/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('a screenshot timeout preserves the DOM observation and records missing evidence', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ego-shot-timeout-'));
  try {
    const ego = new EgoCollector(dir);
    const screenshotError = 'Page.captureScreenshot timed out but it still answers JavaScript';
    const reply = (page: RawPage) => async () => `__STARMAP_EGO__${JSON.stringify({ raw: page, shot: false, shotError: screenshotError })}`;
    ego.run = reply(raw());
    const captured = await ego.capture('B0HB8ZSCD2', settings(['MX']), 'MX');
    assert.equal(captured.status, 'complete');
    assert.equal(captured.priceCents, 500415);
    assert.deepEqual(captured.raw, raw());
    assert.equal(captured.evidence?.image, '');
    assert.match(captured.evidence?.warning || '', /截图保存失败/);
    assert.match(captured.evidence?.warning || '', /captureScreenshot timed out/);

    ego.lastVisit = 0;
    ego.run = reply(raw({ blocked: true }));
    const blocked = await ego.capture('B0HB8ZSCD2', settings(['MX']), 'MX');
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.priceCents, null);
  } finally { rmSync(dir, { recursive: true }); }
});

test('a collection space the user is still operating is recorded as a verification page, not taken back', async () => {
  const ego = new EgoCollector(mkdtempSync(path.join(tmpdir(), 'ego-'))); ego.lastVisit = 0;
  ego.run = async () => '__STARMAP_EGO__{"handedOff":true}';
  const o = await ego.capture('B0HB8ZSCD2', { ...settings(['JP']), egoProfile: '星图采集' }, 'JP');
  assert.equal(o.status, 'blocked'); assert.match(o.error || '', /星图采集-星图采集.*交还给 Agent/);
  ego.run = async () => '__STARMAP_EGO__{"handedOff":true}';
  assert.equal((await ego.verificationStatus('B0HB8ZSCD2', 'JP')).handedOff, true);
});

test('the verification check reads the collection page without navigating, then hands the space over to open it', async () => {
  const ego = new EgoCollector('/tmp/ego-status-test', () => '星图采集'); const scripts: string[] = [];
  ego.run = async (script: string) => { scripts.push(script); return `__STARMAP_EGO__${JSON.stringify({ raw: raw() })}`; };
  const status = await ego.verificationStatus('B0HB8ZSCD2', 'MX');
  assert.equal(status.pages[0].state, 'product'); assert.doesNotMatch(scripts[0], /await open\(/);
  ego.run = async () => `__STARMAP_EGO__${JSON.stringify({ raw: raw({ blocked: true, productLoaded: false }) })}`;
  assert.equal((await ego.verificationStatus('B0HB8ZSCD2', 'MX')).pages[0].state, 'verification');
  assert.match(statusScript('星图采集', 'MX'), /"星图采集-星图采集"/);
  assert.match(verifyScript('星图采集', 'MX', 'B0HB8ZSCD2'), /await task\.handOff\(\)/);
});

test('the main image is clipped in page coordinates', () => {
  assert.match(lookupScript({ asin: 'B0HB8ZSCD2', market: 'JP', profile: '采集专用', shot: '/tmp/x.png' }), /y: r\.y \+ scrollY/);
});

test('main-image lookups follow the current ego markets', async () => {
  const calls: string[] = []; let egoMarkets: Market[] = ['MX'];
  const fake = (name: string) => ({ lookupImage: async (asin: string) => { calls.push(`${name}:${asin}`); return null; }, close: async () => {} });
  const router = new LookupRouter(fake('chrome'), fake('ego'), () => egoMarkets);
  await router.lookupImage('B0MX', 'MX'); await router.lookupImage('B0US', 'US');
  egoMarkets = ['MX', 'US']; await router.lookupImage('B0US', 'US');
  assert.deepEqual(calls, ['ego:B0MX', 'chrome:B0US', 'ego:B0US']);
});

test('after a run the collection space is finished so no Amazon page keeps running, unless the user holds it', async () => {
  const source = finishScript('星图采集-星图采集');
  assert.doesNotThrow(() => new Function(`return async () => {${source}}`));
  assert.match(source, /ownership === "agent"/); assert.match(source, /finish\(\{ keep: \[\] \}\)/);
  assert.doesNotMatch(source, /taskSpace\("星图采集/);
  const scripts: string[] = []; const ego = new EgoCollector('/tmp', () => '星图采集');
  ego.run = async (script: string) => { scripts.push(script); return '__STARMAP_EGO__{"ok":true}'; };
  await ego.close(); await ego.shutdown();
  assert.equal(scripts.length, 2); assert.match(scripts[0], /"星图采集-星图采集"/);
  ego.run = async () => { throw new Error('ego 未运行'); };
  await ego.close();
});
