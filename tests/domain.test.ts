import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseObservation, parseProductInput, pageShowsMarketCurrency, dayInShanghai, scheduleDue, priceScheduleSlot } from '../server/domain.ts';
import type { RawPage } from '../shared/types.ts';

const base = (change: Partial<RawPage> = {}): RawPage => ({
  url: 'https://www.amazon.com/dp/B0GDXV2KJ4', selectedAsin: 'B0GDXV2KJ4',
  title: 'Robot vacuum', image: null, locationText: 'Deliver to New York 10001',
  priceText: '$129.99', ratingText: '4.3 out of 5 stars', countText: '1,827 ratings',
  couponTexts: [], dealTexts: [], availabilityText: 'In Stock',
  productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false, strikethroughPresent: false,
  ...change,
});
const parse = (change: Partial<RawPage> = {}) => parseObservation('B0GDXV2KJ4', '10001', base(change), '2026-09-18T01:00:00.000Z');

test('ordinary markdown does not imply a promotion; all primary values are captured', () => {
  const result = parse();
  assert.equal(result.priceCents, 12999);
  assert.equal(result.rating, 4.3);
  assert.equal(result.ratingsCount, 1827);
  assert.equal(result.activity, 'none');
  assert.equal(result.strikethroughPresent, false);
  assert.equal(result.status, 'complete');
});
test('List and Typical prices remain separate reference values', () => {
  const list = parse({ referencePriceLabel: 'List Price', referencePriceText: '$179.99', strikethroughPresent: true });
  assert.equal(list.referencePriceCents, 17999);
  assert.equal(list.referencePriceLabel, 'List Price');
  assert.equal(list.strikethroughPresent, true);
  assert.equal(list.priceCents, 12999);
  assert.equal(list.activity, 'none');
  const typical = parse({ referencePriceLabel: 'Typical Price', referencePriceText: '$159.99', strikethroughPresent: true, dealTexts: ['Limited time deal'] });
  assert.equal(typical.referencePriceCents, 15999);
  assert.equal(typical.referencePriceLabel, 'Typical Price');
  assert.equal(typical.activity, 'active');
  assert.equal(parse({ referencePriceLabel: 'List Price', referencePriceText: '€179.99', strikethroughPresent: true }).referencePriceCents, null);
  assert.equal(parse({ referencePriceLabel: 'List Price', referencePriceText: '$179.99', strikethroughPresent: false }).referencePriceCents, null);
  assert.equal(parse({ referencePriceLabel: 'List Price', referencePriceText: '$179.99', strikethroughPresent: undefined }).strikethroughPresent, null);
});
test('coupon estimate uses one unambiguous unconditional coupon', () => {
  assert.equal(parse({ couponTexts: ['Apply $20 coupon'] }).estimatedPriceCents, 10999);
  assert.equal(parse({ couponTexts: ['Apply $20 coupon'] }).estimatedPriceSource, 'coupon');
  assert.equal(parse({ couponTexts: ['Apply 10% coupon'] }).estimatedPriceCents, 11699);
  assert.equal(parse({ couponTexts: ['Save $20 with coupon for Prime members'] }).estimatedPriceCents, null);
  assert.equal(parse({ couponTexts: ['Save $20 when you buy 2 with coupon'] }).estimatedPriceCents, null);
  assert.equal(parse({ couponTexts: ['Apply $20 coupon', 'Apply 10% coupon'] }).estimatedPriceCents, 10999);
  assert.equal(parse({ couponTexts: ['Apply $1,000 coupon'] }).estimatedPriceCents, null);
});
test('a clear code discount is estimated without guessing terms or stacking offers', () => {
  assert.equal(parse({ codeTexts: ['Save 10% with promo code ROBOT10'] }).estimatedPriceCents, 11699);
  assert.equal(parse({ codeTexts: ['Save $20 with promo code ROBOT20'] }).estimatedPriceSource, 'code');
  assert.equal(parse({ codeTexts: ['Use code ROBOT10 at checkout'] }).estimatedPriceCents, null);
  assert.equal(parse({ codeTexts: ['Save up to 10% with promo code ROBOT10'] }).estimatedPriceCents, null);
  assert.equal(parse({ codeTexts: ['Save 10% or $20 with promo code ROBOT10'] }).estimatedPriceCents, null);
  assert.equal(parse({ couponTexts: ['Apply $20 coupon'], codeTexts: ['Save 10% with promo code ROBOT10'] }).estimatedPriceCents, 10999);
  const checkout = parse({ priceText: '$279.99', checkoutTexts: ['Save 39% at checkout Terms'] });
  assert.equal(checkout.priceCents, 27999);
  assert.equal(checkout.estimatedPriceCents, 17079);
  assert.equal(checkout.estimatedPriceSource, 'checkout');
  assert.equal(checkout.activity, 'active');
  assert.deepEqual(checkout.promotionTypes, ['CHECKOUT']);
  assert.equal(checkout.codeText, '');
  assert.equal(parse({ checkoutTexts: ['Save up to 39% at checkout Terms'] }).estimatedPriceCents, null);
  assert.equal(parse({ couponTexts: ['Apply 5% coupon'], checkoutTexts: ['Save 39% at checkout Terms'] }).estimatedPriceCents, 7929);
});
test('combined coupon, checkout and code choose the lowest individual estimate without stacking', () => {
  const combined = parse({ priceText: '$149.99', couponTexts: ['Coupon: Apply $60 coupon Terms Save 41% at checkout Terms'], checkoutTexts: ['Save 41% at checkout Terms'] });
  assert.equal(combined.priceCents, 14999);
  assert.equal(combined.estimatedPriceCents, 8849);
  assert.equal(combined.estimatedPriceSource, 'checkout');
  assert.deepEqual(combined.promotionTypes, ['COUPON', 'CHECKOUT']);
  const code = parse({ priceText: '$149.99', couponTexts: ['Apply $60 coupon'], codeTexts: ['Save 50% with promo code ROBOT50'], checkoutTexts: ['Save 41% at checkout Terms'] });
  assert.equal(code.estimatedPriceCents, 7500);
  assert.equal(code.estimatedPriceSource, 'code');
  assert.equal(parse({ priceText: '$149.99', couponTexts: ['Apply $60 coupon when you buy 2'], checkoutTexts: ['Save 41% at checkout Terms'] }).estimatedPriceCents, 8849);
});
test('Shop items checkout discount is recorded and estimated, while conditional wording is not estimated', () => {
  const result = parse({ priceText: '$249.99', checkoutTexts: ['Save 15% at checkout Shop items >'] });
  assert.equal(result.activity, 'active');
  assert.deepEqual(result.promotionTypes, ['CHECKOUT']);
  assert.equal(result.estimatedPriceCents, 21249);
  assert.equal(result.estimatedPriceSource, 'checkout');
  assert.equal(parse({ checkoutTexts: ['• Save 10% at checkout Shop items ›'] }).estimatedPriceCents, 11699);
  assert.equal(parse({ checkoutTexts: ['Save up to 15% at checkout Shop items >'] }).estimatedPriceCents, null);
  assert.equal(parse({ checkoutTexts: ['Save 15% at checkout on orders over $100'] }).estimatedPriceCents, null);
});
test('German checkout discount is an activity with a euro estimate, not a claim code', () => {
  const raw = base({ url: 'https://www.amazon.de/dp/B0GDXV2KJ4', locationText: 'Liefern nach 10115 Berlin', priceText: '129,00 €',
    checkoutTexts: ['Spare 26 % an der Kasse Bedingungen'] });
  const result = parseObservation('B0GDXV2KJ4', '10115', raw, '2026-10-04T02:21:20Z', 'DE');
  assert.equal(result.status, 'complete');
  assert.equal(result.activity, 'active');
  assert.deepEqual(result.promotionTypes, ['CHECKOUT']);
  assert.equal(result.priceCents, 12900);
  assert.equal(result.estimatedPriceCents, 9546);
  assert.equal(result.estimatedPriceSource, 'checkout');
  assert.equal(result.codeText, '');
  assert.equal(parseObservation('B0GDXV2KJ4', '10115', { ...raw, checkoutTexts: ['Spare bis zu 26 % an der Kasse'] }, undefined, 'DE').estimatedPriceCents, null);
});
test('deal and Prime badges are recorded as activity; missing promotion region is unknown', () => {
  assert.equal(parse({ dealTexts: ['Limited time deal'] }).activity, 'active');
  assert.equal(parse({ dealTexts: ['Prime exclusive deal'] }).activity, 'active');
  assert.equal(parse({ promotionRegionLoaded: false }).activity, 'unknown');
});
test('explicit promotion evidence distinguishes BD, LD, Prime discount, Coupon and CODE', () => {
  assert.deepEqual(parse({ dealTexts: ['Best Deal'] }).promotionTypes, ['BD']);
  assert.deepEqual(parse({ dealTexts: ['Lightning Deal'], couponTexts: ['Apply $20 coupon'], codeTexts: ['Save 5% with promo code SAVE5'] }).promotionTypes, ['LD', 'COUPON', 'CODE']);
  assert.deepEqual(parse({ memberPriceText: '$99.99', priceBasis: 'regular', dealTexts: ['Prime Member Price'] }).promotionTypes, ['PRIME_DISCOUNT']);
  // The shared badge without a countdown or claimed share does not distinguish BD from LD.
  assert.deepEqual(parse({ dealTexts: ['Limited time deal'] }).promotionTypes, ['LIMITED_DEAL']);
  assert.deepEqual(parse({ referencePriceText: '$179.99', referencePriceLabel: 'List Price' }).promotionTypes, []);
  assert.equal(parse({ codeTexts: ['Use code SAVE5 at checkout'] }).activity, 'active');
  const lightningDeal = parse({ priceText: '$108.21', priceBasis: 'display', dealTexts: ['Lightning Deal'] });
  assert.equal(lightningDeal.priceCents, 10821);
  assert.deepEqual(lightningDeal.promotionTypes, ['LD']);
});
test('abbreviated counts are preserved as approximate and unavailable counts remain null', () => {
  const approximate = parse({ countText: '1.8K ratings' });
  assert.equal(approximate.ratingsCount, 1800);
  assert.equal(approximate.ratingsApproximate, true);
  assert.equal(approximate.ratingsRaw, '1.8K ratings');
  assert.equal(parse({ countText: '' }).ratingsCount, null);
  assert.equal(parse({ countText: '0 ratings', ratingText: '' }).ratingsCount, 0);
});
test('verification failures cannot become valid daily data', () => {
  for (const raw of [{ selectedAsin: 'B0GGRSMXKN' }, { locationText: 'Deliver to China' }, { priceText: '€129.99' }, { signedIn: true }]) {
    const result = parse(raw);
    assert.equal(result.status, 'mismatch');
    assert.equal(result.priceCents, null);
  }
  assert.equal(parse({ blocked: true }).status, 'blocked');
  assert.equal(parse({ selectedAsin: null }).status, 'mismatch');
});
test('out of stock is distinct from zero price and keeps available ratings', () => {
  const result = parse({ priceText: '', availabilityText: 'Currently unavailable.' });
  assert.equal(result.status, 'partial');
  assert.equal(result.priceCents, null);
  assert.equal(result.rating, 4.3);
  assert.ok(result.missing.includes('price'));
});
test('German page verifies site, ZIP and EUR, and parses German ratings', () => {
  const raw = base({ url: 'https://www.amazon.de/dp/B0GDXV2KJ4', locationText: 'Liefern nach 10115 Berlin', priceText: '€229.00', referencePriceText: '299,00 €', referencePriceLabel: 'RRP', strikethroughPresent: true, ratingText: '4,3 von 5 Sternen', countText: '(1.234)', couponTexts: ['Coupon: 40,00 €-Coupon anwenden'] });
  const result = parseObservation('B0GDXV2KJ4', '10115', raw, '2026-09-18T01:00:00Z', 'DE');
  assert.equal(result.status, 'complete'); assert.equal(result.market, 'DE'); assert.equal(result.currency, 'EUR');
  assert.equal(result.priceCents, 22900); assert.equal(result.referencePriceCents, 29900); assert.equal(result.rating, 4.3); assert.equal(result.ratingsCount, 1234);
  assert.equal(result.referencePriceLabel, 'RRP'); assert.equal(result.strikethroughPresent, true);
  assert.equal(result.activity, 'active'); assert.equal(result.estimatedPriceCents, 18900); assert.equal(result.estimatedPriceSource, 'coupon');
  const germanCode = parseObservation('B0GDXV2KJ4', '10115', { ...raw, couponTexts: [], codeTexts: ['10% Rabatt mit Aktionscode ROBOT10'] }, '2026-09-18T01:00:00Z', 'DE');
  assert.equal(germanCode.estimatedPriceCents, 20610);
  const euro = parseObservation('B0GDXV2KJ4', '10115', { ...raw, priceText: '1.299,99 €' }, '2026-09-18T01:00:00Z', 'DE');
  assert.equal(euro.currency, 'EUR'); assert.equal(euro.priceCents, 129999);
  assert.equal(parseObservation('B0GDXV2KJ4', '10115', { ...raw, priceText: 'USD260.54' }, '2026-09-18T01:00:00Z', 'DE').status, 'mismatch');
  assert.equal(parseObservation('B0GDXV2KJ4', '10115', { ...raw, locationText: 'Liefern nach 10001' }, '2026-09-18T01:00:00Z', 'DE').status, 'mismatch');
});
test('ASIN input accepts US product URLs, deduplicates and rejects foreign or malformed entries', () => {
  assert.deepEqual(parseProductInput('B0GDXV2KJ4\nhttps://www.amazon.com/dp/B0GGRSMXKN?th=1 B0GDXV2KJ4'), [{ asin: 'B0GDXV2KJ4', market: 'US' }, { asin: 'B0GGRSMXKN', market: 'US' }]);
  assert.throws(() => parseProductInput('garbage'));
  assert.throws(() => parseProductInput('https://www.amazon.co.uk/dp/B0GGRSMXKN'), /amazon\.co\.jp/);
});
test('links choose their own marketplace while bare ASINs follow the selected one', () => {
  assert.deepEqual(parseProductInput('https://www.amazon.de/dp/B0HGG56797 B0F2TF7RJP https://amazon.com/gp/product/b0ggrsmxkn', 'DE'), [
    { asin: 'B0HGG56797', market: 'DE' }, { asin: 'B0F2TF7RJP', market: 'DE' }, { asin: 'B0GGRSMXKN', market: 'US' },
  ]);
  assert.deepEqual(parseProductInput('https://www.amazon.de/-/en/Some-Title/dp/B0HGG56797/ref=sr_1_1'), [{ asin: 'B0HGG56797', market: 'DE' }]);
  assert.throws(() => parseProductInput('https://www.amazon.de/dp/B0HGG56797 https://www.amazon.com/dp/B0HGG56797'), /同时/);
  assert.throws(() => parseProductInput('B0GDXV2KJ4', 'UK' as never));
});
test('schedule uses Shanghai calendar date and catches up only today', () => {
  assert.equal(dayInShanghai('2026-09-17T17:00:00Z'), '2026-09-18');
  assert.equal(scheduleDue('2026-09-18T00:59:00Z', '09:00', null), false);
  assert.equal(scheduleDue('2026-09-18T04:00:00Z', '09:00', '2026-09-17'), true);
  assert.equal(scheduleDue('2026-09-18T04:00:00Z', '09:00', '2026-09-18'), false);
});
test('price schedule uses the latest Beijing-time slot without backfilling missed slots', () => {
  assert.equal(priceScheduleSlot('2026-09-18T00:59:00Z', '09:00', 24), null);
  assert.equal(priceScheduleSlot('2026-09-18T01:01:00Z', '09:00', 24), '2026-09-18T09:00');
  assert.equal(priceScheduleSlot('2026-09-18T00:59:00Z', '09:00', 2), '2026-09-18T07:00');
  assert.equal(priceScheduleSlot('2026-09-18T02:59:00Z', '09:00', 2), '2026-09-18T09:00');
  assert.equal(priceScheduleSlot('2026-09-18T03:01:00Z', '09:00', 2), '2026-09-18T11:00');
  assert.equal(priceScheduleSlot('2026-09-18T16:30:00Z', '09:00', 2), null);
  assert.equal(priceScheduleSlot('2026-09-18T17:01:00Z', '09:00', 2), '2026-09-19T01:00');
  assert.equal(priceScheduleSlot('2026-09-18T02:25:00Z', '09:30', 1), '2026-09-18T09:30');
  assert.equal(priceScheduleSlot('2026-09-18T02:31:00Z', '09:30', 1), '2026-09-18T10:30');
});
test('BSR ranks are kept with their source text and do not affect record completeness', () => {
  const ranked = parse({ bsrText: 'Best Sellers Rank #375 in Home & Kitchen (See Top 100 in Home & Kitchen) #2 in Robotic Vacuums' });
  assert.deepEqual(ranked.bsrRanks, [{ rank: 375, category: 'Home & Kitchen' }, { rank: 2, category: 'Robotic Vacuums' }]);
  assert.match(ranked.bsrText || '', /#2 in Robotic Vacuums/);
  assert.equal(ranked.status, 'complete');
  const missing = parse();
  assert.deepEqual(missing.bsrRanks, []);
  assert.equal(missing.status, 'complete');
});
const jp = (change: Partial<RawPage> = {}) => parseObservation('B0DZ2D6P65', '100-0001', base({
  url: 'https://www.amazon.co.jp/dp/B0DZ2D6P65?language=ja_JP', selectedAsin: 'B0DZ2D6P65', locationText: 'お届け先 100-0001‌',
  priceText: '￥21,831', ratingText: '5つ星のうち4.1', countText: '(195)', referencePriceText: '￥28,980', referencePriceLabel: '参考価格', strikethroughPresent: true,
  availabilityText: '在庫あり。', ...change,
}), '2026-10-13T01:00:00.000Z', 'JP');
const mx = (change: Partial<RawPage> = {}) => parseObservation('B0DHKQXMF9', '06600', base({
  url: 'https://www.amazon.com.mx/dp/B0DHKQXMF9?language=es_MX', selectedAsin: 'B0DHKQXMF9', locationText: 'Enviar a Ciudad de México 06600',
  priceText: '$2,358.40', ratingText: '4.4 de 5 estrellas', countText: '(2,022)', referencePriceText: '$3,209.51', referencePriceLabel: 'Precio anterior', strikethroughPresent: true,
  availabilityText: 'Disponible', ...change,
}), '2026-10-13T01:00:00.000Z', 'MX');

test('Japanese yen has no decimals and Japanese rating text is understood', () => {
  const o = jp();
  assert.equal(o.status, 'complete');
  assert.equal(o.currency, 'JPY');
  assert.equal(o.priceCents, 2183100);
  assert.equal(o.referencePriceCents, 2898000);
  assert.equal(o.rating, 4.1);
  assert.equal(o.ratingsCount, 195);
  assert.equal(jp({ priceText: '￥21,831.5' }).status, 'mismatch');
});
test('Mexican pesos keep their own currency even though the symbol is $', () => {
  const o = mx();
  assert.equal(o.currency, 'MXN');
  assert.equal(o.priceCents, 235840);
  assert.equal(o.rating, 4.4);
  assert.equal(o.ratingsCount, 2022);
  assert.equal(mx({ priceText: 'US$129.99' }).status, 'mismatch');
  assert.equal(mx({ url: 'https://www.amazon.com/dp/B0DHKQXMF9' }).status, 'mismatch');
});
test('US and German money parsing is unchanged', () => {
  assert.equal(parse().currency, 'USD');
  assert.equal(parse({ priceText: 'MX$2,358.40' }).status, 'mismatch');
  const de = parseObservation('B0F2TF7RJP', '10115', base({ url: 'https://www.amazon.de/dp/B0F2TF7RJP', selectedAsin: 'B0F2TF7RJP', locationText: 'Liefern an Berlin 10115', priceText: '129,99 €', ratingText: '4,2 von 5 Sternen' }), '2026-10-13T01:00:00.000Z', 'DE');
  assert.equal(de.priceCents, 12999); assert.equal(de.currency, 'EUR'); assert.equal(de.rating, 4.2);
});
test('Japanese product points are recorded but never count as a promotion', () => {
  const o = jp({ pointsText: '218pt (1%)' });
  assert.equal(o.pointsText, '218pt (1%)');
  assert.equal(o.pointsRate, 1);
  assert.equal(o.activity, 'none');
  assert.deepEqual(o.promotionTypes, []);
  assert.equal(jp({ pointsText: '2,183pt (10%)' }).pointsRate, 10);
  assert.equal(jp().pointsRate, null);
});
test('Japanese and Mexican links are recognised', () => {
  assert.deepEqual(parseProductInput('https://www.amazon.co.jp/dp/B0DZ2D6P65 https://www.amazon.com.mx/dp/B0DXPXTD87 B0GDXV2KJ4', 'JP'), [
    { asin: 'B0DZ2D6P65', market: 'JP' }, { asin: 'B0DXPXTD87', market: 'MX' }, { asin: 'B0GDXV2KJ4', market: 'JP' },
  ]);
});
test('the collector can tell when a page shows another currency than the marketplace uses', () => {
  assert.equal(pageShowsMarketCurrency('$2,358.40', 'MX'), true);
  assert.equal(pageShowsMarketCurrency('US$129.99', 'MX'), false);
  assert.equal(pageShowsMarketCurrency('USD 129.99', 'MX'), false);
  assert.equal(pageShowsMarketCurrency('$129.99', 'DE'), false);
  assert.equal(pageShowsMarketCurrency('129,99 €', 'DE'), true);
  assert.equal(pageShowsMarketCurrency('￥21,831', 'JP'), true);
  assert.equal(pageShowsMarketCurrency('$129.99', 'US'), true);
});

test('a search link filtered to ASINs (p_78) adds every listed ASIN on that marketplace', () => {
  assert.deepEqual(parseProductInput('https://www.amazon.com/s?rh=p_78%3A%257CB0B5STCX1L%257CB08Z7Q5LCP%257CB09NPJZ7F6%257CB0F2F6K9RG%257CB0G343WHL6'),
    ['B0B5STCX1L', 'B08Z7Q5LCP', 'B09NPJZ7F6', 'B0F2F6K9RG', 'B0G343WHL6'].map(asin => ({ asin, market: 'US' })));
  assert.deepEqual(parseProductInput('https://www.amazon.de/s?rh=p_78:|B0HGG56797', 'US'), [{ asin: 'B0HGG56797', market: 'DE' }]);
  assert.throws(() => parseProductInput('https://www.amazon.com/s?k=music+stand+light'));
});

test('a deal countdown read on the page makes a limited-time deal a Lightning Deal and is kept with the record', () => {
  const lightning = parse({ dealTexts: ['Limited time deal'], dealSignals: ['-43%', 'Ends in 01:25:15', '200+ bought in past month'] });
  assert.deepEqual(lightning.promotionTypes, ['LD']); assert.equal(lightning.dealSignalText, 'Ends in 01:25:15');
  const broad = parse({ dealTexts: ['Limited time deal'], dealSignals: ['-43%'] });
  assert.deepEqual(broad.promotionTypes, ['LIMITED_DEAL']); assert.equal(broad.dealSignalText, '');
});

test('a free bonus item on the page is kept as a gift promotion without changing the price', () => {
  const gift = parse({ giftTexts: ['Free bonus item when you buy 1 select item(s) Claim free item'] });
  assert.deepEqual(gift.promotionTypes, ['GIFT']); assert.equal(gift.activity, 'active');
  assert.equal(gift.giftText, 'Free bonus item when you buy 1 select item(s) Claim free item');
  assert.equal(gift.estimatedPriceCents, null);
});
