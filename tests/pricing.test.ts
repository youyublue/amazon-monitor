import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedObservation } from '../server/domain.ts';
import { displayPrice, promotionColorType } from '../shared/pricing.ts';
import { availabilitySignal } from '../shared/availability.ts';
import { bestEstimatedOffer } from '../shared/discounts.ts';
import { classifyPromotions, observedPromotionTypes } from '../shared/promotions.ts';

test('the prominent price uses a clear coupon estimate while preserving the page quote', () => {
  const o = { ...failedObservation('B0DWX69JVG', '10001', '', 'complete'), priceCents: 29999, estimatedPriceCents: 24999, couponText: 'Apply $50 coupon', activity: 'active' as const };
  assert.deepEqual(displayPrice(o), { cents: 24999, label: '当前价 · Coupon 估算', estimated: true, promoted: true });
  assert.equal(o.priceCents, 29999);
});

test('a calculable code leads, but Prime and unclear offers retain their own price', () => {
  const base = { ...failedObservation('B0DWX69JVG', '10001', '', 'complete'), priceCents: 29999, activity: 'active' as const };
  assert.deepEqual(displayPrice({ ...base, estimatedPriceCents: 26999, estimatedPriceSource: 'code', codeText: 'Save 10% with code ROBOT10' }),
    { cents: 26999, label: '当前价 · CODE 估算', estimated: true, promoted: true });
  assert.equal(displayPrice({ ...base, memberPriceCents: 27999 }).cents, 27999);
  assert.equal(displayPrice({ ...base, codeText: 'Use code ROBOT10' }).cents, 29999);
});

test('a checkout promotion has its own estimate label and color, separate from CODE', () => {
  const o = { ...failedObservation('B0GZVZZJDL', '90003', '', 'complete'), priceCents: 27999, estimatedPriceCents: 17079, estimatedPriceSource: 'checkout' as const, checkoutText: 'Save 39% at checkout Terms', activity: 'active' as const };
  assert.deepEqual(displayPrice(o), { cents: 17079, label: '当前价 · 结账优惠估算', estimated: true, promoted: true });
  assert.equal(promotionColorType(o), 'CHECKOUT');
});

test('a historical record with overlapping coupon text still displays its lowest independent offer', () => {
  const o = { ...failedObservation('B0HB8ZSCD2', '90003', '', 'complete'), priceCents: 14999, currency: 'USD' as const,
    couponText: 'Coupon: Apply $60 coupon Terms Save 41% at checkout Terms', checkoutText: 'Save 41% at checkout Terms',
    activity: 'active' as const, estimatedPriceCents: null };
  assert.deepEqual(displayPrice(o), { cents: 8849, label: '当前价 · 结账优惠估算', estimated: true, promoted: true });
  assert.equal(promotionColorType(o), 'CHECKOUT');
});

test('Prime, Coupon, CODE and checkout show only the lowest independently stated price', () => {
  const o = { ...failedObservation('B0HB8ZSCD2', '90003', '', 'complete'), priceCents: 14999,
    memberPriceCents: 8999, couponText: 'Apply $60 coupon', codeText: 'Save 30% with promo code ROBOT30',
    checkoutText: 'Save 41% at checkout Terms', activity: 'active' as const };
  assert.deepEqual(displayPrice(o), { cents: 8849, label: '当前价 · 结账优惠估算', estimated: true, promoted: true });
  assert.equal(promotionColorType(o), 'CHECKOUT');
  assert.equal(displayPrice({ ...o, memberPriceCents: 7999 }).cents, 7999);
  assert.equal(promotionColorType({ ...o, memberPriceCents: 7999 }), 'PRIME_DISCOUNT');
});

test('promotion colors distinguish each type and follow the displayed offer when types combine', () => {
  const base = { ...failedObservation('B0DWX69JVG', '10001', '', 'complete'), priceCents: 29999, activity: 'active' as const };
  assert.equal(promotionColorType({ ...base, dealText: 'Best Deal' }), 'BD');
  assert.equal(promotionColorType({ ...base, dealText: 'Lightning Deal' }), 'LD');
  assert.equal(promotionColorType({ ...base, memberPriceCents: 27999, dealText: 'Prime Member Price' }), 'PRIME_DISCOUNT');
  assert.equal(promotionColorType({ ...base, estimatedPriceCents: 24999, couponText: 'Apply $50 coupon' }), 'COUPON');
  assert.equal(promotionColorType({ ...base, estimatedPriceCents: 26999, estimatedPriceSource: 'code', codeText: 'Save 10% with promo code ROBOT10' }), 'CODE');
  assert.equal(promotionColorType({ ...base, dealText: 'Best Deal', estimatedPriceCents: 24999, couponText: 'Apply $50 coupon' }), 'COUPON');
});
test('Japanese and Mexican stock text is understood', () => {
  const o = (market: 'JP' | 'MX', availability: string) => ({ ...failedObservation('B0DZ2D6P65', '100-0001', '', 'complete', '2026-10-13T01:00:00Z', market), availability, error: null });
  assert.equal(availabilitySignal(o('JP', '在庫あり。')), false);
  assert.equal(availabilitySignal(o('JP', '現在お取り扱いできません。')), true);
  assert.equal(availabilitySignal(o('JP', '一時的に在庫切れ; 入荷時期は未定です。')), true);
  assert.equal(availabilitySignal(o('MX', 'Disponible')), false);
  assert.equal(availabilitySignal(o('MX', 'No disponible por el momento.')), true);
});
test('no coupon estimate is made for Japan or Mexico', () => {
  const o = { ...failedObservation('B0DHKQXMF9', '06600', '', 'complete', '2026-10-13T01:00:00Z', 'MX'), priceCents: 235840, couponText: 'Apply 10% coupon', error: null };
  assert.equal(bestEstimatedOffer(o), null);
});
test('Japanese sale badges retain a broad type unless LD evidence is explicit', () => {
  assert.deepEqual(classifyPromotions(['タイムセール'], [], [], false), ['LIMITED_DEAL']);
  assert.deepEqual(classifyPromotions(['プライム感謝祭先行セール'], [], [], false), ['PROMOTION']);
  assert.deepEqual(classifyPromotions([], ['10%OFF クーポン'], [], false), ['COUPON']);
});

test('a shared limited-time badge needs a countdown for LD and cannot prove BD alone', () => {
  assert.deepEqual(classifyPromotions(['Limited time deal'], [], [], false, [], ['Ends in 01:25:15']), ['LD']);
  assert.deepEqual(classifyPromotions(['Limited time deal'], [], [], false, [], ['45% claimed']), ['LD']);
  assert.deepEqual(classifyPromotions(['Limited time deal'], [], [], false, []), ['LIMITED_DEAL']);
  assert.deepEqual(classifyPromotions(['Befristetes Angebot'], [], [], false, [], ['Endet in 3:10:05']), ['LD']);
  assert.deepEqual(classifyPromotions(['Befristetes Angebot'], [], [], false, [], ['62 % beansprucht']), ['LD']);
  assert.deepEqual(classifyPromotions(['Befristetes Angebot'], [], [], false, []), ['LIMITED_DEAL']);
  assert.deepEqual(classifyPromotions(['Oferta por tiempo limitado'], [], [], false, [], ['Termina en 05:12:40']), ['LD']);
  assert.deepEqual(classifyPromotions(['Best Deal'], [], [], false), ['BD']);
  // Named Lightning Deals in every marketplace, whatever else the page shows.
  for (const name of ['Lightning Deal', 'Blitzangebot', 'Oferta relámpago', '数量限定タイムセール']) assert.deepEqual(classifyPromotions([name], [], [], false, []), ['LD'], name);
  // Mexico's plain badge confirms a promotion, but does not identify a deal subtype.
  assert.deepEqual(classifyPromotions(['Promoción'], [], [], false, []), ['PROMOTION']);
  // Prime member prices keep their own type next to a deal.
  assert.deepEqual(classifyPromotions(['Limited time deal', 'Prime Member Price'], [], [], true, [], ['Ends in 2:00:00']), ['LD', 'PRIME_DISCOUNT']);
});

test('historical pending types and generic BD are reclassified for display without changing stored evidence', () => {
  const base = { ...failedObservation('B0DXPXTD87', '06600', '', 'complete', '2026-10-30T01:00:00Z', 'MX'), activity: 'active' as const, dealText: 'Promoción', promotionTypes: ['UNCLASSIFIED' as const] };
  assert.deepEqual(observedPromotionTypes(base), ['PROMOTION']);
  assert.deepEqual(base.promotionTypes, ['UNCLASSIFIED']);
  assert.equal(promotionColorType(base), 'PROMOTION');
  assert.deepEqual(observedPromotionTypes({ ...base, dealText: 'Befristetes Angebot', promotionTypes: ['BD', 'GIFT'], giftText: 'Free bonus item' }), ['LIMITED_DEAL', 'GIFT']);
  assert.deepEqual(observedPromotionTypes({ ...base, dealText: 'Befristetes Angebot', promotionTypes: ['BD'], dealSignalText: 'Endet in 3:10:05' }), ['LD']);
  assert.deepEqual(observedPromotionTypes({ ...base, dealText: 'Best Deal', promotionTypes: ['BD'] }), ['BD']);
  assert.deepEqual(observedPromotionTypes({ ...base, dealText: 'Befristetes Angebot', promotionTypes: ['BD'], correctionNote: '截图人工确认是 BD' }), ['BD']);
  assert.deepEqual(observedPromotionTypes({ ...base, dealText: '', promotionTypes: ['UNCLASSIFIED'] }), ['UNCLASSIFIED']);
});

test('a free bonus item is its own promotion type and does not make a generic deal', () => {
  assert.deepEqual(classifyPromotions([], [], [], false, [], [], ['Free bonus item when you buy 1 select item(s)']), ['GIFT']);
  assert.deepEqual(classifyPromotions(['Limited time deal'], [], [], false, [], [], ['Free bonus item']), ['LIMITED_DEAL', 'GIFT']);
  assert.deepEqual(classifyPromotions([], [], [], false, [], [], []), []);
});
