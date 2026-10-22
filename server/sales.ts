import type { DatabaseSync } from 'node:sqlite';
import type { Market } from '../shared/types.ts';
import { marketConfig } from '../shared/markets.ts';
import { normalizeSalesRules, shiftDay, type SalesChannel, type SalesMetrics, type SalesRules } from '../shared/sales.ts';
export type { SalesMetrics } from '../shared/sales.ts';

// Progress of the scheduled LingXing refresh (meta key sales-sync).
export interface SalesSyncState { markets: Partial<Record<SalesChannel, { lastSuccess?: string; lastAttempt?: string; lastError?: string | null }>>; notified: Partial<Record<SalesChannel, string>>; reported?: Partial<Record<SalesChannel, string[]>> }
export interface SalesDay { market: SalesChannel; asin: string; day: string; metrics: SalesMetrics; fetchedAt: string }
export interface SalesClient { call(toolId: string, params: Record<string, unknown>): Promise<any> }
// A product of a channel that is not on the price watch list (a Walmart listing): its name, picture and page.
export interface SalesItem { key: string; label: string; image: string | null; url: string | null }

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

export class SalesStore {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec('CREATE TABLE IF NOT EXISTS sales_days (market TEXT NOT NULL, asin TEXT NOT NULL, day TEXT NOT NULL, fetchedAt TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(market,asin,day))');
    db.exec('CREATE TABLE IF NOT EXISTS sales_items (channel TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, image TEXT, url TEXT, PRIMARY KEY(channel,key))');
  }
  save(market: SalesChannel, asin: string, day: string, metrics: SalesMetrics, fetchedAt = new Date().toISOString()) {
    this.db.prepare('INSERT INTO sales_days(market,asin,day,fetchedAt,payload) VALUES(?,?,?,?,?) ON CONFLICT(market,asin,day) DO UPDATE SET fetchedAt=excluded.fetchedAt,payload=excluded.payload')
      .run(market, asin, day, fetchedAt, JSON.stringify(metrics));
  }
  hasRows(market: SalesChannel, asin: string, from: string) { return Boolean(this.db.prepare('SELECT 1 FROM sales_days WHERE market=? AND asin=? AND day>=? LIMIT 1').get(market, asin, from)); }
  hasAnyRows(market: SalesChannel, from: string) { return Boolean(this.db.prepare('SELECT 1 FROM sales_days WHERE market=? AND day>=? LIMIT 1').get(market, from)); }
  saveItem(channel: SalesChannel, key: string, item: Omit<SalesItem, 'key'>) {
    this.db.prepare('INSERT INTO sales_items(channel,key,label,image,url) VALUES(?,?,?,?,?) ON CONFLICT(channel,key) DO UPDATE SET label=excluded.label,image=excluded.image,url=excluded.url')
      .run(channel, key, item.label, item.image, item.url);
  }
  items(channel: SalesChannel): SalesItem[] {
    return this.db.prepare('SELECT key,label,image,url FROM sales_items WHERE channel=? ORDER BY key').all(channel)
      .map(r => ({ key: String(r.key), label: String(r.label), image: r.image == null ? null : String(r.image), url: r.url == null ? null : String(r.url) }));
  }
  state(): SalesSyncState {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='sales-sync'").get();
    return row ? JSON.parse(String(row.value)) : { markets: {}, notified: {} };
  }
  setState(state: SalesSyncState) { this.db.prepare("INSERT INTO meta(key,value) VALUES('sales-sync',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(state)); }
  rules(): SalesRules {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='sales-rules'").get();
    return normalizeSalesRules(row ? JSON.parse(String(row.value)) : {});
  }
  setRules(value: unknown): SalesRules {
    const rules = normalizeSalesRules(value);
    this.db.prepare("INSERT INTO meta(key,value) VALUES('sales-rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));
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
