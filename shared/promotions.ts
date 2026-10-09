import type { Observation, PromotionType } from './types.ts';

export const promotionLabels: Record<PromotionType, string> = {
  BD: 'BD', LD: 'LD', PRIME_DISCOUNT: 'Prime discount', COUPON: 'Coupon', CODE: '折扣 CODE', CHECKOUT: '结账优惠', UNCLASSIFIED: '类型待核实',
};

export function classifyPromotions(dealTexts: string[], couponTexts: string[], codeTexts: string[], memberPriceShown: boolean, checkoutTexts: string[] = []): PromotionType[] {
  const deal = dealTexts.join(' · ');
  const types: PromotionType[] = [];
  if (/\b(?:best deal|7[- ]day deal)\b/i.test(deal)) types.push('BD');
  if (/\blightning deal\b/i.test(deal)) types.push('LD');
  if (memberPriceShown || /\bprime (?:member price|exclusive (?:price|discount)|(?:member )?discount|savings)\b/i.test(deal)) types.push('PRIME_DISCOUNT');
  if (couponTexts.some(Boolean)) types.push('COUPON');
  if (codeTexts.some(Boolean)) types.push('CODE');
  if (checkoutTexts.some(Boolean)) types.push('CHECKOUT');
  if (dealTexts.some(Boolean) && !types.some(type => ['BD', 'LD', 'PRIME_DISCOUNT'].includes(type))) types.push('UNCLASSIFIED');
  return types;
}

export function observedPromotionTypes(observation: Observation): PromotionType[] {
  if (observation.activity !== 'active') return [];
  if (observation.promotionTypes?.length) return observation.promotionTypes;
  const inferred = classifyPromotions(
    observation.dealText ? [observation.dealText] : [],
    observation.couponText ? [observation.couponText] : [],
    observation.codeText ? [observation.codeText] : [],
    observation.memberPriceCents != null,
    observation.checkoutText ? [observation.checkoutText] : [],
  );
  return inferred.length ? inferred : ['UNCLASSIFIED'];
}
