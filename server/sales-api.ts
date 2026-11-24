import type { Express } from 'express';
import type { AccountAccess, TabAccess } from '../shared/roles.ts';
import type { Market } from '../shared/types.ts';
import { isOwnBrand } from '../shared/catalog.ts';
import { channelConfig, fixedChannels, isSalesChannel, isStoreChannel, localDay, salesPlatforms, shiftDay, storeChannelConfig, type ChannelView, type SalesAlert, type SalesChannel, type SalesMetrics, type SalesRow, type SalesView } from '../shared/sales.ts';
import type { Store } from './store.ts';
import type { ReviewStore } from './review-store.ts';
import type { SalesStore } from './sales.ts';
import { salesAlerts } from './sales-alerts.ts';
import { periodChanges } from './sales-context.ts';
import { LingXing, lingxingConfig, parseLingxingInput, saveLingxingConfig } from './lingxing.ts';

export interface SalesApiDeps {
  store: Store; reviews: ReviewStore; sales: SalesStore; sync: { busy: boolean; refresh(market?: SalesChannel): Promise<void> }; dataDir: string;
  now?: () => Date; verify?: (config: { url: string; key: string }) => Promise<void>;
}

// Our own products on the main watch list: ILIFE / EASINE, not removed, not in a separate group.
export function salesProducts(store: Store): { asin: string; market: Market }[] {
  return store.products(true).filter(p => !p.removed && !p.productGroup && isOwnBrand(p.brand || '')).map(p => ({ asin: p.asin, market: p.market }));
}

// What a channel lists: our watched Amazon products of that site, or the Walmart listings / store products
// LingXing reported that sold or had stock in the last 30 days (most Walmart listings are old ones with neither).
function channelKeys(deps: SalesApiDeps, channel: SalesChannel, now: Date): string[] {
  if (channel !== 'WM-US' && !isStoreChannel(channel)) return salesProducts(deps.store).filter(p => p.market === channel).map(p => p.asin);
  const today = localDay(channel, now); const live = new Set<string>();
  for (const row of deps.sales.days(channel, shiftDay(today, -29), today)) if ((row.metrics.units ?? 0) > 0 || (row.metrics.fbaStock ?? 0) > 0) live.add(row.asin);
  return deps.sales.items(channel).map(i => i.key).filter(key => live.has(key));
}

// Alerts end at the last complete day that was refreshed: yesterday, or earlier when LingXing updates have
// been failing (stale days would otherwise read as sales falling to zero).
function alertsFor(deps: SalesApiDeps, market: SalesChannel, now: Date) {
  const last = deps.sales.state().markets[market]?.lastSuccess; const today = localDay(market, now);
  const refreshedTo = last ? shiftDay(localDay(market, new Date(last)), -1) : null;
  const yesterday = refreshedTo && refreshedTo < shiftDay(today, -1) ? refreshedTo : shiftDay(today, -1);
  const days = Array.from({ length: 30 }, (_, i) => shiftDay(yesterday, i - 29));
  const wanted = new Set(channelKeys(deps, market, now));
  const series = new Map<string, Record<string, SalesMetrics>>();
  for (const row of deps.sales.days(market, days[0], yesterday)) if (wanted.has(row.asin)) series.set(row.asin, { ...series.get(row.asin), [row.day]: row.metrics });
  return { alerts: salesAlerts(deps.sales.channel(market)!, days, series, deps.sales.rules()), yesterday };
}

// Every tab of the sales page, in platform order: the Amazon sites, Walmart US and the stores found in LingXing.
function channelList(deps: SalesApiDeps): ChannelView[] {
  const all: ChannelView[] = [...fixedChannels.map(id => ({ ...channelConfig[id], id })), ...deps.sales.stores().map(s => ({ ...storeChannelConfig(s), id: s.channel }))];
  const order = (c: ChannelView) => salesPlatforms.findIndex(p => p.id === c.platform);
  return all.map((c, i) => ({ c, i })).sort((a, b) => order(a.c) - order(b.c) || a.i - b.i).map(({ c }) => c);
}
const knownChannel = (deps: SalesApiDeps, value: unknown): value is SalesChannel => isSalesChannel(value) && deps.sales.channel(value) != null;

export function salesView(deps: SalesApiDeps, market: SalesChannel, historyDays = 30, tabs?: Pick<TabAccess, 'overview' | 'reviews'>): SalesView {
  const now = deps.now?.() ?? new Date(); const today = localDay(market, now);
  const days = Array.from({ length: historyDays }, (_, i) => shiftDay(today, i - historyDays + 1));
  const targets = new Map(deps.reviews.targets().map(t => [t.asin, t]));
  const listed = new Map(deps.store.products(true).map(p => [p.asin, p]));
  const byAsin = new Map<string, Record<string, SalesMetrics>>();
  for (const row of deps.sales.days(market, days[0], today)) byAsin.set(row.asin, { ...byAsin.get(row.asin), [row.day]: row.metrics });
  const items = new Map(deps.sales.items(market).map(i => [i.key, i]));
  const rows: SalesRow[] = market === 'WM-US' || isStoreChannel(market)
    ? channelKeys(deps, market, now).map(key => ({ asin: key, label: items.get(key)?.label ?? key, image: items.get(key)?.image ?? null, note: items.get(key)?.note ?? null, days: byAsin.get(key) || {} }))
    : channelKeys(deps, market, now).map(asin => {
      const t = targets.get(asin); const p = listed.get(asin);
      const label = t?.model ? `${t.model}${t.color ? ` · ${t.color}` : ''}` : t?.sku || asin;
      return { asin, label, image: t?.image || t?.listImage || p?.image || null, days: byAsin.get(asin) || {} };
    });
  const { alerts, yesterday } = alertsFor(deps, market, now);
  const from = shiftDay(yesterday, -16);
  // Only the products with an alert need their price records (and none when there is no alert).
  const alerted = [...new Set(alerts.map(a => a.asin))];
  const cells = tabs?.overview !== false && alerted.length ? deps.store.daily(from, yesterday, alerted) : [];
  const negatives = tabs?.reviews === false ? null : deps.store.db.prepare("SELECT COUNT(*) AS n FROM review_events WHERE type='new_negative' AND asin=? AND day BETWEEN ? AND ?");
  const withContext: SalesAlert[] = alerts.map(a => ({ ...a, context: periodChanges(cells.filter(c => c.asin === a.asin), Number(negatives?.get(a.asin, from, yesterday)?.n || 0)) }));
  const channels = channelList(deps); const info = deps.sales.channel(market)!;
  const alertCounts = Object.fromEntries(channels.map(({ id }) => [id, id === market ? new Set(alerts.map(a => a.asin)).size : new Set(alertsFor(deps, id, now).alerts.map(a => a.asin)).size]));
  const state = deps.sales.state().markets[market];
  return { market, currency: info.currency, traffic: info.traffic, channels, today, days, rows, alerts: withContext, alertCounts,
    updatedAt: state?.lastSuccess ?? null, lastError: state?.lastError ?? null, configured: lingxingConfig(deps.dataDir) != null, rules: deps.sales.rules() };
}

export function salesApi(app: Express, deps: SalesApiDeps) {
  const verify = deps.verify ?? (async (config: { url: string; key: string }) => { await new LingXing(config).call('get_my_sids', {}); });
  app.get('/api/sales', (req, res) => {
    const market = req.query.market ?? 'US';
    if (!knownChannel(deps, market)) throw new Error('站点不正确');
    const historyDays = req.query.days === undefined ? 30 : Number(req.query.days);
    if (![30, 91, 366].includes(historyDays)) throw new Error('销量历史范围不正确');
    res.json(salesView(deps, market, historyDays, (res.locals.accountAccess as AccountAccess | undefined)?.tabs));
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
