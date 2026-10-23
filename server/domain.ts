import type { Currency, Market, Observation, RawPage, Settings } from '../shared/types.ts';
import { isMarket, marketConfig, marketFromHost } from '../shared/markets.ts';
import { classifyPromotions, lightningSignal } from '../shared/promotions.ts';
import { bestEstimatedOffer } from '../shared/discounts.ts';
import { parseBsr } from '../shared/catalog.ts';

export function dayInShanghai(date: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date));
}
export function scheduleDue(now: string | Date, time: string, lastScheduledDay: string | null): boolean {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
  return dayInShanghai(now) !== lastScheduledDay && clock >= time;
}
export function priceScheduleSlot(now: string | Date, time: string, intervalHours: Settings['priceIntervalHours']): string | null {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
  const [hour, minute] = clock.split(':').map(Number);
  const [baseHour, baseMinute] = time.split(':').map(Number);
  const interval = intervalHours * 60;
  const phase = (baseHour * 60 + baseMinute) % interval;
  const current = hour * 60 + minute;
  if (current < phase) return null;
  const slot = phase + Math.floor((current - phase) / interval) * interval;
  return `${dayInShanghai(now)}T${String(Math.floor(slot / 60)).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
}
// Links carry their own marketplace; bare ASINs use the marketplace chosen in the add dialog.
function searchLinkAsins(token: string): { market: Market; asins: string[] } | null {
  try {
    const url = new URL(token); const market = marketFromHost(url.hostname);
    if (url.protocol !== 'https:' || !market || !/^\/s\/?$/.test(url.pathname)) return null;
    let rh = url.searchParams.get('rh') || '';
    for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(rh); i++) rh = decodeURIComponent(rh);
    const filter = rh.split(',').find(part => part.startsWith('p_78:'));
    const asins = filter ? [...new Set(filter.slice(5).split('|').filter(Boolean).map(a => a.toUpperCase()))] : [];
    return asins.length && asins.every(a => /^[A-Z0-9]{10}$/.test(a)) ? { market, asins } : null;
  } catch { return null; }
}
export function parseProductInput(input: string, defaultMarket: Market = 'US'): { asin: string; market: Market }[] {
  if (typeof input !== 'string' || input.length > 20000) throw new Error('请填写 ASIN 或 amazon.com / amazon.de / amazon.co.jp / amazon.com.mx 商品链接');
  if (!isMarket(defaultMarket)) throw new Error('请选择站点');
  const tokens = input.trim().split(/[\s,，;；]+/).filter(Boolean);
  if (!tokens.length) throw new Error('请至少填写一个 ASIN');
  const result = new Map<string, Market>();
  for (const token of tokens) {
    // Search links filtered to ASINs: /s?rh=p_78:|ASIN|ASIN (often URL-encoded twice).
    const listed = searchLinkAsins(token);
    if (listed) {
      for (const asin of listed.asins) { const existing = result.get(asin); if (existing && existing !== listed.market) throw new Error(`${asin} 同时填写了 ${marketConfig[existing].label}和${marketConfig[listed.market].label}，请分开添加`); result.set(asin, listed.market); }
      continue;
    }
    let item: { asin: string; market: Market } | null = null;
    if (/^[A-Z0-9]{10}$/i.test(token)) item = { asin: token.toUpperCase(), market: defaultMarket };
    else {
      try {
        const url = new URL(token);
        const market = marketFromHost(url.hostname);
        const match = url.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i);
        if (url.protocol === 'https:' && market && match) item = { asin: match[1].toUpperCase(), market };
      } catch { /* Return one consistent validation message. */ }
    }
    if (!item) throw new Error(`无法识别：${token.slice(0, 100)}。请填写 10 位 ASIN，或 amazon.com / amazon.de / amazon.co.jp / amazon.com.mx 商品链接。`);
    const existing = result.get(item.asin);
    if (existing && existing !== item.market) throw new Error(`${item.asin} 同时填写了 ${marketConfig[existing].label}和${marketConfig[item.market].label}，请分开添加`);
    result.set(item.asin, item.market);
  }
  return [...result].map(([asin, market]) => ({ asin, market }));
}
export { validateSettings } from './settings.ts';
export function failedObservation(asin: string, zip: string, error: string, status: Observation['status'] = 'failed', capturedAt = new Date().toISOString(), market: Market = 'US'): Observation {
  return { asin, market, zip, capturedAt, day: dayInShanghai(capturedAt), status, error, missing: ['price', 'activity', 'rating', 'ratingsCount'],
    priceCents: null, memberPriceCents: null, priceBasis: 'display', referencePriceCents: null, referencePriceLabel: null, strikethroughPresent: null, currency: null, couponText: '', estimatedPriceCents: null, dealText: '', codeText: '', checkoutText: '', promotionTypes: [], activity: 'unknown',
    rating: null, ratingsCount: null, ratingsApproximate: false, ratingsRaw: '', availability: '', raw: null, pointsText: '', pointsRate: null };
}
const currencyMarks: Record<Currency, RegExp> = { USD: /US\$|USD|\$/i, EUR: /EUR|€/i, JPY: /JPY|￥|¥|円/i, MXN: /MXN|MX\$|\$/i };
const foreignMarks: Record<Currency, RegExp> = { USD: /MX\$|MXN|€|EUR|￥|¥|JPY/i, EUR: /\$|USD|￥|¥|JPY|MXN/i, JPY: /\$|USD|€|EUR|MXN/i, MXN: /US\$|USD|€|EUR|￥|¥|JPY/i };
// True when a price text is in the marketplace's own currency (e.g. not "US$" on amazon.com.mx).
export function pageShowsMarketCurrency(text: string, market: Market): boolean {
  const { currency } = marketConfig[market];
  return currencyMarks[currency].test(text) && !foreignMarks[currency].test(text);
}
// The marketplace decides the currency: Mexican pages also write pesos as "$".
function readMoney(text: string, market: Market): { cents: number; currency: Currency } | null {
  const value = text.trim(); const { currency, fractionDigits } = marketConfig[market];
  if (!currencyMarks[currency].test(value) || foreignMarks[currency].test(value)) return null;
  const number = value.replace(/US\$|MX\$|USD|EUR|JPY|MXN|\$|€|￥|¥|円/gi, '').trim().match(/^[\d.,]+/);
  if (!number) return null;
  const raw = number[0];
  if (fractionDigits === 0) {
    if (!/^(?:\d{1,3}(?:,\d{3})*|\d+)$/.test(raw)) return null;
    return { cents: Number(raw.replace(/,/g, '')) * 100, currency };
  }
  const decimal = raw.lastIndexOf('.') > raw.lastIndexOf(',') ? '.' : ',';
  const separator = raw.lastIndexOf(decimal);
  const decimalLength = separator < 0 ? 0 : raw.length - separator - 1;
  const amount = decimalLength > 0 && decimalLength <= 2
    ? Number(raw.slice(0, separator).replace(/[.,]/g, '') + '.' + raw.slice(separator + 1))
    : Number(raw.replace(/[.,]/g, ''));
  return Number.isFinite(amount) ? { cents: Math.round(amount * 100), currency } : null;
}
export function parseObservation(asin: string, zip: string, raw: RawPage, capturedAt = new Date().toISOString(), market: Market = 'US'): Observation {
  const result = failedObservation(asin, zip, '', 'failed', capturedAt, market);
  result.raw = raw;
  const reject = (message: string, status: Observation['status']) => { result.error = message; result.status = status; return result; };
  if (raw.blocked) return reject('页面出现验证码或访问验证，未取得商品数据', 'blocked');
  if (!raw.productLoaded) return reject('商品页未完整加载或页面不存在', 'failed');
  let host = '';
  try { host = new URL(raw.url).hostname; } catch { /* Rejected below. */ }
  if (marketFromHost(host) !== market) return reject('站点不符，未记录商品数据', 'mismatch');
  if (raw.selectedAsin !== asin) return reject(`商品变体不符：期望 ${asin}，实际 ${raw.selectedAsin || '无法验证'}`, 'mismatch');
  if (!new RegExp(`\\b${zip}\\b`).test(raw.locationText)) return reject(`配送邮编未验证为 ${zip}`, 'mismatch');
  if (raw.signedIn) return reject('采集浏览器已登录，请退出账号以保持普通买家口径', 'mismatch');
  const price = readMoney(raw.priceText, market);
  if (raw.priceText.trim() && !price) return reject(market === 'DE' ? '德国站页面未显示欧元主报价，请检查页面币种设置' : market === 'US' ? '主报价币种或格式无法确认为美元' : `${marketConfig[market].label}主报价币种或格式无法确认为 ${marketConfig[market].currency}`, 'mismatch');
  result.priceCents = price?.cents ?? null;
  result.currency = price?.currency ?? null;
  result.priceBasis = raw.priceBasis || 'display';
  const member = readMoney(raw.memberPriceText || '', market);
  result.memberPriceCents = member && (!price || member.currency === price.currency) ? member.cents : null;
  result.strikethroughPresent = raw.strikethroughPresent ?? null;
  const reference = raw.strikethroughPresent === false ? null : readMoney(raw.referencePriceText || '', market);
  result.referencePriceCents = reference && (!price || reference.currency === price.currency) ? reference.cents : null;
  result.referencePriceLabel = result.referencePriceCents !== null ? raw.referencePriceLabel || null : null;
  const rating = raw.ratingText.match(/([0-5](?:[.,]\d+)?)\s+(?:out of|von|de)\s*5/i) || raw.ratingText.match(/5つ星のうち\s*([0-5](?:\.\d+)?)/);
  result.rating = rating ? Number(rating[1].replace(',', '.')) : null;
  const count = raw.countText.trim().match(/^\(?\s*([\d.,]+)\s*([km]|Tsd\.?|Mio\.?)?(?:\s|\)|$)/i);
  result.ratingsRaw = raw.countText;
  result.ratingsApproximate = Boolean(count?.[2]);
  const countNumber = count?.[2] ? Number(count[1].replace(',', '.')) : count ? Number(count[1].replace(/[.,]/g, '')) : null;
  result.ratingsCount = countNumber == null || !Number.isFinite(countNumber) ? null : Math.round(countNumber * (/^(k|tsd)/i.test(count?.[2] || '') ? 1000 : /^(m|mio)/i.test(count?.[2] || '') ? 1000000 : 1));
  const coupons = [...new Set(raw.couponTexts.map(s => s.trim()).filter(Boolean))];
  const deals = [...new Set(raw.dealTexts.map(s => s.trim()).filter(Boolean))];
  const codes = [...new Set((raw.codeTexts || []).map(s => s.trim()).filter(Boolean))];
  const checkouts = [...new Set((raw.checkoutTexts || []).map(s => s.trim()).filter(Boolean))];
  const gifts = [...new Set((raw.giftTexts || []).map(s => s.trim()).filter(Boolean))];
  result.couponText = coupons.join(' · ');
  result.dealText = deals.join(' · ');
  result.codeText = codes.join(' · ');
  result.checkoutText = checkouts.join(' · ');
  result.giftText = gifts.join(' · ');
  const signals = [...new Set((raw.dealSignals || []).filter(t => lightningSignal.test(t)))];
  result.dealSignalText = signals.join(' · ');
  result.promotionTypes = classifyPromotions(deals, coupons, codes, result.memberPriceCents != null, checkouts, signals, gifts);
  result.activity = result.promotionTypes.length ? 'active' : raw.promotionRegionLoaded ? 'none' : 'unknown';
  const estimate = bestEstimatedOffer(result);
  result.estimatedPriceCents = estimate?.cents ?? null;
  result.estimatedPriceSource = estimate?.source ?? null;
  result.availability = raw.availabilityText;
  result.pointsText = (raw.pointsText || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const pointsRate = result.pointsText.match(/\((\d+(?:\.\d+)?)\s*%\)/);
  result.pointsRate = pointsRate ? Number(pointsRate[1]) : null;
  result.bsrText = (raw.bsrText || '').trim().replace(/\s+/g, ' ').slice(0, 600);
  result.bsrRanks = parseBsr(result.bsrText);
  result.missing = [];
  if (result.priceCents === null) result.missing.push('price');
  if (result.activity === 'unknown') result.missing.push('activity');
  if (result.rating === null) result.missing.push('rating');
  if (result.ratingsCount === null) result.missing.push('ratingsCount');
  result.status = result.missing.length ? 'partial' : 'complete';
  result.error = null;
  return result;
}
