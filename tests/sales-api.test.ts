import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewEvents } from '../server/review-events.ts';
import { SalesStore, salesMetrics } from '../server/sales.ts';
import { salesApi } from '../server/sales-api.ts';
import { parseLingxingInput } from '../server/lingxing.ts';
import { localDay, shiftDay, type SalesView } from '../shared/sales.ts';

const url = 'https://openmcp.lingxing.com/mcp-servers/lingxing-mcp';
async function setup(verify: (config: { url: string; key: string }) => Promise<void> = async () => {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sales-api-'));
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db); const sales = new SalesStore(store.db); new ReviewEvents(store.db, reviews);
  const now = new Date('2026-10-21T03:00:00Z');
  const app = express(); app.use(express.json());
  salesApi(app, { store, reviews, sales, sync: { busy: false, refresh: async () => {} }, dataDir: dir, now: () => now, verify });
  app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(400).json({ error: error.message }); });
  const server = app.listen(0); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, p: string, body?: unknown) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() as any }; };
  return { dir, store, sales, now, call, close: () => { server.close(); store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('view only lists in-scope products', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN', 'B0GHWNW6D1', 'B0DSJF7ZDJ', 'B0B5STCX1L']);
    t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' }); t.store.updateProduct('B0GHWNW6D1', { brand: 'ILIFE', removed: true });
    t.store.updateProduct('B0DSJF7ZDJ', { brand: 'Lefant' }); t.store.updateProduct('B0B5STCX1L', { brand: 'ILIFE', productGroup: '乐谱灯' });
    const today = localDay('US', t.now);
    for (const asin of ['B0F4DKGRDN', 'B0GHWNW6D1', 'B0DSJF7ZDJ', 'B0B5STCX1L']) t.sales.save('US', asin, today, salesMetrics({ volume: 3 }));
    const { json } = await t.call('GET', '/api/sales?market=US') as { json: SalesView };
    assert.deepEqual(json.rows.map(r => r.asin), ['B0F4DKGRDN']);
    assert.equal(json.rows[0].days[today].units, 3);
  } finally { t.close(); }
});

test('today is marked and excluded from alerts', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN']); t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' });
    const today = localDay('US', t.now);
    for (let i = 1; i < 30; i++) t.sales.save('US', 'B0F4DKGRDN', shiftDay(today, -i), salesMetrics({ volume: 10, amount: '100', spend: '1' }));
    t.sales.save('US', 'B0F4DKGRDN', today, salesMetrics({ volume: 0, spend: '500' }));
    const { json } = await t.call('GET', '/api/sales?market=US') as { json: SalesView };
    assert.equal(json.today, today); assert.equal(json.days.at(-1), today); assert.equal(json.days.length, 30);
    assert.deepEqual(json.alerts, []); assert.deepEqual(json.alertCounts, { US: 0, DE: 0, JP: 0, MX: 0, 'WM-US': 0 });
    assert.equal(json.configured, false);
    assert.equal((await t.call('GET', '/api/sales?market=FR')).status, 400);
  } finally { t.close(); }
});

test('heatmap can request older history without changing the default 30-day view', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN']); t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' });
    const today = localDay('US', t.now), older = shiftDay(today, -350);
    t.sales.save('US', 'B0F4DKGRDN', older, salesMetrics({ volume: 7 }));
    const normal = (await t.call('GET', '/api/sales?market=US')).json as SalesView;
    assert.equal(normal.days.length, 30); assert.equal(normal.rows[0].days[older], undefined);
    const weeks = (await t.call('GET', '/api/sales?market=US&days=91')).json as SalesView;
    assert.equal(weeks.days.length, 91); assert.equal(weeks.rows[0].days[older], undefined);
    const year = (await t.call('GET', '/api/sales?market=US&days=366')).json as SalesView;
    assert.equal(year.days.length, 366); assert.equal(year.rows[0].days[older].units, 7);
    assert.equal((await t.call('GET', '/api/sales?market=US&days=1000')).status, 400);
  } finally { t.close(); }
});

test('alerts carry what else changed in the period', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN']); t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' });
    const yesterday = shiftDay(localDay('US', t.now), -1);
    for (let i = 0; i < 29; i++) { const d = shiftDay(yesterday, -i); t.sales.save('US', 'B0F4DKGRDN', d, salesMetrics({ volume: i < 3 ? 1 : 10 })); }
    t.store.db.prepare("INSERT INTO review_events(asin,reviewId,runId,day,type,severity,createdAt,readAt,payload) VALUES('B0F4DKGRDN','R1',NULL,?,'new_negative','high',?,NULL,'{}')").run(yesterday, new Date().toISOString());
    const { json } = await t.call('GET', '/api/sales?market=US') as { json: SalesView };
    assert.deepEqual(json.alerts.map(a => [a.type, a.context]), [['drop', ['新增差评 1 条']]]);
    assert.equal(json.alertCounts.US, 1);
  } finally { t.close(); }
});

test('price records are read only for the products with an alert', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN', 'B0GHWNW6D1']); t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' }); t.store.updateProduct('B0GHWNW6D1', { brand: 'ILIFE' });
    const reads: (string[] | undefined)[] = []; const daily = t.store.daily.bind(t.store);
    t.store.daily = (from: string, to: string, asins?: string[]) => { reads.push(asins); return daily(from, to, asins); };
    const yesterday = shiftDay(localDay('US', t.now), -1);
    for (let i = 0; i < 29; i++) t.sales.save('US', 'B0GHWNW6D1', shiftDay(yesterday, -i), salesMetrics({ volume: 10 }));
    await t.call('GET', '/api/sales?market=US');
    assert.deepEqual(reads, []);
    for (let i = 0; i < 29; i++) t.sales.save('US', 'B0F4DKGRDN', shiftDay(yesterday, -i), salesMetrics({ volume: i < 3 ? 1 : 10 }));
    await t.call('GET', '/api/sales?market=US');
    assert.deepEqual(reads, [['B0F4DKGRDN']]);
  } finally { t.close(); }
});
test('sales badges reuse other channels across views and refresh after relevant changes', async () => {
  const t = await setup();
  try {
    const asin = 'B0F4DKGRDN';
    t.store.addProducts([asin], { [asin]: 'DE' }, 'ILIFE');
    const yesterday = shiftDay(localDay('DE', t.now), -1);
    const save = (i: number, volume: number) => t.sales.save('DE', asin, shiftDay(yesterday, -i), salesMetrics({ volume }));
    for (let i = 0; i < 29; i++) save(i, i < 3 ? 1 : 10);
    const counts = new Map<string, number>();
    const days = t.sales.days.bind(t.sales);
    t.sales.days = (channel, from, to) => {
      counts.set(channel, (counts.get(channel) ?? 0) + 1);
      return days(channel, from, to);
    };
    const badge = async (market: string) => (await t.call('GET', `/api/sales?market=${market}`)).json.alertCounts.DE;
    assert.equal(await badge('US'), 1);
    assert.equal(await badge('JP'), 1);
    assert.equal(counts.get('DE'), 1);

    const rules = t.sales.rules();
    t.sales.setRules({ ...rules, minBaseline: 100 });
    assert.equal(await badge('US'), 0);
    t.sales.setRules(rules);
    t.store.updateProduct(asin, { productGroup: '配件' });
    assert.equal(await badge('US'), 0);
    t.store.updateProduct(asin, { productGroup: '' });
    assert.equal(await badge('US'), 1);
    for (let i = 0; i < 3; i++) save(i, 10);
    assert.equal(await badge('US'), 0);
  } finally { t.close(); }
});

test('stale data ends the alert window at the last refreshed day', async () => {
  const t = await setup();
  try {
    t.store.addProducts(['B0F4DKGRDN']); t.store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' });
    const today = localDay('US', t.now);
    for (let i = 5; i < 35; i++) t.sales.save('US', 'B0F4DKGRDN', shiftDay(today, -i), salesMetrics({ volume: 10 }));
    t.sales.setState({ markets: { US: { lastSuccess: new Date(t.now.getTime() - 4 * 86400000).toISOString(), lastError: '领星接口错误' } }, notified: {} });
    const { json } = await t.call('GET', '/api/sales?market=US') as { json: SalesView };
    assert.deepEqual(json.alerts, []); assert.equal(json.alertCounts.US, 0);
    assert.equal(json.lastError, '领星接口错误'); assert.ok(json.updatedAt);
  } finally { t.close(); }
});

test('the Walmart view lists its published listings; it has no traffic figures', async () => {
  const t = await setup();
  try {
    const today = localDay('WM-US', t.now);
    t.sales.saveItem('WM-US', 'A30s-US', { label: 'A30s', image: 'https://i5.walmartimages.com/a.jpeg', url: 'http://www.walmart.com/ip/1' });
    t.sales.saveItem('WM-US', 'D90-US', { label: 'D90', image: null, url: null });
    t.sales.saveItem('WM-US', 'A10', { label: 'ILIFE A10', image: null, url: null });
    t.sales.save('WM-US', 'A30s-US', today, salesMetrics({ volume: 2 }));
    t.sales.save('WM-US', 'D90-US', shiftDay(today, -3), { ...salesMetrics({ volume: 0 }), fbaStock: 95 });
    // A listing with no sales and no stock in the 30 days is left out.
    t.sales.save('WM-US', 'A10', shiftDay(today, -3), { ...salesMetrics({ volume: 0 }), fbaStock: 0 });
    const { json } = await t.call('GET', '/api/sales?market=WM-US') as { json: SalesView };
    assert.equal(json.market, 'WM-US'); assert.equal(json.currency, 'USD'); assert.equal(json.traffic, false);
    assert.deepEqual(json.rows.map(r => [r.asin, r.label]).sort(), [['A30s-US', 'A30s'], ['D90-US', 'D90']]);
    assert.equal(json.rows.find(r => r.asin === 'A30s-US')!.days[today].units, 2);
    assert.deepEqual(Object.keys(json.alertCounts), ['US', 'DE', 'JP', 'MX', 'WM-US']);
    assert.equal((await t.call('GET', '/api/sales?market=US')).json.traffic, true);
    assert.equal((await t.call('GET', '/api/sales?market=WM')).status, 400);
    assert.equal((await t.call('POST', '/api/sales/refresh', { market: 'WM' })).status, 400);
  } finally { t.close(); }
});

test('a store channel lists what sold in the last 30 days, sales only; unknown stores are refused', async () => {
  const t = await setup();
  try {
    t.sales.saveStore({ channel: 'S-110711826780840960', storeId: '110711826780840960', platform: 'aliexpress', siteLabel: '波兰店铺2（海外托管）', currency: 'EUR' });
    t.sales.saveStore({ channel: 'S-110708745209099776', storeId: '110708745209099776', platform: 'shopee', siteLabel: '马来西亚', currency: 'MYR' });
    const today = localDay('S-110711826780840960', t.now);
    t.sales.saveItem('S-110711826780840960', 'ILIFE A30PRO/1', { label: 'ILIFE A30PRO', image: null, url: null, note: 'WHITE/EU/Poland' });
    t.sales.saveItem('S-110711826780840960', 'OLD/2', { label: 'OLD', image: null, url: null, note: null });
    t.sales.save('S-110711826780840960', 'ILIFE A30PRO/1', today, { ...salesMetrics({ volume: 3, amount: '899.97' }), currency: 'EUR' });
    t.sales.save('S-110711826780840960', 'OLD/2', shiftDay(today, -40), salesMetrics({ volume: 5 }));
    const { json } = await t.call('GET', '/api/sales?market=S-110711826780840960') as { json: SalesView };
    assert.deepEqual(json.rows.map(r => [r.asin, r.label, r.note]), [['ILIFE A30PRO/1', 'ILIFE A30PRO', 'WHITE/EU/Poland']]);
    assert.equal(json.currency, 'EUR');
    const self = json.channels.find(c => c.id === json.market)!;
    assert.deepEqual([self.platform, self.siteLabel, self.traffic, self.ads, self.stock], ['aliexpress', '波兰店铺2（海外托管）', false, false, false]);
    // Channels come in platform order: Amazon sites, AliExpress, Walmart, Shopee.
    assert.deepEqual(json.channels.map(c => c.id), ['US', 'DE', 'JP', 'MX', 'S-110711826780840960', 'WM-US', 'S-110708745209099776']);
    assert.ok('S-110708745209099776' in json.alertCounts);
    assert.equal((await t.call('GET', '/api/sales?market=S-999')).status, 400);
    assert.equal((await t.call('POST', '/api/sales/refresh', { market: 'S-999' })).status, 400);
  } finally { t.close(); }
});

test('rules can be read on their own', async () => {
  const t = await setup();
  try { assert.equal((await t.call('GET', '/api/sales/rules')).json.stockDays, 20); } finally { t.close(); }
});

test('rules are saved normalized and returned with the view', async () => {
  const t = await setup();
  try {
    assert.equal((await t.call('PUT', '/api/sales/rules', { rules: { stockDays: 30 } })).json.stockDays, 30);
    assert.equal((await t.call('GET', '/api/sales?market=US')).json.rules.stockDays, 30);
    assert.match((await t.call('PUT', '/api/sales/rules', { rules: { dropRatio: 2 } })).json.error, /销量提醒规则/);
  } finally { t.close(); }
});

test('parseLingxingInput accepts the pasted MCP JSON or a bare key', () => {
  const pasted = JSON.stringify({ mcpServers: { 'LingXing-MCP': { type: 'streamableHttp', url, headers: { 'X-Mcp-Key': 'abc123' } } } });
  assert.deepEqual(parseLingxingInput(pasted, null), { url, key: 'abc123' });
  assert.deepEqual(parseLingxingInput('  def456  ', { url, key: 'old' }), { url, key: 'def456' });
  assert.throws(() => parseLingxingInput('def456', null), /领星配置格式不正确/);
  assert.throws(() => parseLingxingInput(JSON.stringify({ mcpServers: { x: { url: 'http://evil.example/mcp', headers: { 'X-Mcp-Key': 'k' } } } }), null), /领星配置格式不正确/);
});

test('the LingXing key is verified before saving and never sent back', async () => {
  let accept = true;
  const t = await setup(async () => { if (!accept) throw new Error('领星密钥无效或已过期'); });
  try {
    const file = path.join(t.dir, 'lingxing.json');
    writeFileSync(file, JSON.stringify({ url, key: 'secret-key-123' }));
    const status = await t.call('GET', '/api/sales/lingxing');
    assert.equal(status.json.configured, true); assert.equal(status.json.host, 'openmcp.lingxing.com');
    assert.ok(!JSON.stringify(status.json).includes('secret-key-123'));
    assert.equal((await t.call('PUT', '/api/sales/lingxing', { text: 'new-key-456' })).status, 200);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).key, 'new-key-456');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    accept = false;
    const refused = await t.call('PUT', '/api/sales/lingxing', { text: 'bad-key' });
    assert.match(refused.json.error, /领星接口验证失败/);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).key, 'new-key-456');
  } finally { t.close(); }
});
