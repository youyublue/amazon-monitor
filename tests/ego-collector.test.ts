import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { EgoCollector, MarketRouter, egoScript, parseEgoOutput } from '../server/ego-collector.ts';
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
  const script = egoScript({ asin: 'B0HB8ZSCD2', market: 'MX', zip: '06600', profile: '采集专用', shot: '/tmp/x.png' });
  assert.match(script, /https:\/\/www\.amazon\.com\.mx\/dp\/B0HB8ZSCD2/);
  assert.match(script, /p\.name === "采集专用"/);
  assert.match(script, /taskSpace\("星图采集-采集专用"/);
  assert.match(script, /space\.profileId !== profile\.id/);
  assert.match(script, /space \? await taskSpace\(space\.id\)/);
  assert.match(script, /!raw\.signedIn && !zipShown\(raw\)/);
  assert.doesNotThrow(() => new Function(`return async () => {${script}}`));
});

test('ego output is read from its marker line; anything else is an error', () => {
  assert.deepEqual(parseEgoOutput('noise\n__STARMAP_EGO__{"error":"x"}\n'), { error: 'x' });
  assert.throws(() => parseEgoOutput('Error: cannot connect'), /ego 浏览器没有返回结果：Error: cannot connect/);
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
