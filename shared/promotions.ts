import type { Observation, PromotionType } from './types.ts';

export const promotionLabels: Record<PromotionType, string> = {
  BD: 'BD', LD: 'LD', LIMITED_DEAL: '限时优惠', PROMOTION: '站内促销', PRIME_DISCOUNT: 'Prime discount', COUPON: 'Coupon', CODE: '折扣 CODE', CHECKOUT: '结账优惠', GIFT: '赠品', UNCLASSIFIED: '类型待核实',
};

// The shared badge alone does not prove BD or LD; a countdown or claimed share identifies LD.
export const limitedDealBadge = /\blimited time deal\b|befristetes angebot|oferta por tiempo limitado/i;
export const lightningSignal = /\d{1,3}\s?%\s*(?:claimed|beansprucht|reclamado|vendido|獲得済み)|\b(?:ends in|endet in|termina en)\b|終了まで|\b\d{1,2}:\d{2}:\d{2}\b/i;
const bestDealBadge = /\b(?:best deal|7[- ]day deal)\b/i;
export function classifyPromotions(dealTexts: string[], couponTexts: string[], codeTexts: string[], memberPriceShown: boolean, checkoutTexts: string[] = [], dealSignals: string[] = [], giftTexts: string[] = []): PromotionType[] {
  const deal = dealTexts.join(' · ');
  const types: PromotionType[] = [];
  const countdown = dealSignals.some(t => lightningSignal.test(t));
  const named = /\blightning deal\b|blitzangebot|oferta rel[áa]mpago|数量限定タイムセール/i.test(deal);
  const genericLimited = limitedDealBadge.test(deal) || /タイムセール/.test(deal);
  if (bestDealBadge.test(deal)) types.push('BD');
  if (named || (countdown && genericLimited)) types.push('LD');
  if (genericLimited && !types.some(type => type === 'BD' || type === 'LD')) types.push('LIMITED_DEAL');
  if (memberPriceShown || /\bprime (?:member price|exclusive (?:price|discount)|(?:member )?discount|savings)\b/i.test(deal)) types.push('PRIME_DISCOUNT');
  if (couponTexts.some(Boolean)) types.push('COUPON');
  if (codeTexts.some(Boolean)) types.push('CODE');
  if (checkoutTexts.some(Boolean)) types.push('CHECKOUT');
  // A free bonus item is a promotion but never changes the price (decided 2026-10-24).
  if (giftTexts.some(Boolean)) types.push('GIFT');
  if (dealTexts.some(Boolean) && !types.some(type => ['BD', 'LD', 'LIMITED_DEAL', 'PRIME_DISCOUNT'].includes(type))) types.push('PROMOTION');
  return types;
}

export function observedPromotionTypes(observation: Observation): PromotionType[] {
  if (observation.activity !== 'active') return [];
  const stored = observation.promotionTypes || [];
  // Older captures inferred BD from the shared badge alone. Display these as a broad deal type,
  // while preserving the stored payload, original badge and any explicit manual correction.
  const oldGenericBd = stored.includes('BD') && limitedDealBadge.test(observation.dealText)
    && !bestDealBadge.test(observation.dealText) && !observation.correctionNote;
  if (stored.length && !stored.includes('UNCLASSIFIED') && !oldGenericBd) return stored;
  const inferred = classifyPromotions(
    observation.dealText ? [observation.dealText] : [],
    observation.couponText ? [observation.couponText] : [],
    observation.codeText ? [observation.codeText] : [],
    observation.memberPriceCents != null,
    observation.checkoutText ? [observation.checkoutText] : [],
    observation.dealSignalText ? [observation.dealSignalText] : [],
    observation.giftText ? [observation.giftText] : [],
  );
  const preserved = stored.filter(type => type !== 'UNCLASSIFIED' && !(oldGenericBd && type === 'BD'));
  const types = [...new Set([...inferred, ...preserved])];
  return types.length ? types : ['UNCLASSIFIED'];
}
