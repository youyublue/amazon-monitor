import type { Market } from './types.ts';
import { marketConfig, markets } from './markets.ts';

// Where sales come from: the four Amazon sites, and Walmart US (seller SKUs instead of ASINs).
// `base` is the Amazon site whose money thresholds a channel follows; `traffic` = LingXing has sessions and conversion.
export type SalesChannel = Market | 'WM-US';
export interface ChannelConfig { platform: 'amazon' | 'walmart'; label: string; siteLabel: string; currency: string; timezoneId: string; base: Market; traffic: boolean }
export const channelConfig: Record<SalesChannel, ChannelConfig> = {
  ...Object.fromEntries(markets.map(m => [m, { platform: 'amazon', label: marketConfig[m].label, siteLabel: marketConfig[m].label, currency: marketConfig[m].currency, timezoneId: marketConfig[m].timezoneId, base: m, traffic: true }])) as Record<Market, ChannelConfig>,
  'WM-US': { platform: 'walmart', label: '沃尔玛美国', siteLabel: '美国', currency: 'USD', timezoneId: marketConfig.US.timezoneId, base: 'US', traffic: false },
};
export const salesChannels: SalesChannel[] = [...markets, 'WM-US'];
export const salesPlatforms: { id: ChannelConfig['platform']; label: string; channels: SalesChannel[] }[] = [
  { id: 'amazon', label: '亚马逊', channels: [...markets] }, { id: 'walmart', label: '沃尔玛', channels: ['WM-US'] },
];
export const isSalesChannel = (value: unknown): value is SalesChannel => salesChannels.includes(value as SalesChannel);

// One day of one ASIN in one marketplace, from LingXing's "ASIN product performance" (by local order date).
// Ratios are fractions (0.2285 = 22.85 %); money is in the marketplace's own currency.
export interface SalesMetrics {
  units: number | null; orders: number | null; sales: number | null; currency: string;
  sessions: number | null; cvr: number | null;
  adSpend: number | null; adOrders: number | null; acos: number | null; acoas: number | null; tacos: number | null; roas: number | null;
  clicks: number | null; impressions: number | null; ctr: number | null; cpc: number | null; adCvr: number | null;
  stockDays: number | null; fbaStock: number | null; rating: number | null; reviews: number | null;
  returnRate: number | null; grossProfit: number | null;
}

export type SalesAlertType = 'drop' | 'surge' | 'low_stock' | 'idle_ads' | 'acos_up';
export const salesAlertLabels: Record<SalesAlertType, string> = { drop: '销量突然下跌', surge: '销量明显上涨', low_stock: '库存不够', idle_ads: '没销量还在花广告', acos_up: '广告变贵' };

export interface SalesRules {
  dropRatio: number; surgeRatio: number; minBaseline: number; baselineDays: number; recentDays: number;
  stockDays: number; idleDays: number; idleSpend: Record<Market, number>; acosRisePoints: number; acosMinSpend: Record<Market, number>;
  syncHours: number;
}
// How often LingXing is asked for fresh figures; 2 hours is the floor (its daily numbers lag anyway, and it keeps within the API quota).
export const salesSyncChoices = [2, 4, 6, 12, 24];
export const defaultSalesRules: SalesRules = {
  dropRatio: 0.5, surgeRatio: 2, minBaseline: 3, baselineDays: 14, recentDays: 3, stockDays: 20, idleDays: 3,
  idleSpend: { US: 30, DE: 30, JP: 4500, MX: 600 }, acosRisePoints: 5, acosMinSpend: { US: 100, DE: 100, JP: 15000, MX: 2000 },
  syncHours: 4,
};
export function normalizeSalesRules(value: unknown): SalesRules {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<SalesRules>;
  const r: SalesRules = { ...defaultSalesRules, ...v, idleSpend: { ...defaultSalesRules.idleSpend, ...v.idleSpend }, acosMinSpend: { ...defaultSalesRules.acosMinSpend, ...v.acosMinSpend } };
  const dayCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 60;
  const money = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const ok = typeof r.dropRatio === 'number' && r.dropRatio > 0 && r.dropRatio < 1 && typeof r.surgeRatio === 'number' && r.surgeRatio > 1
    && [r.baselineDays, r.recentDays, r.stockDays, r.idleDays].every(dayCount) && money(r.minBaseline) && money(r.acosRisePoints)
    && markets.every(m => money(r.idleSpend[m]) && money(r.acosMinSpend[m])) && salesSyncChoices.includes(r.syncHours as number);
  if (!ok) throw new Error('销量提醒规则格式不正确');
  return r;
}

export function localDay(channel: SalesChannel, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: channelConfig[channel].timezoneId, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export function salesMoney(value: number | null, currency: string): string {
  if (value == null || !currency) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}

export interface SalesAlert { type: SalesAlertType; asin: string; summary: string; context: string[] }
export interface SalesRow { asin: string; label: string; image: string | null; days: Record<string, SalesMetrics> }
// days: the 30 local days ending today (ascending); today is still in progress.
export interface SalesView {
  market: SalesChannel; currency: string; today: string; days: string[]; rows: SalesRow[]; alerts: SalesAlert[]; alertCounts: Record<SalesChannel, number>; traffic: boolean;
  updatedAt: string | null; lastError: string | null; configured: boolean; rules: SalesRules;
}
