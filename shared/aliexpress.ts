// Temporarily pause storefront price monitoring while keeping its saved history.
export const aliStorefrontMonitoringEnabled = false;

// AliExpress regional storefronts. Each site is read in its own currency, as a shopper there sees it;
// the aep_usuc_f cookie fixes site, currency and English text before the page loads.
export const aliSites = {
  pl: { label: '波兰', host: 'pl.aliexpress.com', currency: 'PLN', symbol: 'zł', cookie: 'site=pol&c_tp=PLN&region=PL&b_locale=en_US' },
} as const;
export type AliSite = keyof typeof aliSites;
export const isAliSite = (value: unknown): value is AliSite => typeof value === 'string' && Object.hasOwn(aliSites, value);
export const aliUrl = (site: AliSite, itemId: string) => `https://${aliSites[site].host}/item/${itemId}.html`;

export interface AliCoupon { off: number; min: number; text: string }
// What one visit of a product page gave.
export interface AliPage { status: 'ok' | 'verification' | 'unavailable'; title: string; image: string; currency: string; price: number | null; lowest30: number | null; coupons: AliCoupon[]; coupon: AliCoupon | null; finalPrice: number | null }
export interface AliRaw { url: string; title: string; image: string; lines: string[] }

export interface AliProduct { id: number; site: AliSite; itemId: string; model: string; title: string; image: string; active: boolean; createdAt: string }
export interface AliObservation extends AliPage { id: number; productId: number; at: string; message: string; shot: string | null }
export interface AliRunState { status: 'idle' | 'running' | 'verification'; message: string; done: number; total: number; startedAt: string | null; finishedAt: string | null }

export function parseAliLinks(input: string): { site: AliSite; itemId: string }[] {
  const found: { site: AliSite; itemId: string }[] = [];
  for (const token of String(input || '').split(/\s+/).filter(Boolean)) {
    const match = token.match(/^https?:\/\/([a-z]+)\.aliexpress\.[a-z.]+\/item\/(\d{6,20})\.html/i);
    if (!match) continue;
    const site = match[1].toLowerCase();
    if (!isAliSite(site)) throw new Error(`暂不支持 ${match[1]} 站点，目前只接入：${Object.values(aliSites).map(s => s.host).join('、')}`);
    if (!found.some(f => f.site === site && f.itemId === match[2])) found.push({ site, itemId: match[2] });
  }
  if (!found.length) throw new Error('请粘贴速卖通商品链接，例如 https://pl.aliexpress.com/item/1005011812252622.html');
  return found;
}

// "378,59zł", "1 234,50 zł" -> number; null when the text has no amount in this currency.
export function parseMoney(text: string, currency: string): number | null {
  const symbol = Object.values(aliSites).find(s => s.currency === currency)?.symbol;
  if (!symbol) return null;
  const match = String(text).match(new RegExp(`(\\d{1,3}(?:[ \\u00a0.]\\d{3})*(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)\\s*${symbol}`, 'i'));
  if (!match) return null;
  const value = Number(match[1].replace(/[  .]/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

// Threshold coupons: "65,00zł off on 365,00zł".
export function parseCoupons(lines: string[], currency: string): AliCoupon[] {
  const coupons: AliCoupon[] = [];
  for (const line of lines) {
    const [offText, minText] = line.split(/\boff on\b|\boff orders over\b/i);
    if (minText === undefined) continue;
    const off = parseMoney(offText, currency); const min = parseMoney(minText, currency);
    if (off != null && min != null) coupons.push({ off, min, text: line.trim() });
  }
  return coupons;
}

// The largest coupon whose threshold the price reaches; coupons are not stacked.
export function bestCoupon(price: number, coupons: AliCoupon[]): AliCoupon | null {
  return coupons.filter(c => price >= c.min).sort((a, b) => b.off - a.off)[0] ?? null;
}

const notPrice = /save|lowest|off on|off orders|with no interest|x \d|shipping|delivery/i;
const round = (n: number) => Math.round(n * 100) / 100;
export function parseAliPage(raw: AliRaw, site: AliSite): AliPage {
  const { currency } = aliSites[site];
  const title = raw.title.replace(/\s*-\s*AliExpress\s*\d*\s*$/i, '').trim();
  const empty: AliPage = { status: 'unavailable', title, image: raw.image, currency, price: null, lowest30: null, coupons: [], coupon: null, finalPrice: null };
  if (/\/_+tmd_+\/punish/.test(raw.url) || /验证码拦截|captcha/i.test(raw.title) || raw.lines.some(l => /slide to verify|滑动验证/i.test(l))) return { ...empty, status: 'verification', title: '' };
  const priceLine = raw.lines.find(l => !notPrice.test(l) && parseMoney(l, currency) != null);
  const price = priceLine ? parseMoney(priceLine, currency) : null;
  if (price == null) return empty;
  const lowestLine = raw.lines.find(l => /30-day lowest/i.test(l));
  const coupons = parseCoupons(raw.lines, currency);
  const coupon = bestCoupon(price, coupons);
  return { ...empty, status: 'ok', price, lowest30: lowestLine ? parseMoney(lowestLine, currency) : null, coupons, coupon, finalPrice: round(price - (coupon?.off ?? 0)) };
}
