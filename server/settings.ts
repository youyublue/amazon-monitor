import type { Market, Settings } from '../shared/types.ts';
import { isMarket, marketConfig, markets } from '../shared/markets.ts';

const legacyZip = (s: Partial<Settings>, market: Market) => market === 'US' ? s.zip : market === 'DE' ? s.deZip : undefined;
// Run snapshots written before per-market postal codes only carry zip/deZip.
export function zipFor(settings: Partial<Settings>, market: Market): string {
  return settings.zips?.[market] || legacyZip(settings, market) || marketConfig[market].defaultZip;
}
export function normalizeSettings(stored: Partial<Settings>): Settings {
  const zips = Object.fromEntries(markets.map(m => [m, zipFor(stored, m)])) as Record<Market, string>;
  const reviewTimes = stored.reviewTimes?.length ? [...new Set(stored.reviewTimes)].sort() : ['08:00', '20:00'];
  return { reviewTimes, zip: zips.US, deZip: zips.DE, time: stored.time ?? '00:00', priceIntervalHours: stored.priceIntervalHours ?? 2, enabled: stored.enabled ?? true, silent: stored.silent ?? true, timezone: 'Asia/Shanghai', zips,
    egoMarkets: markets.filter(m => stored.egoMarkets?.includes(m)), egoProfile: stored.egoProfile?.trim() || '采集专用',
    reviewPausedUntil: Object.fromEntries(markets.filter(m => stored.reviewPausedUntil?.[m]).map(m => [m, stored.reviewPausedUntil![m]!])),
    egoReviewMarkets: markets.filter(m => stored.egoReviewMarkets?.includes(m)), egoReviewProfile: stored.egoReviewProfile?.trim() || '星图评论' };
}
export function validateSettings(value: unknown): Settings {
  const s = value as Partial<Settings>;
  if (!s || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '') || ![1, 2, 4, 24].includes(s.priceIntervalHours ?? 2) || typeof s.enabled !== 'boolean' || typeof s.silent !== 'boolean') throw new Error('时间须为 HH:mm，巡检间隔和采集模式须明确选择');
  const zips: Partial<Record<string, unknown>> = s.zips ?? { US: s.zip, DE: s.deZip };
  if (Object.keys(zips).some(key => !isMarket(key))) throw new Error('邮编站点不正确');
  for (const market of markets) {
    const zip = zips[market] ?? (s.zips ? undefined : marketConfig[market].defaultZip);
    if (typeof zip !== 'string' || !marketConfig[market].zipPattern.test(zip)) throw new Error(`${marketConfig[market].label}配送邮编格式不正确：${marketConfig[market].zipHint}`);
  }
  if (s.reviewTimes !== undefined && (!Array.isArray(s.reviewTimes) || !s.reviewTimes.length || s.reviewTimes.length > 4 || s.reviewTimes.some(t => typeof t !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))) throw new Error('评论采集时间须为 1 到 4 个 HH:mm（北京时间）');
  if (s.egoMarkets !== undefined && (!Array.isArray(s.egoMarkets) || s.egoMarkets.some(m => !isMarket(m)))) throw new Error('ego 采集站点不正确');
  if (s.egoProfile !== undefined && (typeof s.egoProfile !== 'string' || s.egoProfile.trim().length > 40)) throw new Error('ego 资料名称须为 40 字以内');
  if (s.reviewPausedUntil !== undefined && (typeof s.reviewPausedUntil !== 'object' || s.reviewPausedUntil === null || Object.entries(s.reviewPausedUntil).some(([m, d]) => !isMarket(m) || (d !== '' && (typeof d !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(d)))))) throw new Error('评论暂停日期须为 20YY-MM-DD');
  if (s.egoReviewMarkets !== undefined && (!Array.isArray(s.egoReviewMarkets) || s.egoReviewMarkets.some(m => !isMarket(m)))) throw new Error('ego 评论站点不正确');
  if (s.egoReviewProfile !== undefined && (typeof s.egoReviewProfile !== 'string' || s.egoReviewProfile.trim().length > 40)) throw new Error('ego 评论资料名称须为 40 字以内');
  if (s.egoReviewProfile?.trim() && s.egoReviewProfile.trim() === (s.egoProfile?.trim() || '采集专用')) throw new Error('评论资料要登录亚马逊，不能和价格采集资料相同');
  return normalizeSettings({ ...s, zips: zips as Record<Market, string> });
}
