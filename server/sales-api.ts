import type { Express } from 'express';
import type { Market } from '../shared/types.ts';
import { isMarket, marketConfig, markets } from '../shared/markets.ts';
import { isOwnBrand } from '../shared/catalog.ts';
import { localDay, shiftDay, type SalesAlert, type SalesMetrics, type SalesView } from '../shared/sales.ts';
import type { Store } from './store.ts';
import type { ReviewStore } from './review-store.ts';
import type { SalesStore } from './sales.ts';
import { salesAlerts } from './sales-alerts.ts';
import { periodChanges } from './sales-context.ts';
import { LingXing, lingxingConfig, parseLingxingInput, saveLingxingConfig } from './lingxing.ts';

export interface SalesApiDeps {
  store: Store; reviews: ReviewStore; sales: SalesStore; sync: { busy: boolean; refresh(market?: Market): Promise<void> }; dataDir: string;
  now?: () => Date; verify?: (config: { url: string; key: string }) => Promise<void>;
}

// Our own products on the main watch list: ILIFE / EASINE, not removed, not in a separate group.
export function salesProducts(store: Store): { asin: string; market: Market }[] {
  return store.products(true).filter(p => !p.removed && !p.productGroup && isOwnBrand(p.brand || '')).map(p => ({ asin: p.asin, market: p.market }));
}

// Alerts end at the last complete day that was refreshed: yesterday, or earlier when LingXing updates have
// been failing (stale days would otherwise read as sales falling to zero).
function alertsFor(deps: SalesApiDeps, market: Market, now: Date) {
  const last = deps.sales.state().markets[market]?.lastSuccess; const today = localDay(market, now);
  const refreshedTo = last ? shiftDay(localDay(market, new Date(last)), -1) : null;
  const yesterday = refreshedTo && refreshedTo < shiftDay(today, -1) ? refreshedTo : shiftDay(today, -1);
  const days = Array.from({ length: 30 }, (_, i) => shiftDay(yesterday, i - 29));
  const wanted = new Set(salesProducts(deps.store).filter(p => p.market === market).map(p => p.asin));
  const series = new Map<string, Record<string, SalesMetrics>>();
  for (const row of deps.sales.days(market, days[0], yesterday)) if (wanted.has(row.asin)) series.set(row.asin, { ...series.get(row.asin), [row.day]: row.metrics });
  return { alerts: salesAlerts(market, days, series, deps.sales.rules()), yesterday };
}

export function salesView(deps: SalesApiDeps, market: Market): SalesView {
  const now = deps.now?.() ?? new Date(); const today = localDay(market, now);
  const days = Array.from({ length: 30 }, (_, i) => shiftDay(today, i - 29));
  const products = salesProducts(deps.store).filter(p => p.market === market);
  const targets = new Map(deps.reviews.targets().map(t => [t.asin, t]));
  const listed = new Map(deps.store.products(true).map(p => [p.asin, p]));
  const byAsin = new Map<string, Record<string, SalesMetrics>>();
  for (const row of deps.sales.days(market, days[0], today)) byAsin.set(row.asin, { ...byAsin.get(row.asin), [row.day]: row.metrics });
  const rows = products.map(({ asin }) => {
    const t = targets.get(asin); const p = listed.get(asin);
    const label = t?.model ? `${t.model}${t.color ? ` · ${t.color}` : ''}` : t?.sku || asin;
    return { asin, label, image: t?.image || t?.listImage || p?.image || null, days: byAsin.get(asin) || {} };
  });
  const { alerts, yesterday } = alertsFor(deps, market, now);
  const from = shiftDay(yesterday, -16);
  const cells = deps.store.daily(from, yesterday);
  const negatives = deps.store.db.prepare("SELECT COUNT(*) AS n FROM review_events WHERE type='new_negative' AND asin=? AND day BETWEEN ? AND ?");
  const withContext: SalesAlert[] = alerts.map(a => ({ ...a, context: periodChanges(cells.filter(c => c.asin === a.asin), Number(negatives.get(a.asin, from, yesterday)?.n || 0)) }));
  const alertCounts = Object.fromEntries(markets.map(m => [m, m === market ? new Set(alerts.map(a => a.asin)).size : new Set(alertsFor(deps, m, now).alerts.map(a => a.asin)).size])) as Record<Market, number>;
  const state = deps.sales.state().markets[market];
  return { market, currency: marketConfig[market].currency, today, days, rows, alerts: withContext, alertCounts,
    updatedAt: state?.lastSuccess ?? null, lastError: state?.lastError ?? null, configured: lingxingConfig(deps.dataDir) != null, rules: deps.sales.rules() };
}

export function salesApi(app: Express, deps: SalesApiDeps) {
  const verify = deps.verify ?? (async (config: { url: string; key: string }) => { await new LingXing(config).call('get_my_sids', {}); });
  app.get('/api/sales', (req, res) => {
    const market = req.query.market ?? 'US';
    if (!isMarket(market)) throw new Error('站点不正确');
    res.json(salesView(deps, market));
  });
  app.post('/api/sales/refresh', async (req, res) => {
    const market = req.body?.market;
    if (market !== undefined && !isMarket(market)) throw new Error('站点不正确');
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
