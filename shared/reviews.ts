export type ReviewKind = 'VINE' | 'VP' | 'DIRECT' | 'UNKNOWN';
export const reviewKindLabels: Record<ReviewKind, string> = { VINE: 'Vine', VP: 'VP · 已验证购买', DIRECT: '直评 · 未显示 VP', UNKNOWN: '类型待核实' };
export interface ReviewFilters { sort: string; reviewer: string; star: string; media: string; format: string | null }
export interface ReviewEntry {
  asin: string; reviewId: string; author: string; title: string; body: string;
  rating: number | null; dateRaw: string; date: string | null; variant: string;
  badges: string; verifiedPurchase: boolean; vine: boolean; kind: ReviewKind; hasMedia: boolean;
  url: string; capturedAt: string; image: string | null; warning: string | null;
  firstSeen?: string; lastSeen?: string; captures?: number;
  status?: ReviewStatus; missingSince?: string | null; missCount?: number;
  linkStatus?: ReviewLinkStatus | null; linkCheckedAt?: string | null; linkImage?: string | null;
  // When the removal was first confirmed (the link showed Amazon's not-found page).
  removedAt?: string | null;
}
export interface ReviewSummary {
  asin: string; capturedAt: string; average: number | null;
  ratingsTotal: number | null; ratingsRaw: string; writtenTotal: number | null; writtenRaw: string;
  stars: Record<string, number | null>; filters: ReviewFilters; filtersVerified: boolean;
  ratingOnlyEstimate: number | null; image: string | null; warning: string | null;
  familyWrittenTotal?: number | null; familyWrittenRaw?: string;
}
export interface ReviewPage {
  status: 'ready' | 'login' | 'captcha'; title: string; summary: ReviewSummary | null;
  entries: ReviewEntry[]; hasNext: boolean; listLoaded: boolean;
  mode?: 'full' | 'incremental';
}
export type ReviewMarket = 'US' | 'DE' | 'JP' | 'MX';
export const reviewMarkets: readonly ReviewMarket[] = ['US', 'DE', 'JP', 'MX'];
export const isReviewMarket = (value: unknown): value is ReviewMarket => typeof value === 'string' && (reviewMarkets as readonly string[]).includes(value);
// model / color: what is shown (set by hand, else recognised); modelSet / colorSet: what was set by hand.
export interface ReviewTarget { asin: string; market: ReviewMarket; sku: string; title: string; image: string | null; active: boolean; daily?: boolean; createdAt: string; model?: string; color?: string; modelSet?: string; colorSet?: string; listImage?: string | null; brand?: string }
export interface ReviewRun {
  id: number; asin: string; market: ReviewMarket; kind: 'manual' | 'scheduled'; day: string;
  status: 'running' | 'paused' | 'completed' | 'partial' | 'failed' | 'cancelled';
  pauseReason: 'login' | 'captcha' | 'interrupted' | null;
  startedAt: string; finishedAt: string | null; nextPage: number; reviewIds: string[];
  newReviews: number; message: string; errors: string[]; silent: boolean; slot?: string | null;
  // 'incremental': a product with many reviews, read down to known reviews only (see reviewMode).
  mode?: 'full' | 'incremental';
}
export interface ReviewSnapshot extends ReviewSummary {
  runId: number; day: string; capturedReviews: number; coverage: 'collecting' | 'complete' | 'partial' | 'incremental';
  latestReviewDate: string | null; latestReviewDateRaw: string;
  previousCapturedAt: string | null; ratingsDelta: number | null; writtenDelta: number | null; ratingOnlyDelta: number | null;
}
export interface ReviewDay { day: string; snapshot: ReviewSnapshot; ratingsDelta: number | null; writtenDelta: number | null; ratingOnlyDelta: number | null; attempts: number; negative?: number; removed?: number }
export interface ReviewCapture extends ReviewEntry { id: number; runId: number }
export interface ReviewOverviewRow { target: ReviewTarget; snapshot: ReviewSnapshot | null; storedReviews: number; negative?: number; removed?: number; suspected?: number; lastRun?: ReviewRun | null }
export interface ReviewBrowserHealth { loginNeeded: boolean; failures: number; since: string | null }
export interface ReviewDashboard {
  targets: ReviewTarget[]; overview?: ReviewOverviewRow[]; entries: ReviewEntry[]; snapshots: ReviewSnapshot[]; days: ReviewDay[];
  run: ReviewRun | null; lastRun: ReviewRun | null; mainBusy: boolean; pending?: number;
  schedule: { enabled: boolean; times: string[]; paused?: Partial<Record<ReviewMarket, string>>; gapMinutes?: number; marketTimes?: Partial<Record<ReviewMarket, string[]>> }; today: string; browser?: ReviewBrowserHealth;
}
export type ReviewStatus = 'active' | 'suspected' | 'removed';
// What the review's own link (/gp/customer-reviews/<id>) showed when it was missing from the list.
export type ReviewLinkStatus = 'live' | 'gone' | 'login' | 'captcha' | 'unknown';
export type ReviewEventType = 'new_review' | 'new_negative' | 'suspected_missing' | 'removed' | 'reappeared' | 'edited' | 'count_drop' | 'merge_change' | 'login_required' | 'verification_required' | 'review_limited' | 'daily_summary' | 'login_failures' | 'sales_alerts' | 'sales_sync_failed';
export interface ReviewEvent {
  id: number; asin: string; reviewId: string | null; runId: number | null; day: string;
  type: ReviewEventType; severity: 'high' | 'warn' | 'normal'; createdAt: string; readAt: string | null;
  payload: Record<string, any>;
}

const beijingDayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' });
function beijingDayOf(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : beijingDayFormat.format(new Date(ms));
}
export function reviewRetention(
  entry: Pick<ReviewEntry, 'date' | 'firstSeen' | 'lastSeen' | 'capturedAt' | 'status' | 'removedAt' | 'missingSince'>,
  today: string,
): { days: number; startDay: string; endDay: string; fromDate: boolean } | null {
  const dated = beijingDayOf(entry.date);
  const startDay = dated || beijingDayOf(entry.firstSeen) || beijingDayOf(entry.capturedAt);
  if (!startDay) return null;
  const endDay = entry.status === 'removed'
    ? (beijingDayOf(entry.removedAt) || beijingDayOf(entry.missingSince) || beijingDayOf(entry.lastSeen) || beijingDayOf(entry.capturedAt) || beijingDayOf(today))
    : beijingDayOf(today);
  if (!endDay) return null;
  const diff = Math.round((Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / 86400000);
  return { days: Math.max(1, diff), startDay, endDay, fromDate: Boolean(dated) };
}

export function resolveReviewSelection(
  days: ReviewDay[],
  snapshots: ReviewSnapshot[],
  snapshotId: number | null,
): { snapshot: ReviewSnapshot | null; pickedDay: string | null; options: ReviewSnapshot[] } {
  const fromSnapshots = snapshotId == null ? undefined : snapshots.find(s => s.runId === snapshotId);
  const fromDays = snapshotId == null ? undefined : days.find(d => d.snapshot.runId === snapshotId)?.snapshot;
  const snapshot = fromSnapshots ?? fromDays ?? snapshots[0] ?? days[0]?.snapshot ?? null;
  const pickedDay = snapshot?.day ?? days[0]?.day ?? null;
  const options = snapshot && !snapshots.some(s => s.runId === snapshot.runId) ? [...snapshots, snapshot] : snapshots;
  return { snapshot, pickedDay, options };
}
