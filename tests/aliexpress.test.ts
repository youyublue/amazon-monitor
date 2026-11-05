import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAliLinks, parseMoney, parseCoupons, bestCoupon, parseAliPage } from '../shared/aliexpress.ts';

test('links name their regional site and item id; other text is ignored', () => {
  assert.deepEqual(parseAliLinks('https://pl.aliexpress.com/item/1005011812252622.html\nhttps://pl.aliexpress.com/item/1005010131006429.html?spm=a2g0o\nhello'), [
    { site: 'pl', itemId: '1005011812252622' }, { site: 'pl', itemId: '1005010131006429' }]);
  assert.throws(() => parseAliLinks('https://fr.aliexpress.com/item/1005011942408200.html'), /暂不支持/);
  assert.throws(() => parseAliLinks('B0GDXV2KJ4'), /速卖通商品链接/);
});

test('złoty amounts use a decimal comma and may carry thousands spaces', () => {
  assert.equal(parseMoney('378,59zł', 'PLN'), 378.59);
  assert.equal(parseMoney(' Save 166,14zł', 'PLN'), 166.14);
  assert.equal(parseMoney('1 234,50 zł', 'PLN'), 1234.5);
  assert.equal(parseMoney('US $96.19', 'PLN'), null);
});

test('coupons are read with their threshold; the best one the price reaches is applied', () => {
  const coupons = parseCoupons(['65,00zł off on 365,00zł', '20,00zł off on 100,00zł', 'up to 3 x 126,20zł with no interest with card'], 'PLN');
  assert.deepEqual(coupons, [{ off: 65, min: 365, text: '65,00zł off on 365,00zł' }, { off: 20, min: 100, text: '20,00zł off on 100,00zł' }]);
  assert.equal(bestCoupon(378.59, coupons)?.off, 65);
  assert.equal(bestCoupon(300, coupons)?.off, 20);
  assert.equal(bestCoupon(50, coupons), null);
});

test('the Polish W90 Pro page gives price, 30-day lowest, coupon and the price after coupon', () => {
  const page = parseAliPage({ url: 'https://pl.aliexpress.com/item/1005011812252622.html', title: 'ILIFE W90 Pro Cordless Vacuum - AliExpress 6', image: 'https://ae01.alicdn.com/kf/x.jpg',
    lines: ['ILIFE W90 Pro Cordless Vacuum', '4.9', '378,59zł', ' Save 166,14zł', '30-day lowest price before the discount. 544,73zł ', 'Price includes VAT | No import charges', 'up to 3 x 126,20zł with no interest with card', '65,00zł off on 365,00zł', 'Color: ILFE W90 PRO'] }, 'pl');
  assert.equal(page.status, 'ok');
  assert.equal(page.title, 'ILIFE W90 Pro Cordless Vacuum');
  assert.equal(page.price, 378.59);
  assert.equal(page.lowest30, 544.73);
  assert.equal(page.coupon?.off, 65);
  assert.equal(page.finalPrice, 313.59);
  assert.equal(page.currency, 'PLN');
});

test('a slider page is a verification, never a price', () => {
  const page = parseAliPage({ url: 'https://pl.aliexpress.com/_____tmd_____/punish?x5secdata=abc', title: '验证码拦截', image: '', lines: ['Please slide to verify'] }, 'pl');
  assert.equal(page.status, 'verification');
  assert.equal(page.price, null);
});

test('a page without a price is unavailable, and without a coupon the price is the final price', () => {
  assert.equal(parseAliPage({ url: 'https://pl.aliexpress.com/item/1.html', title: 'x', image: '', lines: ['Sorry, this item is no longer available!'] }, 'pl').status, 'unavailable');
  const plain = parseAliPage({ url: 'https://pl.aliexpress.com/item/1.html', title: 'V20 - AliExpress', image: '', lines: ['234,19zł'] }, 'pl');
  assert.equal(plain.finalPrice, 234.19); assert.equal(plain.coupon, null);
});
