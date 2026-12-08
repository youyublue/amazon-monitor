import type { Market } from './types.ts';
import { marketConfig, markets } from './markets.ts';

// Where sales come from. Platforms in display order (our two main ones first) with LingXing's platform codes.
export type SalesPlatform = 'amazon' | 'aliexpress' | 'walmart' | 'shopee' | 'lazada' | 'ozon' | 'cdiscount' | 'mercadolibre';
export const salesPlatforms: { id: SalesPlatform; label: string; codes: string[] }[] = [
  { id: 'amazon', label: '亚马逊', codes: ['10001'] }, { id: 'aliexpress', label: '速卖通', codes: ['10005', '10029', '10030', '10031'] },
  { id: 'walmart', label: '沃尔玛', codes: ['10008'] }, { id: 'shopee', label: 'Shopee', codes: ['10006'] }, { id: 'lazada', label: 'Lazada', codes: ['10007'] },
  { id: 'ozon', label: 'Ozon', codes: ['10026'] }, { id: 'cdiscount', label: 'Cdiscount', codes: ['10013'] }, { id: 'mercadolibre', label: '美客多', codes: ['10012'] },
];
// A channel is one tab of the sales page: an Amazon site, Walmart US (seller SKUs), or one store of another
// platform found in LingXing ("S-<store id>", sales and units only). `base` is the Amazon site whose money
// thresholds it follows; traffic / ads / stock say which figures LingXing has for it.
export type StoreChannel = `S-${string}`;
export type SalesChannel = Market | 'WM-US' | StoreChannel;
export interface ChannelConfig { platform: SalesPlatform; label: string; siteLabel: string; currency: string; timezoneId: string; base: Market; traffic: boolean; ads: boolean; stock: boolean }
export const channelConfig: Record<Market | 'WM-US', ChannelConfig> = {
  ...Object.fromEntries(markets.map(m => [m, { platform: 'amazon', label: marketConfig[m].label, siteLabel: marketConfig[m].label, currency: marketConfig[m].currency, timezoneId: marketConfig[m].timezoneId, base: m, traffic: true, ads: true, stock: true }])) as Record<Market, ChannelConfig>,
  'WM-US': { platform: 'walmart', label: '沃尔玛美国', siteLabel: '美国', currency: 'USD', timezoneId: marketConfig.US.timezoneId, base: 'US', traffic: false, ads: true, stock: true },
};
export const fixedChannels: (Market | 'WM-US')[] = [...markets, 'WM-US'];
export interface SalesStoreInfo { channel: StoreChannel; storeId: string; platform: SalesPlatform; siteLabel: string; currency: string }
// Store figures come from LingXing's "销量统计", counted by its own (Beijing) day.
export const storeTimezone = 'Asia/Shanghai';
export function storeChannelConfig(store: SalesStoreInfo): ChannelConfig {
  const platform = salesPlatforms.find(p => p.id === store.platform)!;
  return { platform: store.platform, label: `${platform.label} ${store.siteLabel}`, siteLabel: store.siteLabel, currency: store.currency, timezoneId: storeTimezone, base: 'US', traffic: false, ads: false, stock: false };
}
export const isStoreChannel = (value: unknown): value is StoreChannel => typeof value === 'string' && /^S-\d+$/.test(value);
export const isSalesChannel = (value: unknown): value is SalesChannel => fixedChannels.includes(value as Market) || isStoreChannel(value);
export type ChannelView = ChannelConfig & { id: SalesChannel };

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

const localDayFormatters = new Map<string, Intl.DateTimeFormat>();
const salesMoneyFormatters = new Map<string, Intl.NumberFormat>();
export function localDay(channel: SalesChannel, now: Date): string {
  const timeZone = isStoreChannel(channel) ? storeTimezone : channelConfig[channel].timezoneId;
  let fmt = localDayFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    localDayFormatters.set(timeZone, fmt);
  }
  return fmt.format(now);
}
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export function salesMoney(value: number | null, currency: string): string {
  if (value == null || !currency) return '—';
  let fmt = salesMoneyFormatters.get(currency);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 });
    salesMoneyFormatters.set(currency, fmt);
  }
  return fmt.format(value);
}

export interface SalesAlert { type: SalesAlertType; asin: string; summary: string; context: string[] }
export interface SalesRow { asin: string; label: string; image: string | null; note?: string | null; days: Record<string, SalesMetrics> }
// days: the requested local days ending today (ascending); today is still in progress.
export interface SalesView {
  market: SalesChannel; currency: string; today: string; days: string[]; rows: SalesRow[]; alerts: SalesAlert[]; alertCounts: Record<string, number>; traffic: boolean; channels: ChannelView[];
  updatedAt: string | null; lastError: string | null; configured: boolean; rules: SalesRules;
}
