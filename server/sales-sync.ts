import type { Market } from '../shared/types.ts';
import { isStoreChannel, localDay, shiftDay, type SalesChannel, type SalesRules } from '../shared/sales.ts';
import { discoverStores, importSales, importStoreSales, importWalmartSales, type SalesClient, type SalesStore } from './sales.ts';
import { salesAlerts } from './sales-alerts.ts';
import type { ReviewEvents } from './review-events.ts';
export type { SalesSyncState } from './sales.ts';

const hour = 3600000;
const localHour = (timeZone: string, now: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));

interface Options {
  sales: SalesStore; events: ReviewEvents; products: () => { asin: string; market: Market }[];
  client: () => SalesClient | null; rules: () => SalesRules; now?: () => Date;
}

// Keeps each channel's last 7 local days fresh from LingXing (the Amazon sites of our watched products, and Walmart US) (every `syncHours`, 4 by default, retrying a failure after
// 30 minutes), catches up within 30 days after an outage or for products without data, and once per local day after 09:00 puts that
// marketplace's anomalies into the bell.
export class SalesSync {
  busy = false;
  private options: Options; private timer: ReturnType<typeof setInterval> | null = null;
  constructor(options: Options) { this.options = options; }
  private now() { return this.options.now?.() ?? new Date(); }
  // Amazon sites with their watched products, then Walmart US and the stores found on other platforms
  // (their products come from LingXing itself).
  private byMarket(only?: SalesChannel) {
    const groups = new Map<SalesChannel, { asin: string; market: Market }[]>();
    for (const p of this.options.products()) if (!only || p.market === only) groups.set(p.market, [...(groups.get(p.market) || []), p]);
    for (const channel of ['WM-US' as const, ...this.options.sales.stores().map(s => s.channel)]) if (!only || only === channel) groups.set(channel, []);
    return groups;
  }
  private keys(channel: SalesChannel, products: { asin: string }[]) { return channel === 'WM-US' || isStoreChannel(channel) ? this.options.sales.items(channel).map(i => ({ asin: i.key })) : products; }
  // New stores are looked for when the service starts, then as often as the figures are refreshed.
  private looked = false;
  private async discover(client: SalesClient) {
    const state = this.options.sales.state(); const now = this.now();
    if (this.looked && state.storesAt && now.getTime() - Date.parse(state.storesAt) < this.options.rules().syncHours * hour) return;
    this.looked = true;
    await discoverStores(client, this.options.sales, localDay('S-0', now));
    this.update(s => { s.storesAt = now.toISOString(); });
  }
  private update(change: (state: ReturnType<SalesStore['state']>) => void) { const state = this.options.sales.state(); change(state); this.options.sales.setState(state); }
  private async refreshMarket(client: SalesClient, market: SalesChannel, products: { asin: string; market: Market }[]) {
    const now = this.now(); const today = localDay(market, now); const monthAgo = shiftDay(today, -29);
    const backfill = market === 'WM-US' || isStoreChannel(market) ? !this.options.sales.hasAnyRows(market, monthAgo) : products.some(p => !this.options.sales.hasRows(market, p.asin, monthAgo));
    let from = backfill ? monthAgo : shiftDay(today, -6);
    // Refresh the last successful day and the intervening days after a long outage.
    // Keep the existing 30-day backfill limit so recovery does not flood LingXing.
    const lastSuccess = this.options.sales.state().markets[market]?.lastSuccess;
    if (lastSuccess && Number.isFinite(Date.parse(lastSuccess))) {
      const lastDay = localDay(market, new Date(lastSuccess));
      if (lastDay < from) from = lastDay < monthAgo ? monthAgo : lastDay;
    }
    this.update(s => { s.markets[market] = { ...s.markets[market], lastAttempt: now.toISOString() }; });
    try {
      if (market === 'WM-US') await importWalmartSales(client, this.options.sales, from, today);
      else if (isStoreChannel(market)) await importStoreSales(client, this.options.sales, market, market.slice(2), from, today);
      else await importSales(client, this.options.sales, products, from, today);
      this.update(s => { s.markets[market] = { ...s.markets[market], lastSuccess: now.toISOString(), lastError: null }; });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.update(s => { s.markets[market] = { ...s.markets[market], lastError: message }; });
      this.options.events.addOnce('sales_sync_failed', '-', today, { market, label: this.options.sales.channel(market)?.label, error: message }, 6 * hour);
    }
  }
  private notify(market: SalesChannel, products: { asin: string }[]) {
    const info = this.options.sales.channel(market); if (!info) return;
    const now = this.now(); if (localHour(info.timezoneId, now) < 9) return;
    const yesterday = shiftDay(localDay(market, now), -1); const state = this.options.sales.state();
    if (state.notified[market] === yesterday) return;
    // Only on data refreshed today: stale days would read as sales falling to zero.
    const last = state.markets[market]?.lastSuccess;
    if (!last || localDay(market, new Date(last)) !== localDay(market, now)) return;
    const days = Array.from({ length: 30 }, (_, i) => shiftDay(yesterday, i - 29));
    const wanted = new Set(products.map(p => p.asin)); const series = new Map<string, Record<string, any>>();
    for (const row of this.options.sales.days(market, days[0], yesterday)) if (wanted.has(row.asin)) series.set(row.asin, { ...series.get(row.asin), [row.day]: row.metrics });
    const alerts = salesAlerts(info, days, series, this.options.rules());
    // Only anomalies that were not in the previous summary; a lasting one rings once.
    const key = (a: { asin: string; type: string }) => `${a.asin}:${a.type}`; const before = new Set(state.reported?.[market] || []);
    const fresh = alerts.filter(a => !before.has(key(a)));
    if (fresh.length) this.options.events.add('sales_alerts', '-', yesterday, { market, label: info.label, count: new Set(fresh.map(a => a.asin)).size, items: fresh.map(a => ({ asin: a.asin, type: a.type })) });
    this.update(s => { s.notified[market] = yesterday; s.reported = { ...s.reported, [market]: alerts.map(key) }; });
  }
  async tick() {
    const client = this.options.client(); if (this.busy || !client) return;
    this.busy = true;
    try {
      // A failed store lookup leaves the known channels to refresh as usual.
      await this.discover(client).catch(e => console.error('领星店铺查询失败', e instanceof Error ? e.message : e));
      for (const [market, products] of this.byMarket()) {
        const state = this.options.sales.state().markets[market] ?? {}; const now = this.now().getTime();
        const due = (!state.lastSuccess || now - Date.parse(state.lastSuccess) >= this.options.rules().syncHours * hour) && (!state.lastAttempt || now - Date.parse(state.lastAttempt) >= 0.5 * hour);
        if (due) await this.refreshMarket(client, market, products);
        this.notify(market, this.keys(market, products));
      }
    } finally { this.busy = false; }
  }
  // 「立即更新」: refresh now, regardless of the wait.
  async refresh(market?: SalesChannel) {
    if (this.busy) throw new Error('正在更新，请稍候');
    const client = this.options.client(); if (!client) throw new Error('尚未配置领星接口，请在“采集设置”里填写');
    this.busy = true;
    try { for (const [m, products] of this.byMarket(market)) await this.refreshMarket(client, m, products); } finally { this.busy = false; }
  }
  start() { this.timer = setInterval(() => { this.tick().catch(e => console.error('领星销量更新失败', e instanceof Error ? e.message : e)); }, 0.5 * hour); this.timer.unref(); setTimeout(() => { void this.tick().catch(() => {}); }, 5000).unref(); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
