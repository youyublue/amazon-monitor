import { createHash } from 'node:crypto';
import { dayInShanghai } from './domain.ts';
import type { ReviewEntry, ReviewFilters, ReviewLinkStatus, ReviewSummary } from '../shared/reviews.ts';
import type { ReviewMarket } from '../shared/reviews.ts';
import { marketConfig } from '../shared/markets.ts';

// The latest review time already reached today (Beijing), as a slot id like 2026-10-16T08:00.
export function reviewSlot(now: Date, times: string[]): string | null {
  const day = dayInShanghai(now);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const reached = [...times].sort().filter(t => t <= clock).pop();
  return reached ? `${day}T${reached}` : null;
}
export const reviewHost = (market: ReviewMarket) => marketConfig[market].host;
export const reviewUrl = (asin: string, page = 1, market: ReviewMarket = 'US') => `https://${reviewHost(market)}/product-reviews/${asin}?sortBy=recent&reviewerType=all_reviews&filterByStar=all_stars&mediaType=all_contents&formatType=current_format&pageNumber=${page}`;
// Exact counts only ("3,604 global ratings", "3.646 globale Bewertungen", "3,604 件のグローバル評価",
// "2,023 calificaciones globales"); rounded forms such as "1.8K" or "3.6万" stay unknown.
export function exactReviewCount(raw: string, type: 'ratings' | 'reviews'): number | null {
  const trimmed = raw.trim();
  const match = trimmed.match(type === 'ratings'
    ? /^([\d.,]+)\s*(?:(?:(?:global|globale|weltweite)\s+)?(?:ratings?|Bewertung(?:en)?|Sternebewertung(?:en)?)\b|件?の?グローバル(?:評価|レーティング)|calificaci(?:ón|ones)\s+global(?:es)?\b)/i
    : /^([\d.,]+)\s*(?:(?:(?:matching|passende)\s+)?(?:(?:customer|Kunden)\s*)?(?:reviews?|Rezensionen?)\b|件?の?(?:一致する)?カスタマーレビュー|(?:coincidencias\s+de\s+)?(?:opiniones|reseñas)\s+de\s+clientes\b)/i)
    || (type === 'ratings' ? trimmed.match(/(?:^|[、,\s])([\d.,]+)\s*件の(?:グローバル)?(?:評価|レーティング)(?:$|\s)/)
      || trimmed.match(/(?:out of\s*5(?:\s*stars?)?|von\s*5\s*Sternen?|de\s*5(?:\s*estrellas?)?)[,，、\s]+([\d.,]+)\s*(?:(?:(?:global|globale|weltweite)\s+)?(?:ratings?|Bewertung(?:en)?|Sternebewertung(?:en)?|calificaci(?:ón|ones)(?:\s+global(?:es)?)?)\b)/i) : null);
  if (!match || !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/.test(match[1])) return null;
  const value = Number(match[1].replace(/[,.]/g, ''));
  return Number.isSafeInteger(value) ? value : null;
}
// "4.5 out of 5 stars", "4,5 von 5 Sternen", "5つ星のうち4.0", "5つ星の中3.8つ", "星5つ中4つ", "4.1/5", "3.0 de 5 estrellas".
export function reviewStars(raw: string): number | null {
  const match = raw.match(/([1-5](?:[.,]\d+)?)\s*(?:out of\s*5|von\s*5\s*Sternen?|de\s*5\b|\/\s*5\b)/i)
    || raw.match(/(?:5つ星のうち|5つ星の中|星5つ中|5つのうち)\s*([1-5](?:[.,]\d+)?)/);
  const value = match ? Number(match[1].replace(',', '.')) : NaN;
  return Number.isFinite(value) && value >= 1 && value <= 5 ? value : null;
}
// Share of each star level from the histogram's labels: "5 stars represent 71%", "4 Sterne … 12 %",
// "レビューの50％に星5つが付いています", "星5つは、レーティングの45%を表します", "El 67% de las reseñas tienen 5 estrellas", "66 Prozent der Bewertungen haben 5 Sterne".
export function starShares(labels: string[]): Record<string, number | null> {
  const stars: Record<string, number | null> = { '5': null, '4': null, '3': null, '2': null, '1': null };
  for (const label of labels) {
    const text = label.replace(/％/g, '%');
    const starFirst = text.match(/(?:([1-5])\s*(?:stars?|Sterne?)\b|星\s*([1-5])\s*つ)[^%]{0,120}?(\d+(?:[.,]\d+)?)\s*%/i);
    const shareFirst = text.match(/(\d+(?:[.,]\d+)?)\s*(?:%|Prozent\b|percent\b)[^%]{0,60}?(?:星\s*([1-5])\s*つ|\b([1-5])\s*(?:estrellas?|Sterne?|stars?)\b)/i);
    const star = starFirst?.[1] ?? starFirst?.[2] ?? shareFirst?.[2] ?? shareFirst?.[3]; const share = starFirst?.[3] ?? shareFirst?.[1];
    const value = share === undefined ? NaN : Number(share.replace(',', '.'));
    if (star && Number.isFinite(value) && value <= 100) stars[star] = value;
  }
  return stars;
}
export function allReviewFilters(filters: ReviewFilters) {
  return filters.sort === 'recent' && filters.reviewer === 'all_reviews' && filters.star === 'all_stars' && filters.media === 'all_contents' && (!filters.format || filters.format === 'current_format');
}
// Amazon shows family-wide ratings even when the list is filtered to the current variant,
// so rating-only counts compare family ratings with the family's written reviews.
export function ratingOnlyEstimate(summary: Pick<ReviewSummary, 'ratingsTotal' | 'writtenTotal' | 'filtersVerified'> & Partial<Pick<ReviewSummary, 'filters' | 'familyWrittenTotal'>>) {
  const { ratingsTotal, filtersVerified } = summary;
  const writtenTotal = summary.filters?.format === 'current_format' ? summary.familyWrittenTotal ?? null : summary.writtenTotal;
  return filtersVerified && ratingsTotal != null && writtenTotal != null && ratingsTotal >= writtenTotal ? ratingsTotal - writtenTotal : null;
}
// Amazon replaced review pagination with a "Show 10 more reviews" button: keep clicking until it
// is gone, or until two clicks in a row add nothing (never loop forever on a stuck button).
export async function expandAllReviews(page: { count(): Promise<number>; click(): Promise<boolean>; pause(): Promise<void> }, maxClicks = 100): Promise<number> {
  let current = await page.count(); let stale = 0;
  for (let i = 0; i < maxClicks && stale < 2; i++) {
    if (!(await page.click())) break;
    await page.pause();
    const next = await page.count();
    stale = next > current ? 0 : stale + 1; current = Math.max(current, next);
  }
  return current;
}
// A review's own link is the proof of removal: Amazon answers 404 with its "Dogs of Amazon" page.
export function reviewLinkStatus(page: { httpStatus: number | null; hasReview: boolean; login: boolean; captcha: boolean; notFound: boolean }): ReviewLinkStatus {
  if (page.captcha) return 'captcha';
  if (page.login) return 'login';
  if (page.hasReview) return 'live';
  return page.httpStatus === 404 || page.notFound ? 'gone' : 'unknown';
}
// Products with many reviews are followed incrementally: each run reads the newest reviews only,
// down to ones already known (the first run keeps the newest 50), instead of the whole history.
export const fullReviewLimit = 100;
export const reviewMode = (writtenTotal: number | null | undefined) => writtenTotal != null && writtenTotal > fullReviewLimit ? 'incremental' as const : 'full' as const;
export const isReviewLimitError = (message: string) => /未能核对评论筛选/.test(message);
export const reviewSlotStartMs = (slot: string) => Date.parse(`${slot}:00+08:00`);
// Deterministic per-slot/market jitter (2–15 minutes) so scheduled slots don't all fire on the exact minute.
export function reviewSlotJitterMs(slot: string, market: ReviewMarket, gapMinutes: number): number {
  if (gapMinutes <= 0) return 0;
  const hash = createHash('sha256').update(`${slot}:${market}`).digest().readUInt32BE(0);
  return 120000 + (hash % 780001);
}
export const reviewSlotOrderKey = (slot: string, asin: string) => createHash('sha256').update(`${slot}:${asin}`).digest('hex');
export const addBeijingDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
export function incrementalDone(loadedIds: string[], known: Map<string, string>) {
  if (loadedIds.length >= 200) return true;
  return known.size ? loadedIds.some(id => known.has(id)) : loadedIds.length >= 50;
}
// What a review says; a different signature means it was edited.
export const reviewSignature = (e: { rating: number | null; title: string; body: string }) => `${e.rating ?? ''}|${e.title.trim()}|${e.body.trim()}`;
export const verifiedPurchase = (badges: string) => /\bVerified Purchase\b|Verifizierter Kauf|Amazonで購入|Compra verificada/i.test(badges);
export function reviewKind(badges: string, body: string, title: string): ReviewEntry['kind'] {
  if (/Amazon Vine Customer Review of Free Product|(?:Amazon\s+)?Vine Kundenrezension eines kostenlosen Produkts|Vine\s*メンバー|Vine\s*先取り|Rese[ñn]a de cliente de Amazon Vine/i.test(badges)) return 'VINE';
  if (verifiedPurchase(badges)) return 'VP';
  return body.trim() || title.trim() ? 'DIRECT' : 'UNKNOWN';
}
const calendarDay = (year: number, month: number, day: number) => {
  const value = new Date(Date.UTC(year, month - 1, day));
  return month && value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day ? value.toISOString().slice(0, 10) : null;
};
const germanMonths: Record<string, number> = { januar: 1, februar: 2, märz: 3, maerz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
const spanishMonths: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
// "Reviewed in the United States on May 3, 2025", "Bewertet in Deutschland am 9. Juni 2025",
// "2026年10月14日に日本でレビュー済み", "Comentado en México el 15 de octubre de 2026".
const englishMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function reviewDate(raw: string): string | null {
  const match = raw.match(/\bon\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})\b/);
  if (match) {
    const value = new Date(`${match[1]} 12:00:00 UTC`);
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const english = raw.match(/\bon\s+(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})\b/);
  if (english) return calendarDay(Number(english[3]), englishMonths.indexOf(english[2].toLowerCase()) + 1, Number(english[1]));
  const german = raw.match(/(?:Rezension aus\s+.+?\s+vom|Bewertet in\s+.+?\s+am)\s+(\d{1,2})\.?\s*([\p{L}]+)\s+(\d{4})/iu);
  if (german) return calendarDay(Number(german[3]), germanMonths[german[2].toLowerCase()] ?? 0, Number(german[1]));
  const japanese = raw.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (japanese) return calendarDay(Number(japanese[1]), Number(japanese[2]), Number(japanese[3]));
  const spanish = raw.match(/\bel\s+(\d{1,2})\s+de\s+([\p{L}]+)\s+de\s+(\d{4})/iu);
  if (spanish) return calendarDay(Number(spanish[3]), spanishMonths[spanish[2].toLowerCase()] ?? 0, Number(spanish[1]));
  return null;
}
export function safeReviewImage(file: string) { return /^\d{4}-\d{2}-\d{2}\/[A-Z0-9]{10}-[a-f0-9-]{36}\.png$/.test(file); }
