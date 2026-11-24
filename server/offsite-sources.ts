import { collectSlickdeals, slickdealsSource } from './offsite-slickdeals.ts';
import { load } from 'cheerio';
import { postIdentity, postPlatform, type OffsiteInput } from '../shared/offsite.ts';

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const hasBrand = (text: string, brand: string) => new RegExp('(?:^|[^\\p{L}\\p{N}])' + brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'iu').test(text);
const plain = (html: string) => clean(load(html).text());
const absolute = (value: string) => { try { postIdentity(value); return true; } catch { return false; } };
const promotion = /\b(?:deal|discount|coupon|sale|save|off|checkout|oferta|descuento|gutschein|rabatt|drops to|only|shipped)\b|[$€£]\s*\d/i;

function date(raw: string) {
  if (!raw || !/(?:Z|UTC|GMT|[+-]\d\d:?\d\d)\b/i.test(raw)) return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

// Use an offer phrase or an unambiguous title. A voucher value, old price or
// shipping charge mentioned elsewhere in the text is not a product price.
export function offerPrice(text: string, defaultCurrency?: string) {
  const money = /(?:(?:USD|US|CAD|CA|MXN|MX|COP)\s*)?[$€£]\s*\d[\d,]*(?:\.(?:\d{1,2}|xx))?/gi;
  const matches = [...text.matchAll(money)];
  for (const m of matches) {
    const before = text.slice(0, m.index).toLowerCase();
    const after = text.slice(m.index + m[0].length);
    if (/(?:reg(?:ular)?\.?|was|save|coupon|cupón|shipping|original(?: price)?|list price|from)\s*[:(]?\s*$/i.test(before)
      || /^\s*(?:off\b|coupon\b|descuento\b|shipping\b|gift card\b|[-–]\s*[$€£\d])/i.test(after)) continue;
    if (matches.length > 1 && !/(?:only|just|for|drops to|price(?: is| of)?|por solo|ahora)\s*[:✨]*\s*$/i.test(before)) continue;
    const priceText = m[0].trim();
    const currency = /^(?:US\$|USD)/i.test(priceText) ? 'USD' : /^(?:CA\$|CAD)/i.test(priceText) ? 'CAD'
      : /^MX/i.test(priceText) ? 'MXN' : /^COP/i.test(priceText) ? 'COP' : priceText.startsWith('€') ? 'EUR'
      : priceText.startsWith('£') ? 'GBP' : defaultCurrency;
    // Source feeds configured here use English/Colombian conventions. Other formats stay textual.
    const digits = priceText.replace(/^[^\d]+/, '');
    const amount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(digits) ? Number(digits.replaceAll(',', '')) : undefined;
    return { priceText, currency, amount };
  }
  return {};
}
function coupon(text: string) {
  const code = text.match(/\b(?:code|código)\s*[:：]?\s*[`"']?([a-z0-9]{5,20})\b/i)?.[1];
  return code && (code === code.toUpperCase() || /\d/.test(code)) ? code.toUpperCase() : undefined;
}

export function readTelegram(body: string, brand: string): OffsiteInput[] {
  const $ = load(body);
  if (!$('.tgme_channel_info, .tgme_channel_info_header, .tgme_channel_history').length) throw new Error('未取得公开频道页面');
  const rows: OffsiteInput[] = [];
  $('.tgme_widget_message[data-post]').each((_, el) => {
    const message = $(el).find('.tgme_widget_message_text').first().clone();
    message.find('br').replaceWith(' ');
    const text = clean(message.text());
    const id = $(el).attr('data-post') || '';
    if (!/^DescuentosTech\/\d+$/i.test(id) || !hasBrand(text, brand) || !promotion.test(text)) return;
    const lines = text.split(/(?:🏷️?|¿Viste|👉|🛒)/u);
    const title = lines.find(line => hasBrand(line, brand))?.trim() || text;
    const views = $(el).find('.tgme_widget_message_views').first().text().trim();
    const merchants = message.find('a[href]').map((_,link) => $(link).attr('href')).get()
      .filter(link => /^https?:\/\/(?:www\.)?amazon\.[a-z.]+\/(?:dp|gp\/product)\/[A-Z0-9]{10}\b/i.test(link))
      .map(link => link.split(/[?#]/)[0]);
    const evidence = [text.slice(0,1200), ...new Set(merchants)].join(' ');
    rows.push({ url: 'https://t.me/' + id, platform: 'Telegram', title: title.slice(0, 200), evidence, views: /^\d[\d,.]*(?:[KM])?$/i.test(views) ? views : undefined,
      publishedAt: date($(el).find('a.tgme_widget_message_date time').attr('datetime') || ''),
      code: coupon(text), ...offerPrice(lines[0]), discovery: 'Telegram · DescuentosTech' });
  });
  return rows;
}

export function readFeed(body: string, brand: string, source: string, publisher?: string, usd = false): OffsiteInput[] {
  const $ = load(body, { xml: true });
  if (!$('rss > channel').length) throw new Error('来源未返回可读 RSS');
  const rows: OffsiteInput[] = [];
  $('channel > item').each((_, el) => {
    const child = (name: string) => $(el).children(name).first().text();
    const title = plain(child('title'));
    const description = plain(child('description'));
    const link = child('link').trim();
    if (!absolute(link)) return;
    const host = new URL(link).hostname;
    if (/(^|\.)amazon\.[a-z.]+$/i.test(host) || (source === 'Bing · Facebook' && !/(^|\.)facebook\.com$/i.test(host))) return;
    const text = title + ' ' + description;
    if (!hasBrand(text + ' ' + new URL(link).pathname.replace(/[-_/]/g, ' '), brand) || !promotion.test(text)) return;
    const platform = publisher || child('source').trim() || postPlatform(link);
    // US deal blogs often round the headline; the opening offer sentence has the advertised cents.
    const lead = description.split(/(?:Shipping is|Continue reading|Check out all)/i)[0];
    const bodyPrice = publisher && hasBrand(lead, brand) && /(?:for (?:just|only)|final price|drops to)\s*[$€£]/i.test(lead)
      ? offerPrice(lead, usd ? 'USD' : undefined) : {};
    const price = 'priceText' in bodyPrice ? bodyPrice : offerPrice(title, usd ? 'USD' : undefined);
    rows.push({ url: link, title, platform, evidence: clean(description || title).slice(0, 850),
      publishedAt: source.startsWith('Bing') ? undefined : date(child('pubDate')), code: coupon(description), ...price, discovery: source });
  });
  return rows;
}

async function download(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, headers: { 'User-Agent': 'Xingtu-Promotion-Monitor/1.0', Accept: 'application/rss+xml, application/xml, text/html' } });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('来源返回 HTTP ' + response.status); }
  const reader = response.body.getReader();
  let bytes = 0;
  const blocks: Uint8Array[] = [];
  for (;;) {
    const item = await reader.read();
    if (item.done) break;
    bytes += item.value.byteLength;
    if (bytes > 3_000_000) { await reader.cancel(); throw new Error('来源响应超过大小限制'); }
    blocks.push(item.value);
  }
  return Buffer.concat(blocks).toString('utf8');
}
export interface OffsiteSource { name: string; timeoutMs?: number; collect(brand: string, signal: AbortSignal, resume?: boolean): Promise<OffsiteInput[]> }
function rss(name: string, makeUrl: (brand: string) => string, publisher?: string, usd = false): OffsiteSource {
  return { name, async collect(brand, signal) { return readFeed(await download(makeUrl(brand), signal), brand, name, publisher, usd); } };
}
const wpFeed = (host: string, name: string) => rss(name, b => 'https://' + host + '/?feed=rss2&s=' + encodeURIComponent(b), name, true);
const bing = (brand: string, site = '') => 'https://www.bing.com/search?format=rss&setlang=en-US&mkt=en-US&q=' + encodeURIComponent(site + '"' + brand + '" (deal OR coupon OR "promo code")');
export const offsiteSources: OffsiteSource[] = [
  { name: slickdealsSource, timeoutMs: 80_000, collect: collectSlickdeals },
  { name: 'Telegram · DescuentosTech', async collect(brand, signal) {
    return readTelegram(await download('https://t.me/s/DescuentosTech?q=' + encodeURIComponent(brand), signal), brand);
  } },
  wpFeed('thefreebieguy.com', 'The Freebie Guy'), wpFeed('hip2save.com', 'Hip2Save'), wpFeed('9to5toys.com', '9to5Toys'),
  rss('Google News', b => 'https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=' + encodeURIComponent('"' + b + '" (deal OR coupon OR discount OR sale)')),
  rss('Bing · 公开网页', b => bing(b)), rss('Bing · Facebook', b => bing(b, 'site:facebook.com ')),
];
