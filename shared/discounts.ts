import type { Market, Observation } from './types.ts';

type Source = NonNullable<Observation['estimatedPriceSource']>;
export interface OfferEstimate { cents: number; source: Source }

function estimateDiscountedPrice(text: string, priceCents: number, market: Market, source: Source): number | null {
  if (/\b(?:prime|subscribe|subscription|when you|buy\s+\d|minimum|qualifying|eligible|selected|first|up to|maximum|business|orders? over|on orders? (?:of|over)|purchase of)\b/i.test(text)) return null;
  if (source === 'coupon' && /\bwith code\b/i.test(text)) return null;
  if (source === 'code' && !/\b(?:save|off|discount)\b|sparen|rabatt/i.test(text)) return null;
  if (source === 'checkout' && !(market === 'US'
    ? /^[•/\s]*Save\s+(?:\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout(?:\s+Terms|\s+Shop items\s*[>›»]?)?$/i
    : /^[•/\s]*(?:Spare|Sparen Sie)\s+(?:\d+(?:[.,]\d+)?\s*%|\d+(?:[.,]\d{1,2})?\s*€)\s+an der Kasse(?:\s+Bedingungen)?$/i).test(text)) return null;
  const pattern = market === 'US'
    ? /\$\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d+)?\s*%/g
    : /€\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*€|\d+(?:[.,]\d+)?\s*%/g;
  const amounts = [...text.matchAll(pattern)].filter(match => {
    const before = text[(match.index || 0) - 1] || '';
    const after = text[(match.index || 0) + match[0].length] || '';
    return !/[\d.,]/.test(before) && !/[\d.,]/.test(after);
  });
  if (amounts.length !== 1) return null;
  const token = amounts[0][0];
  const number = Number(token.replace(/[^\d.,]/g, '').replace(',', '.'));
  const discount = token.includes('%') ? priceCents * number / 100 : number * 100;
  return Number.isFinite(discount) && discount > 0 && discount <= priceCents ? Math.round(priceCents - discount) : null;
}

export function bestEstimatedOffer(o: Observation): OfferEstimate | null {
  if (o.priceCents === null || o.priceCents <= 0) return null;
  if (o.market === 'JP' || o.market === 'MX') return null; // Estimates are only verified for US and DE wording.
  const candidates: OfferEstimate[] = [];
  const add = (source: Source, text: string) => {
    const cents = estimateDiscountedPrice(text, o.priceCents!, o.market, source);
    if (cents !== null) candidates.push({ cents, source });
  };
  for (const text of o.raw?.couponTexts?.length ? o.raw.couponTexts : o.couponText ? [o.couponText] : []) {
    // Amazon can put the checkout line inside the same coupon container.
    // They are separate offers; never add their discounts together.
    const checkoutStart = text.search(/\bSave\s+(?:\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout\b|\b(?:Spare|Sparen Sie)\s+\d+(?:[.,]\d+)?\s*%\s+an der Kasse\b/i);
    const couponOnly = checkoutStart >= 0 ? text.slice(0, checkoutStart).trim() : text;
    if (/(?:coupon|gutschein)/i.test(couponOnly)) add('coupon', couponOnly);
  }
  for (const text of o.raw?.codeTexts?.length ? o.raw.codeTexts : o.codeText ? [o.codeText] : []) add('code', text);
  for (const text of o.raw?.checkoutTexts?.length ? o.raw.checkoutTexts : o.checkoutText ? [o.checkoutText] : []) add('checkout', text);
  const savedSource = o.estimatedPriceSource || (o.couponText ? 'coupon' : o.codeText ? 'code' : o.checkoutText ? 'checkout' : null);
  if (savedSource && o.estimatedPriceCents !== null && o.estimatedPriceCents >= 0 && o.estimatedPriceCents < o.priceCents) {
    candidates.push({ cents: o.estimatedPriceCents, source: savedSource });
  }
  return candidates.reduce<OfferEstimate | null>((best, offer) => !best || offer.cents < best.cents ? offer : best, null);
}
