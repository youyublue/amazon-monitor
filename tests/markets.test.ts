import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketConfig, marketFromHost, markets, productUrl } from '../shared/markets.ts';

test('every marketplace has one host, currency and default postal code', () => {
  assert.deepEqual(markets, ['US', 'DE', 'JP', 'MX']);
  assert.deepEqual(markets.map(m => marketConfig[m].currency), ['USD', 'EUR', 'JPY', 'MXN']);
  assert.deepEqual(markets.map(m => marketConfig[m].defaultZip), ['10001', '10115', '100-0001', '06600']);
  assert.equal(marketConfig.JP.fractionDigits, 0);
  assert.equal(marketConfig.MX.fractionDigits, 2);
  assert.ok(marketConfig.JP.zipPattern.test('100-0001'));
  assert.ok(!marketConfig.JP.zipPattern.test('1000001'));
  assert.ok(marketConfig.MX.zipPattern.test('06600'));
  // amazon.com began showing 'Continue shopping' to the headless browser too (2026-10-24).
  assert.equal(marketConfig.US.requiresVisible, true);
  assert.equal(marketConfig.DE.requiresVisible, true);
  assert.equal(marketConfig.JP.requiresVisible, false);
  assert.equal(marketConfig.MX.requiresVisible, true); // amazon.com.mx shows a 'Continuar a Compras' interstitial to headless Chrome (live check 2026-10-13)
});
test('hosts map back to their marketplace with or without www', () => {
  assert.equal(marketFromHost('www.amazon.co.jp'), 'JP');
  assert.equal(marketFromHost('amazon.com.mx'), 'MX');
  assert.equal(marketFromHost('www.amazon.com'), 'US');
  assert.equal(marketFromHost('amazon.de'), 'DE');
  assert.equal(marketFromHost('www.amazon.co.uk'), null);
  assert.equal(marketFromHost('evil-amazon.com'), null);
});
test('product URLs pin the page language so parsing rules match', () => {
  assert.equal(productUrl('US', 'B0GDXV2KJ4'), 'https://www.amazon.com/dp/B0GDXV2KJ4?language=en_US');
  assert.equal(productUrl('JP', 'B0DZ2D6P65'), 'https://www.amazon.co.jp/dp/B0DZ2D6P65?language=ja_JP');
  assert.equal(productUrl('MX', 'B0DXPXTD87'), 'https://www.amazon.com.mx/dp/B0DXPXTD87?language=es_MX');
  assert.equal(productUrl('DE', 'B0F2TF7RJP'), 'https://www.amazon.de/dp/B0F2TF7RJP?language=de_DE');
});
