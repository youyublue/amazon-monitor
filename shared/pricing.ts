import type { Observation, PromotionType } from './types.ts';
import { observedPromotionTypes } from './promotions.ts';
import { bestEstimatedOffer } from './discounts.ts';

export function displayPrice(o: Observation) {
  const estimate = o.activity === 'active' ? bestEstimatedOffer(o) : null;
  if (o.activity === 'active' && o.memberPriceCents !== null && (!estimate || o.memberPriceCents <= estimate.cents)) {
    return { cents: o.memberPriceCents, label: 'Prime 活动价', estimated: false, promoted: true };
  }
  if (estimate) {
    return {
      cents: estimate.cents,
      label: estimate.source === 'code' ? '当前价 · CODE 估算' : estimate.source === 'checkout' ? '当前价 · 结账优惠估算' : '当前价 · Coupon 估算',
      estimated: true,
      promoted: true,
    };
  }
  const deal = o.activity === 'active' && o.priceBasis === 'display' && Boolean(o.dealText) && !/prime/i.test(o.dealText);
  return {
    cents: o.priceCents,
    label: deal ? '活动价' : o.priceBasis === 'regular' ? '普通价' : '页面当前价',
    estimated: false,
    promoted: deal,
  };
}

export function promotionColorType(o: Observation): PromotionType | null {
  if (o.activity !== 'active') return null;
  const estimate = bestEstimatedOffer(o);
  if (o.memberPriceCents !== null && (!estimate || o.memberPriceCents <= estimate.cents)) return 'PRIME_DISCOUNT';
  if (estimate) return estimate.source === 'code' ? 'CODE' : estimate.source === 'checkout' ? 'CHECKOUT' : 'COUPON';
  const types = observedPromotionTypes(o);
  return (['LD', 'BD', 'PRIME_DISCOUNT', 'COUPON', 'CODE', 'CHECKOUT', 'LIMITED_DEAL', 'PROMOTION', 'GIFT', 'UNCLASSIFIED'] as const).find(type => types.includes(type)) || null;
}
