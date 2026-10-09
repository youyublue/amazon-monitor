import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supplementFromOcr } from '../server/ocr.ts';
import { parseObservation } from '../server/domain.ts';
import type { RawPage, OcrLine } from '../shared/types.ts';
const raw: RawPage = { url: 'https://www.amazon.com/dp/B0GGRSMXKN', selectedAsin: 'B0GGRSMXKN', title: 'Robot', image: null, locationText: 'New York 10001', priceText: '', ratingText: '', countText: '', couponTexts: [], dealTexts: [], availabilityText: '', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false };
const line = (text: string, x: number, y: number): OcrLine => ({ text, x, y, width: .1, height: .02, confidence: 1 });
test('OCR does not invent a decimal point for visually split Amazon prices', () => {
  const result = supplementFromOcr(raw, [line('$49999', .83, .45), line('4.1 *****V (6,283)', .46, .40)]);
  assert.equal(result.raw.priceText, '');
  assert.equal(result.raw.ratingText, '4.1 out of 5 stars');
  assert.equal(result.raw.countText, '6,283 ratings');
  assert.equal(result.sources.rating, 'ocr');
});
test('OCR uses labelled regular price, not the Prime price or recommendation prices', () => {
  const result = supplementFromOcr(raw, [line('Prime Member Price', .83, .27), line('$99.99', .83, .30), line('Regular Price', .83, .65), line('$136.99', .83, .69), line('$19.99', .3, .8)]);
  assert.equal(result.raw.priceText, '$136.99');
  assert.equal(result.raw.priceBasis, 'regular');
});
test('OCR never overwrites DOM values and ambiguous or low-confidence prices stay unavailable', () => {
  assert.equal(supplementFromOcr({ ...raw, priceText: '$129.99' }, [line('$99.99', .83, .3)]).raw.priceText, '$129.99');
  assert.equal(supplementFromOcr(raw, [line('$99.99', .83, .3), line('$89.99', .83, .4)]).raw.priceText, '');
  assert.equal(supplementFromOcr(raw, [{ ...line('$99.99', .83, .3), confidence: .5 }]).raw.priceText, '');
});
test('OCR recognizes the Prime Member Price label shown beside the buy box', () => {
  const result = supplementFromOcr(raw, [line('Prime Member Price', .82, .28), line('Regular Price', .82, .78)]);
  assert.deepEqual(result.raw.dealTexts, ['Prime Member Price']);
  assert.equal(result.sources.activity, 'ocr');
  assert.deepEqual(supplementFromOcr(raw, [line('Prime Member Price', .25, .28)]).raw.dealTexts, []);
});
test('OCR captures a visible checkout discount once, separate from claim codes and card offers', () => {
  const page = { ...raw, url: 'https://www.amazon.com/dp/B0GGRSMXKN', selectedAsin: 'B0GGRSMXKN', locationText: 'Los Angeles 90003', priceText: '$279.99', codeTexts: [], checkoutTexts: [] };
  const lines = [line('Save 39% at checkout Terms', .48, .51), line('Get a $50 Amazon Gift Card', .48, .43)];
  const result = supplementFromOcr(page, lines);
  assert.deepEqual(result.raw.checkoutTexts, ['Save 39% at checkout Terms']);
  assert.deepEqual(result.raw.codeTexts, []);
  assert.equal(result.sources.activity, 'ocr');
  const observation = parseObservation('B0GGRSMXKN', '90003', result.raw);
  assert.equal(observation.estimatedPriceCents, 17079);
  assert.deepEqual(observation.promotionTypes, ['CHECKOUT']);
  assert.deepEqual(supplementFromOcr({ ...page, checkoutTexts: ['Save 39% at checkout'] }, lines).raw.checkoutTexts, ['Save 39% at checkout']);
  assert.deepEqual(supplementFromOcr(page, [line('Save up to 39% at checkout', .48, .51)]).raw.checkoutTexts, []);
});
test('OCR captures Shop items checkout labels, including the earlier bullet form', () => {
  const page = { ...raw, checkoutTexts: [] };
  assert.deepEqual(supplementFromOcr(page, [line('Save 15% at checkout Shop items >', .48, .54)]).raw.checkoutTexts,
    ['Save 15% at checkout Shop items >']);
  assert.deepEqual(supplementFromOcr(page, [line('• Save 10% at checkout Shop items ›', .47, .57)]).raw.checkoutTexts,
    ['• Save 10% at checkout Shop items ›']);
});
test('OCR retains a German checkout offer once when the page already provided it', () => {
  const page = { ...raw, checkoutTexts: ['Spare 26 % an der Kasse'], codeTexts: [] };
  const result = supplementFromOcr(page, [line('Spare 26 % an der Kasse Bedingungen', .49, .62)]);
  assert.deepEqual(result.raw.checkoutTexts, ['Spare 26 % an der Kasse']);
  assert.deepEqual(result.raw.codeTexts, []);
  assert.deepEqual(supplementFromOcr({ ...page, checkoutTexts: [] }, [line('Spare 26 % an der Kasse Bedingungen', .49, .62)]).raw.checkoutTexts,
    ['Spare 26 % an der Kasse Bedingungen']);
});
