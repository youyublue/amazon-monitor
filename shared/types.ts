import type { Permissions, Role } from './roles.ts';
import type { BsrRank } from './catalog.ts';
export type Activity = 'active' | 'none' | 'unknown';
export type PromotionType = 'BD' | 'LD' | 'LIMITED_DEAL' | 'PROMOTION' | 'PRIME_DISCOUNT' | 'COUPON' | 'CODE' | 'CHECKOUT' | 'GIFT' | 'UNCLASSIFIED';
export type Market = 'US' | 'DE' | 'JP' | 'MX';
export type Currency = 'USD' | 'EUR' | 'JPY' | 'MXN';
export type ObservationStatus = 'complete' | 'partial' | 'failed' | 'blocked' | 'mismatch';
export interface OcrLine { text: string; confidence: number; x: number; y: number; width: number; height: number }
export interface Evidence { image: string; ocr: OcrLine[]; warning: string | null; sources: Record<string, 'dom' | 'ocr' | 'manual'> }
export interface RawPage {
  url: string; selectedAsin: string | null; title: string; image: string | null;
  locationText: string; priceText: string; memberPriceText?: string; priceBasis?: 'regular' | 'display'; referencePriceText?: string; referencePriceLabel?: string; strikethroughPresent?: boolean | null; ratingText: string; countText: string; bylineText?: string; bsrText?: string; pointsText?: string;
  couponTexts: string[]; dealTexts: string[]; dealSignals?: string[]; codeTexts?: string[]; checkoutTexts?: string[]; giftTexts?: string[]; availabilityText: string;
  productLoaded: boolean; promotionRegionLoaded: boolean; blocked: boolean; signedIn: boolean;
}
export interface Observation {
  id?: number; runId?: number; asin: string; market: Market; day: string; capturedAt: string; zip: string;
  status: ObservationStatus; error: string | null; missing: string[];
  priceCents: number | null; memberPriceCents: number | null; priceBasis: 'regular' | 'display'; referencePriceCents?: number | null; referencePriceLabel?: string | null; strikethroughPresent?: boolean | null; currency: Currency | null; couponText: string;
  estimatedPriceCents: number | null; estimatedPriceSource?: 'coupon' | 'code' | 'checkout' | null; dealText: string; dealSignalText?: string; codeText?: string; checkoutText?: string; giftText?: string; promotionTypes?: PromotionType[]; activity: Activity;
  rating: number | null; ratingsCount: number | null; ratingsApproximate: boolean; ratingsRaw: string;
  availability: string; raw: RawPage | null; evidence?: Evidence;
  bsrText?: string; bsrRanks?: BsrRank[]; pointsText?: string; pointsRate?: number | null;
  correctionOf?: number; correctionNote?: string;
}
export interface Product {
  asin: string; market: Market; title: string; image: string | null; active: boolean; removed: boolean; createdAt: string; note: string;
  brand: string; brandSource: 'auto' | 'manual' | '';
  // '' is the main catalogue (split into own / competitor); any other name is a separate table.
  productGroup?: string;
}
export interface Settings { zip: string; deZip: string; zips: Record<Market, string>; reviewTimes: string[]; time: string; priceIntervalHours: 1 | 2 | 4 | 24; enabled: boolean; silent: boolean; timezone: 'Asia/Shanghai';
  // Marketplaces whose price pages are read in the ego browser, in the named ego profile.
  egoMarkets?: Market[]; egoProfile?: string;
  // Review marketplaces read in the ego browser, in a profile signed in to Amazon.
  egoReviewMarkets?: Market[]; egoReviewProfile?: string;
  // Review collection of a marketplace stops through this Beijing day (YYYY-MM-DD), e.g. after an Amazon review limit.
  reviewPausedUntil?: Partial<Record<Market, string>>;
  // Average minutes between review products in the same marketplace (0 = legacy 30-60s).
  reviewGapMinutes?: number;
  // Optional per-marketplace review schedule times (HH:mm in Beijing time), overriding reviewTimes.
  reviewMarketTimes?: Partial<Record<Market, string[]>> }
export interface Run {
  id: number; kind: 'manual' | 'scheduled'; day: string; status: 'running' | 'paused' | 'completed' | 'cancelled';
  pauseReason?: 'interrupted' | 'verification' | null;
  startedAt: string; finishedAt: string | null; asins: string[]; nextIndex: number;
  successes: number; partials: number; failures: number; message: string; settings: Settings;
  deferredAsins?: string[];
  verificationMarkets?: Market[];
}
export interface DailyPromotion { type: PromotionType; observedAt: string; priceCents: number | null; currency: Observation['currency'] }
export interface DailyAvailability { outOfStock: boolean; capturedAt: string; rawText: string }
export interface DailyCell { asin: string; day: string; selected: Observation | null; lowestPrice?: Observation | null; latest: Observation; attempts: number; observedPromotions?: DailyPromotion[]; availability?: DailyAvailability | null }
export interface DashboardRevisions { generation: string; catalog: number; today: number; history: number }
export interface DashboardStatus {
  settings: Settings; run: Run | null; lastRun: Run | null; today: string; revisions?: DashboardRevisions;
  reviewBusy?: boolean; retryAsins?: string[]; collectorVerificationVersion?: number; queueDeferralVersion?: number;
  checkoutDetectionVersion?: number; dailyLowestPriceVersion?: number; germanVisibleVersion?: number;
  catalogVersion?: number; marketsVersion?: number; brandVersion?: number; reviewEventsVersion?: number;
  reviewUnread?: number; account?: { username: string; role: Role; local: boolean; permissions: Permissions } | null;
}
export interface Dashboard extends DashboardStatus { products: Product[]; days: string[]; cells: DailyCell[] }
