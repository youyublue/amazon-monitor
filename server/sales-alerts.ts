import { channelConfig, salesMoney, type ChannelConfig, type SalesAlert, type SalesAlertType, type SalesMetrics, type SalesRules } from '../shared/sales.ts';

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b); const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const order: SalesAlertType[] = ['drop', 'idle_ads', 'low_stock', 'acos_up', 'surge'];
const round = (n: number) => Math.round(n).toLocaleString('en-US');

// Anomalies of each ASIN over complete days (ascending, ending at the marketplace's yesterday).
// A day without a row counts as no sales and no spend.
export function salesAlerts(channel: keyof typeof channelConfig | ChannelConfig, days: string[], series: Map<string, Record<string, SalesMetrics>>, rules: SalesRules): SalesAlert[] {
  const { currency, base, platform } = typeof channel === 'string' ? channelConfig[channel] : channel;
  const found: (SalesAlert & { weight: number })[] = [];
  for (const [asin, byDay] of series) {
    const units = (d: string) => byDay[d]?.units ?? 0;
    const sum = (list: string[], key: 'sales' | 'adSpend') => list.reduce((s, d) => s + (byDay[d]?.[key] ?? 0), 0);
    const recentDays = days.slice(-rules.recentDays);
    const baselineDays = days.slice(-rules.recentDays - rules.baselineDays, -rules.recentDays);
    const recent = recentDays.reduce((s, d) => s + units(d), 0) / recentDays.length;
    const baseline = median(baselineDays.map(units));
    if (baseline != null && baseline > 0 && baselineDays.filter(d => byDay[d]).length >= 7 && baseline >= rules.minBaseline) {
      const change = (recent - baseline) / baseline;
      const text = `近 ${rules.recentDays} 天日均 ${round(recent)} 件，平时 ${round(baseline)} 件`;
      if (recent <= baseline * rules.dropRatio) found.push({ type: 'drop', asin, summary: `${text}（▼ ${Math.round(-change * 100)}%）`, context: [], weight: -change });
      else if (recent >= baseline * rules.surgeRatio) found.push({ type: 'surge', asin, summary: `${text}（▲ ${Math.round(change * 100)}%）`, context: [], weight: change });
    }
    const stock = byDay[days.at(-1) ?? '']?.stockDays;
    if (stock != null && stock < rules.stockDays) found.push({ type: 'low_stock', asin, summary: `${platform === 'amazon' ? 'FBA ' : ''}${stock <= 0 ? '可售库存为 0' : `可售约 ${round(stock)} 天`}`, context: [], weight: -stock });
    const idleDays = days.slice(-rules.idleDays); const idleSpend = sum(idleDays, 'adSpend');
    if (idleDays.length === rules.idleDays && idleDays.every(d => units(d) === 0) && idleSpend >= rules.idleSpend[base] && idleSpend > 0)
      found.push({ type: 'idle_ads', asin, summary: `连续 ${rules.idleDays} 天 0 单，广告花费 ${salesMoney(idleSpend, currency)}`, context: [], weight: idleSpend });
    const last7 = days.slice(-7), prev7 = days.slice(-14, -7);
    const [sales, spend, salesP, spendP] = [sum(last7, 'sales'), sum(last7, 'adSpend'), sum(prev7, 'sales'), sum(prev7, 'adSpend')];
    if (prev7.length === 7 && sales > 0 && salesP > 0 && spend >= rules.acosMinSpend[base]) {
      const now = spend / sales * 100, before = spendP / salesP * 100;
      if (now - before >= rules.acosRisePoints) found.push({ type: 'acos_up', asin, summary: `ACoAS ${before.toFixed(1)}% → ${now.toFixed(1)}%（近 7 天花费 ${salesMoney(spend, currency)}）`, context: [], weight: now - before });
    }
  }
  return found.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || b.weight - a.weight).map(({ weight: _w, ...alert }) => alert);
}
