import type { DailyCell, Observation } from '../shared/types.ts';
import { bestEstimatedOffer } from '../shared/discounts.ts';
import { observedPromotionTypes } from '../shared/promotions.ts';

function compactObservation(o: Observation, role: 'selected' | 'lowestPrice'): Observation {
  // Preserve multi-line discount estimates that originally came from raw.couponTexts before dropping raw.
  const estimate = o.activity === 'active' ? bestEstimatedOffer(o) : null;
  const promotionTypes = o.activity === 'active' ? observedPromotionTypes(o) : undefined;
  const base: Partial<Observation> = {
    id: o.id,
    market: o.market,
    zip: o.zip,
    capturedAt: o.capturedAt,
    status: o.status,
    priceCents: o.priceCents ?? null,
    memberPriceCents: o.memberPriceCents ?? null,
    priceBasis: o.priceBasis,
    currency: o.currency,
    activity: o.activity,
    estimatedPriceCents: estimate ? estimate.cents : (o.estimatedPriceCents ?? null),
    estimatedPriceSource: estimate ? estimate.source : (o.estimatedPriceSource ?? null),
    dealText: o.dealText || '',
    couponText: o.couponText || '',
    raw: null,
  };
  if (o.referencePriceCents != null) base.referencePriceCents = o.referencePriceCents;
  if (o.referencePriceLabel) base.referencePriceLabel = o.referencePriceLabel;
  if (o.strikethroughPresent != null) base.strikethroughPresent = o.strikethroughPresent;
  if (o.dealSignalText) base.dealSignalText = o.dealSignalText;
  if (o.codeText) base.codeText = o.codeText;
  if (o.checkoutText) base.checkoutText = o.checkoutText;
  if (o.giftText) base.giftText = o.giftText;
  if (promotionTypes?.length) base.promotionTypes = promotionTypes;
  if (o.correctionNote) base.correctionNote = o.correctionNote;
  if (role === 'selected') {
    base.rating = o.rating;
    base.ratingsCount = o.ratingsCount;
    base.ratingsApproximate = o.ratingsApproximate;
    if (o.bsrRanks?.length) base.bsrRanks = o.bsrRanks;
    if (o.bsrText) base.bsrText = o.bsrText;
    if (o.pointsText) base.pointsText = o.pointsText;
    if (o.pointsRate != null) base.pointsRate = o.pointsRate;
  }
  return base as Observation;
}

// Slims a DailyCell for the main price table without changing any displayed value.
// Full evidence, raw HTML excerpts and attempt details remain in /api/history/:asin and /api/export.
export function compactDashboardCell(cell: DailyCell): DailyCell {
  const selected = cell.selected ? compactObservation(cell.selected, 'selected') : null;
  const distinctLowest = cell.lowestPrice && (!cell.selected || cell.lowestPrice.id !== cell.selected.id)
    ? compactObservation(cell.lowestPrice, 'lowestPrice')
    : undefined;
  const compact: DailyCell = {
    asin: cell.asin,
    day: cell.day,
    selected,
    latest: { id: cell.latest.id, status: cell.latest.status, capturedAt: cell.latest.capturedAt } as Observation,
    attempts: cell.attempts,
    // Keep explicit null (not undefined) when in-stock so the client never falls back to cell.latest.availability.
    availability: cell.availability?.outOfStock ? cell.availability : null,
  };
  if (distinctLowest) compact.lowestPrice = distinctLowest;
  if (cell.observedPromotions?.length) compact.observedPromotions = cell.observedPromotions;
  return compact;
}
