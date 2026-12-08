import type { DatabaseSync } from 'node:sqlite';
import type { Market } from '../shared/types.ts';
import { marketConfig } from '../shared/markets.ts';
import { channelConfig, isStoreChannel, normalizeSalesRules, salesPlatforms, shiftDay, storeChannelConfig, type ChannelConfig, type SalesChannel, type SalesMetrics, type SalesRules, type SalesStoreInfo, type StoreChannel } from '../shared/sales.ts';
export type { SalesMetrics } from '../shared/sales.ts';

// Progress of the scheduled LingXing refresh (meta key sales-sync).
export interface SalesSyncState { markets: Partial<Record<SalesChannel, { lastSuccess?: string; lastAttempt?: string; lastError?: string | null }>>; notified: Partial<Record<SalesChannel, string>>; reported?: Partial<Record<SalesChannel, string[]>>; storesAt?: string }
export interface SalesDay { market: SalesChannel; asin: string; day: string; metrics: SalesMetrics; fetchedAt: string }
export interface SalesClient { call(toolId: string, params: Record<string, unknown>): Promise<any> }
// A product of a channel that is not on the price watch list (a Walmart listing): its name, picture and page.
export interface SalesItem { key: string; label: string; image: string | null; url: string | null; note: string | null }

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
};
export function salesMetrics(row: Record<string, unknown>): SalesMetrics {
  return {
    units: num(row.volume), orders: num(row.order_items), sales: num(row.amount), currency: String(row.currency_code || ''),
    sessions: num(row.sessions), cvr: num(row.cvr),
    adSpend: num(row.spend), adOrders: num(row.ad_order_quantity), acos: num(row.acos), acoas: num(row.acoas), tacos: num(row.tacos), roas: num(row.roas),
    clicks: num(row.clicks), impressions: num(row.impressions), ctr: num(row.ctr), cpc: num(row.cpc), adCvr: num(row.ad_cvr),
    stockDays: num(row.available_days), fbaStock: num(row.afn_fulfillable_quantity), rating: num(row.avg_star), reviews: num(row.reviews_count),
    returnRate: num(row.return_goods_rate), grossProfit: num(row.gross_profit),
  };
}
// One day of one Walmart SKU from LingXing's "Walmart 产品表现". Stock is today's snapshot; days of stock
// follow the 30-day average. LingXing has no traffic figures for Walmart.
export function walmartMetrics(row: Record<string, unknown>): SalesMetrics {
  const stock = (num(row.non_wfs_available) ?? 0) + (num(row.wfs_available) ?? 0); const average = num(row.avg_sales30d);
  return {
    units: num(row.sales_qty), orders: num(row.order_qty), sales: num(row.sales_amount), currency: String(row.currency_code || ''),
    sessions: null, cvr: null,
    adSpend: num(row.ad_spend), adOrders: num(row.ad_orders), acos: num(row.acos), acoas: null, tacos: null, roas: num(row.roas),
    clicks: num(row.ad_clicks), impressions: num(row.ad_impressions), ctr: num(row.ctr), cpc: num(row.cpc), adCvr: num(row.ad_cvr),
    stockDays: average ? Math.round(stock / average) : null, fbaStock: stock, rating: null, reviews: null,
    returnRate: num(row.refund_rate), grossProfit: num(row.gross_profit),
  };
}

const salesRevisions = new WeakMap<DatabaseSync, number>();

export class SalesStore {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec('CREATE TABLE IF NOT EXISTS sales_days (market TEXT NOT NULL, asin TEXT NOT NULL, day TEXT NOT NULL, fetchedAt TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(market,asin,day))');
    db.exec('CREATE INDEX IF NOT EXISTS sales_days_market_day ON sales_days(market, day, asin)');
    db.exec('CREATE TABLE IF NOT EXISTS sales_items (channel TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, image TEXT, url TEXT, PRIMARY KEY(channel,key))');
    if (!db.prepare('PRAGMA table_info(sales_items)').all().some(c => c.name === 'note')) db.exec('ALTER TABLE sales_items ADD COLUMN note TEXT');
    db.exec('CREATE TABLE IF NOT EXISTS sales_stores (channel TEXT PRIMARY KEY, storeId TEXT NOT NULL, platform TEXT NOT NULL, siteLabel TEXT NOT NULL, currency TEXT NOT NULL, volume INTEGER NOT NULL DEFAULT 0)');
  }
  private markChanged() { salesRevisions.set(this.db, (salesRevisions.get(this.db) ?? 0) + 1); }
  // data_version also detects imports committed by another SQLite connection.
  dataRevision() { return `${salesRevisions.get(this.db) ?? 0}:${this.db.prepare('PRAGMA data_version').get()?.data_version}`; }
  save(market: SalesChannel, asin: string, day: string, metrics: SalesMetrics, fetchedAt = new Date().toISOString()) {
    this.db.prepare('INSERT INTO sales_days(market,asin,day,fetchedAt,payload) VALUES(?,?,?,?,?) ON CONFLICT(market,asin,day) DO UPDATE SET fetchedAt=excluded.fetchedAt,payload=excluded.payload')
      .run(market, asin, day, fetchedAt, JSON.stringify(metrics));
    this.markChanged();
  }
  hasRows(market: SalesChannel, asin: string, from: string) { return Boolean(this.db.prepare('SELECT 1 FROM sales_days WHERE market=? AND asin=? AND day>=? LIMIT 1').get(market, asin, from)); }
  hasAnyRows(market: SalesChannel, from: string) { return Boolean(this.db.prepare('SELECT 1 FROM sales_days WHERE market=? AND day>=? LIMIT 1').get(market, from)); }
  saveItem(channel: SalesChannel, key: string, item: Omit<SalesItem, 'key' | 'note'> & { note?: string | null }) {
    this.db.prepare('INSERT INTO sales_items(channel,key,label,image,url,note) VALUES(?,?,?,?,?,?) ON CONFLICT(channel,key) DO UPDATE SET label=excluded.label,image=excluded.image,url=excluded.url,note=excluded.note')
      .run(channel, key, item.label, item.image, item.url, item.note ?? null);
    this.markChanged();
  }
  items(channel: SalesChannel): SalesItem[] {
    const text = (v: unknown) => v == null ? null : String(v);
    return this.db.prepare('SELECT key,label,image,url,note FROM sales_items WHERE channel=? ORDER BY key').all(channel)
      .map(r => ({ key: String(r.key), label: String(r.label), image: text(r.image), url: text(r.url), note: text(r.note) }));
  }
  // Stores of other platforms found in LingXing, busiest first (by the units of the discovery that last saw them sell).
  saveStore(store: SalesStoreInfo, volume = 0) {
    this.db.prepare('INSERT INTO sales_stores(channel,storeId,platform,siteLabel,currency,volume) VALUES(?,?,?,?,?,?) ON CONFLICT(channel) DO UPDATE SET platform=excluded.platform,siteLabel=excluded.siteLabel,currency=excluded.currency,volume=excluded.volume')
      .run(store.channel, store.storeId, store.platform, store.siteLabel, store.currency, volume);
    this.markChanged();
  }
  stores(): SalesStoreInfo[] {
    return this.db.prepare('SELECT * FROM sales_stores ORDER BY volume DESC, channel').all()
      .map(r => ({ channel: String(r.channel) as StoreChannel, storeId: String(r.storeId), platform: String(r.platform) as SalesStoreInfo['platform'], siteLabel: String(r.siteLabel), currency: String(r.currency) }));
  }
  // What a channel is: an Amazon site or Walmart US, or a stored store; null for an unknown store.
  channel(channel: SalesChannel): ChannelConfig | null {
    if (!isStoreChannel(channel)) return channelConfig[channel] ?? null;
    const store = this.stores().find(s => s.channel === channel);
    return store ? storeChannelConfig(store) : null;
  }
  state(): SalesSyncState {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='sales-sync'").get();
    return row ? JSON.parse(String(row.value)) : { markets: {}, notified: {} };
  }
  setState(state: SalesSyncState) { this.db.prepare("INSERT INTO meta(key,value) VALUES('sales-sync',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(state)); this.markChanged(); }
  rules(): SalesRules {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='sales-rules'").get();
    return normalizeSalesRules(row ? JSON.parse(String(row.value)) : {});
  }
  setRules(value: unknown): SalesRules {
    const rules = normalizeSalesRules(value);
    this.db.prepare("INSERT INTO meta(key,value) VALUES('sales-rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));
    this.markChanged();
    return rules;
  }
  days(market: SalesChannel, from: string, to: string): SalesDay[] {
    return this.db.prepare('SELECT * FROM sales_days WHERE market=? AND day BETWEEN ? AND ? ORDER BY asin,day').all(market, from, to)
      .map(r => ({ market: r.market as SalesChannel, asin: String(r.asin), day: String(r.day), fetchedAt: String(r.fetchedAt), metrics: JSON.parse(String(r.payload)) as SalesMetrics }));
  }
}

const dayMs = 86400000;
// Fetches the daily rows of the given ASINs, each marketplace from all of the account's stores in that
// country, and stores them. LingXing allows at most 90 days per query.
export async function importSales(client: SalesClient, sales: SalesStore, products: { asin: string; market: Market }[], from: string, to: string, pageSize = 100) {
  if ((Date.parse(to) - Date.parse(from)) / dayMs + 1 > 90 || to < from) throw new Error('领星每次最多查询 90 天，请缩小日期范围');
  const stores = (await client.call('get_my_sids', {}))?.list as { id: number | string; country_code: string }[] || [];
  const result = { days: 0, markets: {} as Partial<Record<Market, number>>, missing: [] as string[] };
  const byMarket = new Map<Market, string[]>();
  for (const p of products) byMarket.set(p.market, [...(byMarket.get(p.market) || []), p.asin]);
  for (const [market, asins] of byMarket) {
    const sids = stores.filter(s => s.country_code === market).map(s => String(s.id));
    result.markets[market] = 0;
    if (!sids.length) { result.missing.push(...asins.map(a => `${market} ${a}`)); continue; }
    const seen = new Set<string>(); const fetchedAt = new Date().toISOString();
    for (let offset = 0; ; offset += pageSize) {
      const page = await client.call('query_product_performance_asin_lists', {
        offset, length: pageSize, sids: sids.join(','), start_date: from, end_date: to, date_type: 'purchase', date_view_type: 'day', date_view_order_type: 2,
        summary_field: 'asin', search_field: 'asin', search_value: asins, currency_code: marketConfig[market].currency,
      });
      const list = (page?.list || []) as Record<string, unknown>[];
      for (const row of list) {
        const asin = String(row.asin || ''); const day = String(row.rdate || '');
        if (!asins.includes(asin) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        sales.save(market, asin, day, salesMetrics(row), fetchedAt); seen.add(asin);
        result.days++; result.markets[market]!++;
      }
      if (list.length < pageSize || offset + pageSize >= Number(page?.total ?? 0)) break;
    }
    result.missing.push(...asins.filter(a => !seen.has(a)).map(a => `${market} ${a}`));
  }
  return result;
}

const walmart = 'WM-US' as const;
// Walmart US: each day asked for on its own (the report sums its date range), published listings only,
// from the account's Walmart stores. Listing names and pictures are kept for the sales page.
export async function importWalmartSales(client: SalesClient, sales: SalesStore, from: string, to: string, pageSize = 100) {
  if ((Date.parse(to) - Date.parse(from)) / dayMs + 1 > 90 || to < from) throw new Error('领星每次最多查询 90 天，请缩小日期范围');
  const shops = (await client.call('get_multi_platform_shop_list', { platform_code: ['10008'] })) as { store_id: string | number; platform_code: string }[] || [];
  const sids = (Array.isArray(shops) ? shops : []).filter(s => String(s.platform_code) === '10008').map(s => String(s.store_id));
  const result = { days: 0 };
  if (!sids.length) return result;
  const fetchedAt = new Date().toISOString();
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    for (let page = 1, got = 0; ; page++) {
      const answer = await client.call('platform_walmart_product_analysis_list', {
        dimension_type: 1, start_date: day, end_date: day, sids, product_status: ['0'], currency_code: '', page_size: pageSize, page_num: page,
      });
      const list = (answer?.data || []) as Record<string, unknown>[];
      for (const row of list) {
        const sku = String(row.seller_sku || ''); if (!sku) continue;
        sales.save(walmart, sku, day, walmartMetrics(row), fetchedAt); result.days++;
        sales.saveItem(walmart, sku, { label: sku.replace(/-US$/i, ''), image: row.image_url ? String(row.image_url) : null, url: row.item_url ? String(row.item_url) : null });
      }
      got += list.length;
      if (!list.length || got >= Number(answer?.count ?? 0)) break;
    }
  }
  return result;
}

// Stores of the platforms other than Amazon and Walmart that sold in the 30 days to `today` (LingXing's
// "销量统计" by store). Each becomes a channel named by its site (Shopee, Lazada) or by store and fulfilment
// (AliExpress), and stays once found.
const fulfilment: Record<string, string> = { '10029': '半托管', '10030': '全托管', '10031': '海外托管' };
export async function discoverStores(client: SalesClient, sales: SalesStore, today: string) {
  const codes = salesPlatforms.filter(p => p.id !== 'amazon' && p.id !== 'walmart').flatMap(p => p.codes);
  const shops = (await client.call('get_multi_platform_shop_list', { platform_code: codes })) as { store_id: string | number; platform_code: string; name?: string; site_name_cn?: string; currency?: string; status?: number }[];
  const byId = new Map((Array.isArray(shops) ? shops : []).filter(s => codes.includes(String(s.platform_code))).map(s => [String(s.store_id), s]));
  const answer = await client.call('platform_v2_page_list', {
    platformCodes: codes, searchType: 3, dataType: '6', dateUnit: 2, start: shiftDay(today, -29), end: today, resultType: '1', currencyCode: '', pageSize: 200, pageNum: 1,
  });
  const found: SalesStoreInfo[] = [];
  const keep = (shop: NonNullable<ReturnType<typeof byId.get>>, currency: string, volume: number) => {
    const id = String(shop.store_id); const code = String(shop.platform_code); const platform = salesPlatforms.find(p => p.codes.includes(code))!.id;
    const name = String(shop.name || '').replace(/^\s*速卖通/, '').trim();
    const siteLabel = platform === 'shopee' || platform === 'lazada' || platform === 'mercadolibre' ? shop.site_name_cn || name : platform === 'aliexpress' && fulfilment[code] ? `${name}（${fulfilment[code]}）` : name;
    const store: SalesStoreInfo = { channel: `S-${id}`, storeId: id, platform, siteLabel, currency };
    sales.saveStore(store, volume); found.push(store);
  };
  for (const row of (answer?.statisticsList || []) as Record<string, any>[]) {
    const shop = byId.get(String(row.storeId?.[0] ?? '')); const volume = Number(row.volumeTotal) || 0;
    if (shop && volume > 0) keep(shop, String(row.currencyCode || shop.currency || ''), volume);
  }
  // A platform with no store on the page yet shows its active stores before they sell: LingXing may still
  // be syncing a newly added store. Platforms that already have stores only gain ones that sell.
  const shown = new Set([...sales.stores(), ...found].map(s => s.platform));
  for (const shop of byId.values()) {
    const platform = salesPlatforms.find(p => p.codes.includes(String(shop.platform_code)))!.id;
    if (!shown.has(platform) && shop.status !== 2) keep(shop, String(shop.currency || ''), 0);
  }
  return found;
}

// One store's daily units and sales per MSKU (two "销量统计" queries over the whole range, page by page).
// Every product the store has sold gets a row for each day, zero when it did not sell that day.
export async function importStoreSales(client: SalesClient, sales: SalesStore, channel: StoreChannel, storeId: string, from: string, to: string, pageSize = 100) {
  if ((Date.parse(to) - Date.parse(from)) / dayMs + 1 > 90 || to < from) throw new Error('领星每次最多查询 90 天，请缩小日期范围');
  const days: string[] = []; for (let d = from; d <= to; d = shiftDay(d, 1)) days.push(d);
  const figures = new Map<string, { units: Record<string, number>; sales: Record<string, number>; currency: string }>();
  for (const [resultType, field] of [['1', 'units'], ['3', 'sales']] as const) {
    for (let page = 1, got = 0; ; page++) {
      const answer = await client.call('platform_v2_page_list', { sids: [storeId], searchType: 3, dataType: '3', dateUnit: 4, start: from, end: to, resultType, currencyCode: '', pageSize, pageNum: page });
      const list = (answer?.statisticsList || []) as Record<string, any>[];
      for (const row of list) {
        const key = String(row.mskuAndMskuId?.[0] || row.msku?.[0] || ''); if (!key) continue;
        const entry = figures.get(key) ?? { units: {}, sales: {}, currency: String(row.currencyCode || '') };
        for (const [day, value] of Object.entries((row.dateCollect || {}) as Record<string, string>)) entry[field][day] = Number(value) || 0;
        figures.set(key, entry);
        if (field === 'units') sales.saveItem(channel, key, { label: String(row.msku?.[0] || key), image: row.picUrl ? String(row.picUrl) : null, url: null, note: row.attribute?.length ? row.attribute.join(' · ') : null });
      }
      got += list.length;
      if (!list.length || got >= Number(answer?.count ?? 0)) break;
    }
  }
  const fetchedAt = new Date().toISOString(); const result = { days: 0 };
  const keys = new Set([...sales.items(channel).map(i => i.key), ...figures.keys()]);
  const blank: SalesMetrics = { units: 0, orders: null, sales: 0, currency: '', sessions: null, cvr: null, adSpend: null, adOrders: null, acos: null, acoas: null, tacos: null, roas: null,
    clicks: null, impressions: null, ctr: null, cpc: null, adCvr: null, stockDays: null, fbaStock: null, rating: null, reviews: null, returnRate: null, grossProfit: null };
  for (const key of keys) {
    const entry = figures.get(key);
    for (const day of days) {
      sales.save(channel, key, day, { ...blank, units: entry?.units[day] ?? 0, sales: entry?.sales[day] ?? 0, currency: entry?.currency || '' }, fetchedAt); result.days++;
    }
  }
  return result;
}
