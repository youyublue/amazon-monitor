import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { exportWorkbook } from '../server/export.ts';
import { failedObservation } from '../server/domain.ts';
import { Store } from '../server/store.ts';
test('Excel preserves numeric prices, approximate counts, missing values and distinct Prime pricing', async () => {
  const o = { ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', '2026-09-18T01:00:00Z'), id: 1, priceCents: 13699, memberPriceCents: 9999, referencePriceCents: 13799, referencePriceLabel: 'List Price' as const, strikethroughPresent: true, rating: 4.3, ratingsCount: 1800, ratingsApproximate: true, ratingsRaw: '1.8k', activity: 'active' as const, dealText: 'Prime Member Price', codeText: 'Use code SAVE5', error: null };
  const buffer = await exportWorkbook([{ asin: o.asin, market: 'US', title: 'Robot', image: null, active: true, removed: false, note: '', createdAt: o.capturedAt, brand: '', brandSource: '' }], ['2026-09-17', '2026-09-18'], [{ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1 }]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  assert.deepEqual(workbook.worksheets.map(s => s.name), ['竞品活动', '竞品评分']);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('O3').value, 99.99);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('P3').value, 136.99);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('Q3').value, 99.99);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('R3').value, 'List Price');
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('S3').value, 137.99);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('S3').font.strike, true);
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('T3').value, '有');
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('X3').value, 'Prime discount · 折扣 CODE');
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('Y3').value, 'Use code SAVE5');
  assert.equal(workbook.getWorksheet('竞品活动')!.getCell('C3').value, '未知');
  assert.equal(workbook.getWorksheet('竞品评分')!.getCell('E3').value, '1.8k（近似）');
  assert.equal(workbook.getWorksheet('竞品评分')!.getCell('E2').value, 4.3);
  assert.equal(workbook.getWorksheet('竞品评分')!.getCell('D3').value, '未采集');
});
test('Excel headline matches the coupon estimate displayed in the daily cell', async () => {
  const o = { ...failedObservation('B0DWX69JVG', '10001', '', 'complete', '2026-09-25T09:11:43Z'), id: 1, priceCents: 29999, currency: 'USD' as const, estimatedPriceCents: 24999, couponText: 'Apply $50 coupon', activity: 'active' as const, strikethroughPresent: false, missing: [], error: null };
  const buffer = await exportWorkbook([{ asin: o.asin, market: 'US', title: 'Robot', image: null, active: true, removed: false, note: '', createdAt: o.capturedAt, brand: '', brandSource: '' }], [o.day], [{ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1 }]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet('竞品活动')!;
  assert.equal(sheet.getCell('C3').value, 249.99);
  assert.equal(sheet.getCell('D3').value, 299.99);
  assert.equal(sheet.getCell('J3').value, 249.99);
  assert.equal(sheet.getCell('H3').value, '无划线价');
  assert.equal(sheet.getCell('H3').fill.type, 'pattern');
  assert.equal(sheet.getCell('H3').font.color?.argb, 'FF914D0A');
  assert.match(String(sheet.getCell('N3').value), /Coupon 估算，优惠不叠加，未验证结算/);
});
test('Excel keeps an automatic checkout discount separate from claim codes and the page quote', async () => {
  const o = { ...failedObservation('B0GZVZZJDL', '90003', '', 'complete', '2026-09-27T23:38:50.334Z'), id: 311, priceCents: 27999, currency: 'USD' as const, estimatedPriceCents: 17079, estimatedPriceSource: 'checkout' as const, checkoutText: 'Save 39% at checkout Terms', promotionTypes: ['CHECKOUT' as const], activity: 'active' as const, missing: [], error: null };
  const buffer = await exportWorkbook([{ asin: o.asin, market: 'US', title: 'ILIFE D90', image: null, active: true, removed: false, note: '', createdAt: o.capturedAt, brand: '', brandSource: '' }], [o.day], [{ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1 }]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet('竞品活动')!;
  assert.equal(sheet.getCell('C3').value, 170.79);
  assert.equal(sheet.getCell('D3').value, 279.99);
  assert.equal(sheet.getCell('L3').value, '结账优惠');
  assert.equal(sheet.getCell('M3').value, 'Save 39% at checkout Terms');
  assert.match(String(sheet.getCell('N3').value), /结账优惠估算，优惠不叠加，未验证结算/);
});
test('historical coupon plus checkout row exports the same daily minimum as the website', async () => {
  const store = new Store(':memory:'); const asin = 'B0HB8ZSCD2';
  try {
    store.addProducts([asin]);
    store.saveObservation({ ...failedObservation(asin, '90003', '', 'complete', '2026-10-05T01:00:00Z'), priceCents: 14999,
      currency: 'USD', couponText: 'Coupon: Apply $60 coupon Terms Save 41% at checkout Terms', checkoutText: 'Save 41% at checkout Terms',
      promotionTypes: ['COUPON', 'CHECKOUT'], activity: 'active', error: null });
    store.saveObservation({ ...failedObservation(asin, '90003', '', 'complete', '2026-10-05T03:00:00Z'), priceCents: 14999,
      currency: 'USD', activity: 'none', rating: 4.1, error: null });
    const buffer = await exportWorkbook(store.products(), ['2026-10-05'], store.daily('2026-10-05', '2026-10-05'));
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet('竞品活动')!;
    assert.equal(sheet.getCell('C3').value, 88.49);
    assert.equal(sheet.getCell('D3').value, 149.99);
    assert.equal(sheet.getCell('J3').value, 88.49);
    assert.equal(sheet.getCell('L3').value, 'Coupon · 结账优惠');
    assert.equal(workbook.getWorksheet('竞品评分')!.getCell('D2').value, 4.1);
  } finally { store.close(); }
});
test('German Excel row links to amazon.de and preserves an RRP strikethrough in euros', async () => {
  const o = { ...failedObservation('B0H4PYWXWZ', '10115', '', 'complete', '2026-09-18T01:00:00Z', 'DE'), id: 1, priceCents: 22900, referencePriceCents: 29900, referencePriceLabel: 'RRP', strikethroughPresent: true, currency: 'EUR' as const, missing: [], error: null };
  const buffer = await exportWorkbook([{ asin: o.asin, market: 'DE', title: 'S90', image: null, active: true, removed: false, note: '', createdAt: o.capturedAt, brand: '', brandSource: '' }], [o.day], [{ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1 }]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet('竞品活动')!;
  assert.deepEqual(sheet.getCell('A3').value, { text: o.asin, hyperlink: 'https://www.amazon.de/dp/B0H4PYWXWZ' });
  assert.equal(sheet.getCell('C3').numFmt, '€#,##0.00');
  assert.equal(sheet.getCell('F3').value, 'RRP');
  assert.equal(sheet.getCell('G3').value, 299);
  assert.equal(sheet.getCell('G3').numFmt, '€#,##0.00');
  assert.equal(sheet.getCell('H3').value, '有');
  assert.match(String(sheet.getCell('N3').value), /德国站；邮编 10115；EUR/);
});
test('Excel shows the earlier LD as the daily lowest while retaining its activity and latest rating', async () => {
  const store = new Store(':memory:'); const asin = 'B0GDXV2KJ4';
  try {
    store.addProducts([asin]);
    store.saveObservation({ ...failedObservation(asin, '10001', '', 'complete', '2026-09-18T01:00:00Z'), priceCents: 10821, currency: 'USD', activity: 'active', promotionTypes: ['LD'], dealText: 'Lightning Deal', error: null });
    store.saveObservation({ ...failedObservation(asin, '10001', '', 'complete', '2026-09-18T03:00:00Z'), priceCents: 12999, currency: 'USD', activity: 'none', rating: 4.5, error: null });
    const buffer = await exportWorkbook(store.products(), ['2026-09-18'], store.daily('2026-09-18', '2026-09-18'));
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet('竞品活动')!;
    assert.equal(sheet.getCell('C3').value, 108.21);
    assert.match(String(sheet.getCell('K3').value), /有活动：Lightning Deal/);
    assert.equal(sheet.getCell('L3').value, 'LD');
    assert.equal(workbook.getWorksheet('竞品评分')!.getCell('D2').value, 4.5);
    assert.match(String(sheet.getCell('N3').value), /评分采集于/);
  } finally { store.close(); }
});
test('Excel shows a historical Mexican Promoción as a broad promotion, with its original price', async () => {
  const store = new Store(':memory:'); const asin = 'B0DXPXTD87';
  try {
    store.addProducts([asin], { [asin]: 'MX' });
    store.saveObservation({ ...failedObservation(asin, '06600', '', 'complete', '2026-10-30T01:00:00Z', 'MX'),
      priceCents: 419900, currency: 'MXN', activity: 'active', promotionTypes: ['UNCLASSIFIED'], dealText: 'Promoción', error: null });
    const buffer = await exportWorkbook(store.products(), ['2026-10-30'], store.daily('2026-10-30', '2026-10-30'));
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet('竞品活动')!;
    assert.equal(sheet.getCell('C3').value, 4199);
    assert.equal(sheet.getCell('L3').value, '站内促销');
    assert.match(String(sheet.getCell('K3').value), /Promoción/);
  } finally { store.close(); }
});
test('Japanese rows use yen, link to amazon.co.jp and keep the points text', async () => {
  const o = { ...failedObservation('B0DZ2D6P65', '100-0001', '', 'complete', '2026-10-13T01:00:00Z', 'JP'), id: 1, priceCents: 2183100, currency: 'JPY' as const, pointsText: '218pt (1%)', pointsRate: 1, rating: 4.1, ratingsCount: 195, error: null };
  const buffer = await exportWorkbook([{ asin: o.asin, market: 'JP', title: 'ILIFE', image: null, active: true, removed: false, note: '', createdAt: o.capturedAt, brand: 'ILIFE', brandSource: 'auto' }], [o.day], [{ asin: o.asin, day: o.day, selected: o, latest: o, attempts: 1 }]);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const prices = workbook.getWorksheet('竞品活动')!; const ratings = workbook.getWorksheet('竞品评分')!;
  assert.equal(prices.getCell('C3').value, 21831);
  assert.equal(prices.getCell('C3').numFmt, '¥#,##0');
  assert.match(String((prices.getCell('A3').value as { hyperlink?: string })?.hyperlink || ''), /amazon\.co\.jp\/dp\/B0DZ2D6P65/);
  assert.equal(ratings.getCell('C4').value, '积分原文');
  assert.equal(ratings.getCell('D4').value, '218pt (1%)');
  assert.match(String(prices.getCell('N3').value), /日本站；邮编 100-0001；JPY/);
});
