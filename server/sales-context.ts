import type { DailyCell } from '../shared/types.ts';
import { displayPrice } from '../shared/pricing.ts';
import { observedPromotionTypes, promotionLabels } from '../shared/promotions.ts';

const price = (cents: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);

// What else the price monitor saw during an alert's period, comparing its first and last recorded day:
// a price move of 5 % or more, promotions starting or ending, a BSR move of 30 % or more, a rating
// change of 0.1 or more, an out-of-stock day, and new negative reviews.
export function periodChanges(cells: DailyCell[], negativeReviews: number): string[] {
  const recorded = cells.filter(c => c.selected).sort((a, b) => a.day.localeCompare(b.day));
  const lines: string[] = [];
  const first = recorded[0]?.selected, last = recorded.at(-1)?.selected;
  if (first && last && first !== last) {
    const before = displayPrice(first).cents, after = displayPrice(last).cents;
    if (before && after && first.currency && Math.abs(after - before) / before >= 0.05) lines.push(`价格 ${price(before, first.currency)} → ${price(after, first.currency)}`);
    const earlier = new Set(observedPromotionTypes(first)), later = new Set(observedPromotionTypes(last));
    for (const type of later) if (!earlier.has(type)) lines.push(`新增活动：${promotionLabels[type]}`);
    for (const type of earlier) if (!later.has(type)) lines.push(`活动结束：${promotionLabels[type]}`);
    const rankBefore = first.bsrRanks?.[0]?.rank, rankAfter = last.bsrRanks?.[0]?.rank;
    if (rankBefore && rankAfter && Math.abs(rankAfter - rankBefore) / rankBefore >= 0.3) lines.push(`BSR #${rankBefore} → #${rankAfter}`);
    if (first.rating != null && last.rating != null && Math.abs(last.rating - first.rating) >= 0.1 - 1e-9) lines.push(`评分 ${first.rating.toFixed(1)} → ${last.rating.toFixed(1)}`);
  }
  if (cells.some(c => c.availability?.outOfStock)) lines.push('页面显示缺货');
  if (negativeReviews > 0) lines.push(`新增差评 ${negativeReviews} 条`);
  return lines;
}
