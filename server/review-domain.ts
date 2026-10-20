import { dayInShanghai } from './domain.ts';
import type { ReviewEntry, ReviewFilters, ReviewLinkStatus, ReviewSummary } from '../shared/reviews.ts';
import type { ReviewMarket } from '../shared/reviews.ts';

// The latest review time already reached today (Beijing), as a slot id like 2026-10-16T08:00.
export function reviewSlot(now: Date, times: string[]): string | null {
  const day = dayInShanghai(now);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const reached = [...times].sort().filter(t => t <= clock).pop();
  return reached ? `${day}T${reached}` : null;
}
export const reviewHost = (market: ReviewMarket) => market === 'DE' ? 'www.amazon.de' : 'www.amazon.com';
export const reviewUrl = (asin: string, page = 1, market: ReviewMarket = 'US') => `https://${reviewHost(market)}/product-reviews/${asin}?sortBy=recent&reviewerType=all_reviews&filterByStar=all_stars&mediaType=all_contents&formatType=current_format&pageNumber=${page}`;
export function exactReviewCount(raw: string, type: 'ratings' | 'reviews'): number | null {
  const match = raw.trim().match(type === 'ratings'
    ? /^([\d.,]+)\s+(?:(?:global|globale|weltweite)\s+)?(?:ratings?|Bewertung(?:en)?|Sternebewertung(?:en)?)\b/i
    : /^([\d.,]+)\s+(?:(?:matching|passende)\s+)?(?:(?:customer|Kunden)\s*)?(?:reviews?|Rezensionen?)\b/i);
  if (!match || !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/.test(match[1])) return null;
  const value = Number(match[1].replace(/[,.]/g, ''));
  return Number.isSafeInteger(value) ? value : null;
}
export function reviewStars(raw: string): number | null {
  const match = raw.match(/([1-5](?:[.,]\d+)?)\s*(?:out of\s*5|von\s*5\s*Sternen?)\b/i);
  const value = match ? Number(match[1].replace(',', '.')) : NaN;
  return Number.isFinite(value) && value >= 1 && value <= 5 ? value : null;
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
export const fullReviewLimit = 200;
export const reviewMode = (writtenTotal: number | null | undefined) => writtenTotal != null && writtenTotal > fullReviewLimit ? 'incremental' as const : 'full' as const;
export function incrementalDone(loadedIds: string[], known: Map<string, string>) {
  if (loadedIds.length >= 200) return true;
  return known.size ? loadedIds.some(id => known.has(id)) : loadedIds.length >= 50;
}
// What a review says; a different signature means it was edited.
export const reviewSignature = (e: { rating: number | null; title: string; body: string }) => `${e.rating ?? ''}|${e.title.trim()}|${e.body.trim()}`;
export function reviewKind(badges: string, body: string, title: string): ReviewEntry['kind'] {
  if (/Amazon Vine Customer Review of Free Product|(?:Amazon\s+)?Vine Kundenrezension eines kostenlosen Produkts/i.test(badges)) return 'VINE';
  if (/\bVerified Purchase\b|Verifizierter Kauf/i.test(badges)) return 'VP';
  return body.trim() || title.trim() ? 'DIRECT' : 'UNKNOWN';
}
export function reviewDate(raw: string): string | null {
  const match = raw.match(/\bon\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})\b/);
  if (match) {
    const value = new Date(`${match[1]} 12:00:00 UTC`);
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const german = raw.match(/(?:Rezension aus\s+.+?\s+vom|Bewertet in\s+.+?\s+am)\s+(\d{1,2})\.\s*([\p{L}]+)\s+(\d{4})/iu)
    || raw.match(/(?:Rezension aus\s+.+?\s+vom|Bewertet in\s+.+?\s+am)\s+(\d{1,2})\s+([\p{L}]+)\s+(\d{4})/iu);
  if (!german) return null;
  const months: Record<string, number> = { januar: 1, februar: 2, märz: 3, maerz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
  const month = months[german[2].toLowerCase()];
  const year = Number(german[3]); const day = Number(german[1]);
  if (!month) return null;
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day ? value.toISOString().slice(0, 10) : null;
}
export function safeReviewImage(file: string) { return /^\d{4}-\d{2}-\d{2}\/[A-Z0-9]{10}-[a-f0-9-]{36}\.png$/.test(file); }
