import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collector } from '../server/collector.ts';
import type { Settings } from '../shared/types.ts';

test('silent US and German price visits use one real browser kept hidden; Japan stays headless', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const openings: Array<{ market: string; visible: boolean; background: boolean }> = [];
  collector.open = async (market, visible, background = false) => {
    if (!market || visible === undefined) throw new Error('browser mode missing');
    openings.push({ market, visible, background });
    collector.context = {} as Collector['context'];
    collector.page = { isClosed: () => false } as NonNullable<Collector['page']>;
    collector.market = market;
    collector.visible = visible; collector.background = background;
  };
  collector.navigate = async () => { throw new Error('stop before network'); };
  const settings: Settings = { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2,
    enabled: true, silent: true, timezone: 'Asia/Shanghai' };

  await assert.rejects(() => collector.capture('B0HB8ZSCD2', settings, 'US'), /stop before network/);
  await assert.rejects(() => collector.capture('B0F2TF7RJP', settings, 'DE'), /stop before network/);
  await assert.rejects(() => collector.capture('B0H4PYWXWZ', settings, 'DE'), /stop before network/);
  await assert.rejects(() => collector.capture('B06XCPQTBS', settings, 'JP'), /stop before network/);
  assert.deepEqual(openings, [{ market: 'US', visible: true, background: true }, { market: 'DE', visible: true, background: true }, { market: 'JP', visible: false, background: false }]);
  // with silent mode off the German window is shown on screen
  await assert.rejects(() => collector.capture('B0H4PYWXWZ', { ...settings, silent: false }, 'DE'), /stop before network/);
  assert.deepEqual(openings.at(-1), { market: 'DE', visible: true, background: false });
});
test('verification browser navigates a blank visible tab to the paused product', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  let url = 'about:blank'; let body = ''; let opened = 0; let focused = 0; const visits: string[] = [];
  collector.visible = true; collector.market = 'DE';
  collector.page = {
    url: () => url,
    isClosed: () => false,
    locator: () => ({ innerText: async () => body }),
    goto: async (target: string) => { visits.push(target); url = target; body = 'Klicke auf die Schaltfläche unten, um mit dem Einkauf fortzufahren'; },
    bringToFront: async () => { focused++; },
  } as unknown as Collector['page'];
  collector.open = async () => { opened++; };

  const result = await collector.openForVerification(asin, 'DE');
  assert.equal(opened, 1);
  assert.deepEqual(visits, [`https://www.amazon.de/dp/${asin}?language=de_DE`]);
  assert.equal(result.url, visits[0]);
  assert.equal(focused, 1);
});

test('verification browser reports navigation errors instead of claiming a blank tab opened', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  collector.visible = true; collector.market = 'DE';
  collector.page = {
    url: () => 'about:blank',
    isClosed: () => false,
    locator: () => ({ innerText: async () => '' }),
    goto: async () => { throw new Error('ERR_CONNECTION_RESET'); },
    bringToFront: async () => {},
  } as unknown as Collector['page'];
  collector.open = async () => {};

  await assert.rejects(() => collector.openForVerification('B0F2TF7RJP', 'DE'), /ERR_CONNECTION_RESET/);
});

test('resuming after verification keeps the visible browser for the next German product', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  let url = 'about:blank'; let body = '';
  const openings: boolean[] = []; const visits: string[] = [];
  collector.context = {} as Collector['context'];
  collector.visible = true; collector.market = 'DE';
  collector.page = {
    url: () => url,
    isClosed: () => false,
    locator: () => ({ innerText: async () => body }),
    goto: async (target: string) => { visits.push(target); url = target; body = 'Weiter shoppen'; },
    bringToFront: async () => {},
  } as unknown as Collector['page'];
  collector.open = async (_market, visible) => { openings.push(Boolean(visible)); collector.visible = Boolean(visible); };
  collector.navigate = async (target) => { visits.push(target); throw new Error('Unexpected navigation'); };
  collector.finish = async observation => observation;
  collector.readPage = async () => ({
    url, selectedAsin: asin, title: 'E3 Saugroboter', image: null,
    locationText: 'Liefern nach 10115 Berlin', priceText: '94,98 €',
    ratingText: '4,2 von 5 Sternen', countText: '(311)',
    couponTexts: [], dealTexts: ['Befristetes Angebot'], availabilityText: 'Auf Lager',
    productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
    strikethroughPresent: true, referencePriceText: '129,00 €', referencePriceLabel: 'UVP',
  });

  await collector.openForVerification(asin, 'DE');
  body = 'E3 Saugroboter ohne Wischfunktion';
  const result = await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'DE');
  assert.equal(result.status, 'complete');
  assert.equal(result.priceCents, 9498);
  assert.deepEqual(openings, [true]);
  assert.deepEqual(visits, [`https://www.amazon.de/dp/${asin}?language=de_DE`]);

  await assert.rejects(() => collector.capture('B0H4PYWXWZ', { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'DE'), /Unexpected navigation/);
  assert.deepEqual(openings, [true]);
  assert.equal(visits.at(-1), 'https://www.amazon.de/dp/B0H4PYWXWZ?language=de_DE');
});

test('verification resume selects the matching product tab instead of an older challenge tab', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  const challenge = {
    url: () => `https://www.amazon.de/dp/${asin}`,
    isClosed: () => false,
    evaluate: async () => ({ url: `https://www.amazon.de/dp/${asin}`, selectedAsin: null, title: '', image: null,
      locationText: '', priceText: '', ratingText: '', countText: '', couponTexts: [], dealTexts: [],
      availabilityText: '', productLoaded: false, promotionRegionLoaded: false, blocked: true, signedIn: false }),
  } as unknown as NonNullable<Collector['page']>;
  const product = {
    url: () => `https://www.amazon.de/dp/${asin}?th=1`,
    isClosed: () => false,
    evaluate: async () => ({ url: `https://www.amazon.de/dp/${asin}?th=1`, selectedAsin: asin,
      title: 'E3 Saugroboter', image: null, locationText: 'Liefern nach 10115 Berlin', priceText: '94,98 €',
      ratingText: '4,2 von 5 Sternen', countText: '(311)', couponTexts: [], dealTexts: ['Befristetes Angebot'],
      availabilityText: 'Auf Lager', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false }),
  } as unknown as NonNullable<Collector['page']>;
  collector.context = { pages: () => [challenge, product] } as unknown as Collector['context'];
  collector.page = challenge; collector.market = 'DE'; collector.visible = true; collector.verificationAsin = asin;
  collector.navigate = async () => { throw new Error('Should not navigate to a challenge again'); };
  collector.finish = async observation => observation;
  const result = await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'DE');
  assert.equal(result.status, 'complete');
  assert.equal(result.priceCents, 9498);
  assert.equal(collector.page, product);
});

test('verification resume waits for a challenge tab to turn into the requested product', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  let reads = 0;
  const page = {
    isClosed: () => false,
    evaluate: async () => {
      reads++;
      return { url: `https://www.amazon.de/dp/${asin}`, selectedAsin: reads > 1 ? asin : null,
        title: reads > 1 ? 'E3 Saugroboter' : '', image: null, locationText: reads > 1 ? 'Liefern nach 10115 Berlin' : '',
        priceText: reads > 1 ? '94,98 €' : '', ratingText: '', countText: '', couponTexts: [], dealTexts: [],
        availabilityText: '', productLoaded: reads > 1, promotionRegionLoaded: reads > 1,
        blocked: reads === 1, signedIn: false };
    },
  } as unknown as NonNullable<Collector['page']>;
  collector.context = { pages: () => [page] } as unknown as Collector['context'];
  collector.page = page;
  const raw = await collector.readVerificationPage(asin, 'DE');
  assert.equal(raw?.productLoaded, true);
  assert.equal(raw?.blocked, false);
  assert.ok(reads > 1);
});

test('verification status identifies what the collector sees in each Amazon tab', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  const challenge = { isClosed: () => false, evaluate: async () => ({ url: `https://www.amazon.de/dp/${asin}`, selectedAsin: null, title: '', locationText: '', priceText: '', productLoaded: false, blocked: true }) } as unknown as NonNullable<Collector['page']>;
  const product = { isClosed: () => false, evaluate: async () => ({ url: `https://www.amazon.de/dp/${asin}?th=1`, selectedAsin: asin, title: 'E3 Saugroboter', locationText: 'Liefern nach 10115 Berlin', priceText: '94,98 €', productLoaded: true, blocked: false }) } as unknown as NonNullable<Collector['page']>;
  collector.context = { pages: () => [challenge, product] } as unknown as Collector['context'];
  collector.page = challenge; collector.visible = true;
  const result = await collector.verificationStatus(asin, 'DE');
  assert.equal(result.open, true);
  assert.equal(result.visible, true);
  assert.deepEqual(result.pages.map(page => page.state), ['verification', 'product']);
  assert.equal(result.pages[0].selected, true);
  assert.equal(result.pages[1].price, '94,98 €');
});

test('verification resume keeps an open product tab when the original challenge tab was closed', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0F2TF7RJP';
  const closedChallenge = { isClosed: () => true } as unknown as NonNullable<Collector['page']>;
  const product = { isClosed: () => false, evaluate: async () => ({
    url: `https://www.amazon.de/dp/${asin}`, selectedAsin: asin, title: 'E3 Saugroboter', image: null,
    locationText: 'Liefern nach 10115 Berlin', priceText: '94,98 €', ratingText: '4,2 von 5 Sternen',
    countText: '(311)', couponTexts: [], dealTexts: [], availabilityText: 'Auf Lager',
    productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
  }) } as unknown as NonNullable<Collector['page']>;
  collector.context = { pages: () => [product] } as unknown as Collector['context'];
  collector.page = closedChallenge; collector.visible = true; collector.market = 'DE'; collector.verificationAsin = asin;
  collector.open = async () => { throw new Error('Visible context must not be relaunched'); };
  collector.finish = async observation => observation;
  const result = await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'DE');
  assert.equal(result.status, 'complete');
  assert.equal(collector.page, product);
});
test('each marketplace opens its own profile, language and visibility', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const openings: Array<{ market: string; visible: boolean }> = []; const visits: string[] = [];
  collector.open = async (market, visible) => {
    openings.push({ market: market!, visible: visible! });
    collector.context = {} as Collector['context'];
    collector.page = { isClosed: () => false } as NonNullable<Collector['page']>;
    collector.market = market!; collector.visible = visible!;
  };
  collector.navigate = async (url: string) => { visits.push(url); throw new Error('stop before network'); };
  const settings = { zip: '90003', deZip: '10115', zips: { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2 as const, enabled: true, silent: true, timezone: 'Asia/Shanghai' as const };
  for (const [asin, market] of [['B0DZ2D6P65', 'JP'], ['B0DHKQXMF9', 'MX'], ['B0F2TF7RJP', 'DE']] as const) {
    await assert.rejects(() => collector.capture(asin, settings, market), /stop before network/);
  }
  assert.deepEqual(openings, [{ market: 'JP', visible: false }, { market: 'MX', visible: true }, { market: 'DE', visible: true }]);
  assert.deepEqual(visits, ['https://www.amazon.co.jp/dp/B0DZ2D6P65?language=ja_JP', 'https://www.amazon.com.mx/dp/B0DHKQXMF9?language=es_MX', 'https://www.amazon.de/dp/B0F2TF7RJP?language=de_DE']);
});
test('a postal-code change that applies late is picked up by reloading instead of failing the product', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0DZ2D6P65'; const locations = ['お届け先: 南品川 140-0001', 'お届け先: 南品川 140-0001', 'お届け先 千代田区千代田 100-0001'];
  let reads = 0; let visits = 0;
  const control = { click: async () => {}, fill: async () => {}, isVisible: async () => true, waitFor: async () => {}, first() { return control; } };
  collector.page = { isClosed: () => false, locator: () => control, getByRole: () => control, waitForLoadState: async () => {}, waitForTimeout: async () => {}, waitForResponse: async () => null } as unknown as NonNullable<Collector['page']>;
  collector.context = {} as Collector['context']; collector.market = 'JP'; collector.visible = false;
  collector.navigate = async () => { visits++; return null; };
  collector.readPage = async () => ({
    url: `https://www.amazon.co.jp/dp/${asin}?language=ja_JP`, selectedAsin: asin, title: 'ILIFE', image: null,
    locationText: locations[Math.min(reads++, locations.length - 1)], priceText: '￥21,831', ratingText: '5つ星のうち4.1',
    countText: '(195)', couponTexts: [], dealTexts: [], availabilityText: '', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
  });
  collector.finish = async observation => observation;
  const result = await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'JP');
  assert.equal(result.status, 'complete');
  assert.equal(visits, 3);
});
test('the Japanese postal code is typed only after the popover inputs appear, and the page reloads after Amazon confirms', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0DZ2D6P65'; const events: string[] = []; let reads = 0; let reply = () => {};
  const control = (selector: string) => {
    const self = { click: async () => { events.push(`click ${selector}`); if (selector === '#GLUXZipUpdate') setTimeout(reply, 0); }, fill: async (value: string) => { events.push(`fill ${selector} ${value}`); },
      isVisible: async () => false, waitFor: async () => { events.push(`wait ${selector}`); }, first: () => self };
    return self;
  };
  collector.page = { isClosed: () => false, locator: control, getByRole: () => control('role'), waitForLoadState: async () => {}, waitForTimeout: async () => {},
    waitForResponse: () => new Promise(resolve => { reply = () => { events.push('address-change'); resolve(null); }; }) } as unknown as NonNullable<Collector['page']>;
  collector.context = {} as Collector['context']; collector.market = 'JP'; collector.visible = false;
  collector.navigate = async () => { events.push('navigate'); return null; };
  collector.readPage = async () => ({
    url: `https://www.amazon.co.jp/dp/${asin}?language=ja_JP`, selectedAsin: asin, title: 'ILIFE', image: null,
    locationText: reads++ === 0 ? 'お届け先: 南品川 140-0001' : 'お届け先 千代田区千代田 100-0001', priceText: '￥21,831', ratingText: '5つ星のうち4.1',
    countText: '(195)', couponTexts: [], dealTexts: [], availabilityText: '', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
  });
  collector.finish = async observation => observation;
  await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'JP');
  const order = (event: string) => events.findIndex(e => e.startsWith(event));
  assert.ok(order('wait #GLUXZipUpdateInput') >= 0 && order('wait #GLUXZipUpdateInput') < order('fill #GLUXZipUpdateInput_0 100'), events.join(' → '));
  assert.ok(order('click #GLUXZipUpdate') < order('address-change'), events.join(' → '));
  assert.ok(order('address-change') < events.lastIndexOf('navigate'), events.join(' → '));
});
test('a Mexican page showing US dollars triggers one switch back to pesos', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const asin = 'B0DHKQXMF9'; let switched: string | null = null;
  collector.page = { isClosed: () => false, waitForLoadState: async () => {}, waitForTimeout: async () => {}, getByRole: () => ({ first: () => ({ click: async () => {} }) }) } as unknown as NonNullable<Collector['page']>;
  collector.context = {} as Collector['context']; collector.market = 'MX'; collector.visible = true;
  collector.navigate = async () => null;
  collector.ensureCurrency = async market => { switched = market; };
  collector.readPage = async () => ({
    url: `https://www.amazon.com.mx/dp/${asin}?language=es_MX`, selectedAsin: asin, title: 'Tapo', image: null,
    locationText: 'Enviar a Ciudad de México 06600', priceText: switched ? '$2,358.40' : 'US$129.99', ratingText: '4.2 de 5 estrellas',
    countText: '(137)', couponTexts: [], dealTexts: [], availabilityText: 'Disponible', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
  });
  collector.finish = async observation => observation;
  const result = await collector.capture(asin, { zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, reviewTimes: ['08:00', '20:00'], time: '09:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' }, 'MX');
  assert.equal(switched, 'MX');
  assert.equal(result.currency, 'MXN');
  assert.equal(result.priceCents, 235840);
});

// A fake persistent context: records close() and window moves made over CDP.
// A fake persistent context with real tabs: records tab creation, per-tab language/timezone, window moves and close().
function fakeContext(log: string[], name: string) {
  let tabs = 0;
  const makePage = () => {
    const tab = `${name}.tab${++tabs}`;
    return { tab, isClosed: () => false, bringToFront: async () => { log.push(`${tab}:front`); }, goto: async (url: string) => { log.push(`${tab}:goto ${url}`); },
      setExtraHTTPHeaders: async (h: Record<string, string>) => { log.push(`${tab}:accept-language ${h['Accept-Language']}`); } };
  };
  const first = makePage();
  return {
    pages: () => [first], newPage: async () => { const p = makePage(); log.push(`${name}:new ${p.tab}`); return p; }, on: () => {},
    close: async () => { log.push(`${name}:close`); },
    newCDPSession: async (page: { tab: string }) => ({ send: async (method: string, params?: { bounds?: { left?: number }; locale?: string; timezoneId?: string }) => {
      if (method === 'Browser.getWindowForTarget') return { windowId: 1 };
      if (params?.bounds?.left != null) log.push(`${name}:${params.bounds.left > 10000 ? 'offscreen' : 'onscreen'}`);
      if (method === 'Emulation.setLocaleOverride') log.push(`${page.tab}:locale ${params?.locale}`);
      if (method === 'Emulation.setTimezoneOverride') log.push(`${page.tab}:timezone ${params?.timezoneId}`);
      return {};
    }, detach: async () => {} }),
  } as unknown as NonNullable<Collector['context']>;
}
const quietFocus = (log: string[]) => ({ frontmost: async () => 4242, activate: async (pid: number) => { log.push(`activate:${pid}`); }, hide: async (pid: number) => { log.push(`hide:${pid}`); }, unhide: async (pid: number) => { log.push(`unhide:${pid}`); }, pidOf: async () => 99 });

test('Germany and Mexico share one hidden real browser: one launch, one tab per marketplace with its own language and timezone', async () => {
  const collector = new Collector('/tmp/collector-browser-test'); const log: string[] = []; let launches = 0;
  collector.launch = async (market, visible) => { launches++; log.push(`launch:${market}:${visible ? 'headed' : 'headless'}`); return fakeContext(log, `B${launches}`); };
  collector.focus = quietFocus(log);
  await collector.open('DE', true, true);
  assert.deepEqual(log, ['launch:DE:headed', 'B1.tab1:accept-language de-DE,de;q=0.9', 'B1.tab1:locale de-DE', 'B1.tab1:timezone Europe/Berlin', 'B1:offscreen', 'hide:99', 'activate:4242']);
  await collector.close();                                   // end of the German visits: tab parked on a blank page
  assert.equal(log.at(-1), 'B1.tab1:goto about:blank');
  await collector.open('MX', true, true);                    // Mexico: same browser, its own tab
  assert.equal(launches, 1);
  // a new tab brings Chrome forward and unhides it: hidden again at once, focus back to the user
  assert.deepEqual(log.slice(-6), ['B1:new B1.tab2', 'hide:99', 'activate:4242', 'B1.tab2:accept-language es-MX,es;q=0.9', 'B1.tab2:locale es-MX', 'B1.tab2:timezone America/Mexico_City']);
  await collector.close();
  await collector.open('US', false);                         // US stays headless in its own browser
  assert.equal(launches, 2); await collector.close();
  const before = log.length;
  await collector.open('DE', true, true);                    // next run: the German tab again, nothing launched, nothing shown
  assert.equal(launches, 2); assert.deepEqual(log.slice(before), []);
  await collector.open('DE', true, false);                   // verification shows the same window
  assert.deepEqual(log.slice(-3), ['unhide:99', 'B1:onscreen', 'B1.tab1:front']);
  await collector.shutdown();
  assert.ok(log.includes('B1:close'));
});

test('a headless visit to Germany uses its own profile and leaves the shared hidden browser alone', async () => {
  const collector = new Collector('/tmp/collector-browser-test'); const log: string[] = []; let launches = 0;
  collector.launch = async (market, visible) => { launches++; log.push(`launch:${market}:${visible ? 'headed' : 'headless'}`); return fakeContext(log, `B${launches}`); };
  collector.focus = quietFocus(log);
  await collector.open('DE', true, true); await collector.close();
  await collector.open('DE', false);
  assert.equal(log.at(-1), 'launch:DE:headless'); assert.ok(!log.includes('B1:close'));
  await collector.shutdown();
  assert.ok(log.includes('B1:close') && log.includes('B2:close'));
});
