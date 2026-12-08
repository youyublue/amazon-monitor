import type { Express } from 'express';
import type { AccountAccess, TabAccess } from '../shared/roles.ts';
import type { Market, Product } from '../shared/types.ts';
import { isOwnBrand } from '../shared/catalog.ts';
import { channelConfig, fixedChannels, isSalesChannel, isStoreChannel, localDay, salesPlatforms, shiftDay, storeChannelConfig, type ChannelView, type SalesAlert, type SalesChannel, type SalesMetrics, type SalesRow, type SalesRules, type SalesView } from '../shared/sales.ts';
import type { Store } from './store.ts';
import type { ReviewStore } from './review-store.ts';
import type { SalesStore } from './sales.ts';
import { salesAlerts } from './sales-alerts.ts';
import { periodChanges } from './sales-context.ts';
import { LingXing, lingxingConfig, parseLingxingInput, saveLingxingConfig } from './lingxing.ts';
import { ResponseCache, sendCachedJson } from './response-cache.ts';

export interface SalesApiDeps {
  store: Store; reviews: ReviewStore; sales: SalesStore; sync: { busy: boolean; refresh(market?: SalesChannel): Promise<void> }; dataDir: string;
  now?: () => Date; verify?: (config: { url: string; key: string }) => Promise<void>;
}

// Our own products on the main watch list: ILIFE / EASINE, not removed, not in a separate group.
const salesProduct = (p: Product) => !p.removed && !p.productGroup && isOwnBrand(p.brand || '');
export function salesProducts(store: Store): { asin: string; market: Market }[] {
  return store.products(true).filter(salesProduct).map(p => ({ asin: p.asin, market: p.market }));
}

// What a channel lists: our watched Amazon products of that site, or the Walmart listings / store products
// LingXing reported that sold or had stock in the last 30 days (most Walmart listings are old ones with neither).
function channelKeys(sales: SalesStore, channel: SalesChannel, today: string, watched: Product[]): string[] {
  if (channel !== 'WM-US' && !isStoreChannel(channel)) return watched.filter(p => p.market === channel).map(p => p.asin);
  const live = new Set<string>();
  for (const row of sales.days(channel, shiftDay(today, -29), today)) if ((row.metrics.units ?? 0) > 0 || (row.metrics.fbaStock ?? 0) > 0) live.add(row.asin);
  return sales.items(channel).map(i => i.key).filter(key => live.has(key));
}

// Alerts end at the last complete day that was refreshed: yesterday, or earlier when LingXing updates have
// been failing (stale days would otherwise read as sales falling to zero).
function alertsFor(sales: SalesStore, channel: ChannelView, today: string, keys: string[], lastSuccess: string | undefined, rules: SalesRules) {
  const previousDay = shiftDay(today, -1);
  const refreshedTo = lastSuccess ? shiftDay(localDay(channel.id, new Date(lastSuccess)), -1) : previousDay;
  const yesterday = refreshedTo < previousDay ? refreshedTo : previousDay;
  const days = Array.from({ length: 30 }, (_, i) => shiftDay(yesterday, i - 29));
  const wanted = new Set(keys);
  const series = new Map<string, Record<string, SalesMetrics>>();
  for (const row of sales.days(channel.id, days[0], yesterday)) {
    if (!wanted.has(row.asin)) continue;
    const item = series.get(row.asin) ?? {};
    item[row.day] = row.metrics;
    series.set(row.asin, item);
  }
  return { alerts: salesAlerts(channel, days, series, rules), yesterday };
}

// Every tab of the sales page, in platform order: the Amazon sites, Walmart US and the stores found in LingXing.
function channelList(deps: SalesApiDeps): ChannelView[] {
  const all: ChannelView[] = [...fixedChannels.map(id => ({ ...channelConfig[id], id })), ...deps.sales.stores().map(s => ({ ...storeChannelConfig(s), id: s.channel }))];
  const order = (c: ChannelView) => salesPlatforms.findIndex(p => p.id === c.platform);
  return all.map((c, i) => ({ c, i })).sort((a, b) => order(a.c) - order(b.c) || a.i - b.i).map(({ c }) => c);
}
const knownChannel = (deps: SalesApiDeps, value: unknown): value is SalesChannel => isSalesChannel(value) && deps.sales.channel(value) != null;
const alertCountCache = new WeakMap<SalesStore, { key: string; counts: Record<string, number> }>();
const alertCount = (alerts: SalesAlert[]) => new Set(alerts.map(alert => alert.asin)).size;

export function salesView(deps: SalesApiDeps, market: SalesChannel, historyDays = 30, tabs?: Pick<TabAccess, 'overview' | 'reviews'>): SalesView {
  const { sales } = deps;
  const revision = sales.dataRevision();
  const now = deps.now?.() ?? new Date();
  const channels = channelList(deps); const info = channels.find(channel => channel.id === market)!;
  const states = sales.state().markets;
  const rules = sales.rules();
  const dates = new Map<string, string>();
  const todayFor = (channel: ChannelView) => {
    let day = dates.get(channel.timezoneId);
    if (!day) { day = localDay(channel.id, now); dates.set(channel.timezoneId, day); }
    return day;
  };
  const today = todayFor(info);
  const days = Array.from({ length: historyDays }, (_, i) => shiftDay(today, i - historyDays + 1));
  const targets = new Map(deps.reviews.targets().map(t => [t.asin, t]));
  const listed = new Map(deps.store.products(true).map(p => [p.asin, p]));
  const watched = [...listed.values()].filter(salesProduct);
  const keys = channelKeys(sales, market, today, watched);
  const byAsin = new Map<string, Record<string, SalesMetrics>>();
  for (const row of sales.days(market, days[0], today)) {
    const item = byAsin.get(row.asin) ?? {};
    item[row.day] = row.metrics;
    byAsin.set(row.asin, item);
  }
  const items = new Map(sales.items(market).map(i => [i.key, i]));
  const rows: SalesRow[] = market === 'WM-US' || isStoreChannel(market)
    ? keys.map(key => ({ asin: key, label: items.get(key)?.label ?? key, image: items.get(key)?.image ?? null, note: items.get(key)?.note ?? null, days: byAsin.get(key) || {} }))
    : keys.map(asin => {
      const t = targets.get(asin); const p = listed.get(asin);
      const label = t?.model ? `${t.model}${t.color ? ` · ${t.color}` : ''}` : t?.sku || asin;
      return { asin, label, image: t?.image || t?.listImage || p?.image || null, days: byAsin.get(asin) || {} };
    });
  const { alerts, yesterday } = alertsFor(sales, info, today, keys, states[market]?.lastSuccess, rules);
  const from = shiftDay(yesterday, -16);
  // Only the products with an alert need their price records (and none when there is no alert).
  const alerted = [...new Set(alerts.map(a => a.asin))];
  const cells = tabs?.overview !== false && alerted.length ? deps.store.daily(from, yesterday, alerted, 'summary') : [];
  const negatives = tabs?.reviews === false ? null : deps.store.db.prepare("SELECT COUNT(*) AS n FROM review_events WHERE type='new_negative' AND asin=? AND day BETWEEN ? AND ?");
  const withContext: SalesAlert[] = alerts.map(a => ({ ...a, context: periodChanges(cells.filter(c => c.asin === a.asin), Number(negatives?.get(a.asin, from, yesterday)?.n || 0)) }));
  const cacheKey = JSON.stringify([revision, rules, watched.map(p => [p.market, p.asin]),
    channels.map(channel => [channel.id, todayFor(channel), states[channel.id]?.lastSuccess])]);
  const activeCount = alertCount(alerts);
  let cached = alertCountCache.get(sales);
  if (cached?.key !== cacheKey) {
    const counts: Record<string, number> = {};
    for (const channel of channels) {
      if (channel.id === market) { counts[market] = activeCount; continue; }
      const day = todayFor(channel);
      const keys = channelKeys(sales, channel.id, day, watched);
      counts[channel.id] = alertCount(alertsFor(sales, channel, day, keys, states[channel.id]?.lastSuccess, rules).alerts);
    }
    cached = { key: cacheKey, counts };
    alertCountCache.set(sales, cached);
  }
  const alertCounts = { ...cached.counts, [market]: activeCount };
  const state = states[market];
  return { market, currency: info.currency, traffic: info.traffic, channels, today, days, rows, alerts: withContext, alertCounts,
    updatedAt: state?.lastSuccess ?? null, lastError: state?.lastError ?? null, configured: lingxingConfig(deps.dataDir) != null, rules };
}

export function salesApi(app: Express, deps: SalesApiDeps) {
  const verify = deps.verify ?? (async (config: { url: string; key: string }) => { await new LingXing(config).call('get_my_sids', {}); });
  const viewCache = new ResponseCache(32, 16 * 1024 * 1024);
  app.get('/api/sales', (req, res) => {
    const market = req.query.market ?? 'US';
    if (!knownChannel(deps, market)) throw new Error('站点不正确');
    const historyDays = req.query.days === undefined ? 30 : Number(req.query.days);
    if (![30, 91, 366].includes(historyDays)) throw new Error('销量历史范围不正确');
    const tabs = (res.locals.accountAccess as AccountAccess | undefined)?.tabs;
    const now = deps.now?.() ?? new Date();
    const today = localDay(market, now);
    const priceRev = deps.store.dashboardRevisions(shiftDay(today, -17), today, today);
    const negRow = tabs?.reviews === false ? null : deps.store.db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS m FROM review_events WHERE type='new_negative'").get();
    const key = JSON.stringify([
      market, historyDays, today, deps.sales.dataRevision(), deps.reviews.dataRevision(), priceRev,
      negRow ? [Number(negRow.n), Number(negRow.m)] : null,
      tabs?.overview !== false, tabs?.reviews !== false, Boolean(lingxingConfig(deps.dataDir)),
    ]);
    sendCachedJson(req, res, viewCache, key, () => salesView(deps, market, historyDays, tabs));
  });
  app.post('/api/sales/refresh', async (req, res) => {
    const market = req.body?.market;
    if (market !== undefined && !knownChannel(deps, market)) throw new Error('站点不正确');
    if (deps.sync.busy) throw new Error('正在更新，请稍候');
    await deps.sync.refresh(market); res.json({ ok: true });
  });
  app.get('/api/sales/rules', (_req, res) => { res.json(deps.sales.rules()); });
  app.put('/api/sales/rules', (req, res) => { res.json(deps.sales.setRules(req.body?.rules)); });
  app.get('/api/sales/lingxing', (_req, res) => {
    const config = lingxingConfig(deps.dataDir); const state = deps.sales.state().markets;
    res.json({ configured: Boolean(config), host: config ? new URL(config.url).host : null, lastSuccess: Object.fromEntries(Object.entries(state).map(([m, s]) => [m, s?.lastSuccess ?? null])) });
  });
  app.put('/api/sales/lingxing', async (req, res) => {
    const config = parseLingxingInput(typeof req.body?.text === 'string' ? req.body.text : '', lingxingConfig(deps.dataDir));
    try { await verify(config); } catch (error) { throw new Error(`领星接口验证失败：${error instanceof Error ? error.message : error}`); }
    saveLingxingConfig(deps.dataDir, config); res.json({ ok: true, host: new URL(config.url).host });
  });
}
