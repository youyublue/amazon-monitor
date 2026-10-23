import type { Observation, PromotionType } from './types.ts';

export const promotionLabels: Record<PromotionType, string> = {
  BD: 'BD', LD: 'LD', PRIME_DISCOUNT: 'Prime discount', COUPON: 'Coupon', CODE: '折扣 CODE', CHECKOUT: '结账优惠', GIFT: '赠品', UNCLASSIFIED: '类型待核实',
};

// Amazon now shows Lightning Deals and Best Deals under one "Limited time deal" badge (Befristetes Angebot,
// Oferta por tiempo limitado); a Lightning Deal also shows its countdown or the share already claimed.
export const limitedDealBadge = /\blimited time deal\b|befristetes angebot|oferta por tiempo limitado/i;
export const lightningSignal = /\d{1,3}\s?%\s*(?:claimed|beansprucht|reclamado|vendido|獲得済み)|\b(?:ends in|endet in|termina en)\b|終了まで|\b\d{1,2}:\d{2}:\d{2}\b/i;
export function classifyPromotions(dealTexts: string[], couponTexts: string[], codeTexts: string[], memberPriceShown: boolean, checkoutTexts: string[] = [], dealSignals: string[] = [], giftTexts: string[] = []): PromotionType[] {
  const deal = dealTexts.join(' · ');
  const types: PromotionType[] = [];
  const countdown = dealSignals.some(t => lightningSignal.test(t));
  const named = /\blightning deal\b|blitzangebot|oferta rel[áa]mpago|数量限定タイムセール/i.test(deal);
  if (/\b(?:best deal|7[- ]day deal)\b/i.test(deal) || (limitedDealBadge.test(deal) && !named && !countdown)) types.push('BD');
  if (named || (countdown && (limitedDealBadge.test(deal) || /タイムセール/.test(deal)))) types.push('LD');
  if (memberPriceShown || /\bprime (?:member price|exclusive (?:price|discount)|(?:member )?discount|savings)\b/i.test(deal)) types.push('PRIME_DISCOUNT');
  if (couponTexts.some(Boolean)) types.push('COUPON');
  if (codeTexts.some(Boolean)) types.push('CODE');
  if (checkoutTexts.some(Boolean)) types.push('CHECKOUT');
  // A free bonus item is a promotion but never changes the price (decided 2026-10-24).
  if (giftTexts.some(Boolean)) types.push('GIFT');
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
    [], observation.giftText ? [observation.giftText] : [],
  );
  return inferred.length ? inferred : ['UNCLASSIFIED'];
}
