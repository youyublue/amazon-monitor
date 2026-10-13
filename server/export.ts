import ExcelJS from 'exceljs';
import type { Currency, Product, DailyCell } from '../shared/types.ts';
import { marketConfig } from '../shared/markets.ts';
const numberFormats: Record<Currency, string> = { USD: '$#,##0.00', EUR: '€#,##0.00', JPY: '¥#,##0', MXN: '"MX$"#,##0.00' };
import { observedPromotionTypes, promotionLabels } from '../shared/promotions.ts';
import { displayPrice } from '../shared/pricing.ts';
import { bestEstimatedOffer } from '../shared/discounts.ts';
const labels = { active: '有活动', none: '未发现活动', unknown: '未知' };
export async function exportWorkbook(products: Product[], days: string[], cells: DailyCell[]) {
  const workbook = new ExcelJS.Workbook(); workbook.creator = 'ASIN 日记';
  const prices = workbook.addWorksheet('竞品活动', { views: [{ state: 'frozen', xSplit: 2, ySplit: 2 }] });
  const ratings = workbook.addWorksheet('竞品评分', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
  prices.mergeCells('A1:A2'); prices.getCell('A1').value = 'ASIN'; prices.mergeCells('B1:B2'); prices.getCell('B1').value = '商品';
  const fields = ['当天最低观察价（单项优惠估算）', '该次页面报价（页面币种）', '该次 Prime 活动价（页面币种）', '参考价类型', 'RRP/List/Typical 等参考价（页面币种）', '前台划线价', 'Coupon 原文', '最低单项优惠估算价（页面币种）', '活动状态 / Deal 原文', '活动类型', 'CODE／结账优惠原文', '最低价采集时间 / 状态'];
  for (let d = 0; d < days.length; d++) {
    const column = 3 + d * fields.length;
    prices.mergeCells(1, column, 1, column + fields.length - 1); prices.getCell(1, column).value = days[d];
    fields.forEach((field, i) => { prices.getCell(2, column + i).value = field; prices.getColumn(column + i).width = [4, 6, 7, 8, 9, 10, 11].includes(i) ? 32 : 21; });
  }
  ratings.addRow(['ASIN', '商品', '指标', ...days]);
  const map = new Map(cells.map(c => [`${c.asin}:${c.day}`, c]));
  for (const product of products) {
    const values: (string | number | null)[] = [product.asin, product.title || product.note || '尚未采集商品名'];
    const stars: (string | number | null)[] = [product.asin, product.title || product.note || '', '星级'];
    const counts: (string | number | null)[] = [null, null, '评价总数'];
    for (const day of days) {
      const cell = map.get(`${product.asin}:${day}`); const rating = cell?.selected; const o = cell?.lowestPrice || rating; const shown = o ? displayPrice(o) : null;
      const estimate = o ? bestEstimatedOffer(o) : null;
      const currentTypes = o ? observedPromotionTypes(o) : [];
      const earlier = (cell?.observedPromotions || []).filter(p => !currentTypes.includes(p.type));
      const earlierText = earlier.map(p => {
        const observedAt = new Date(p.observedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
        return `${promotionLabels[p.type]} ${observedAt}`;
      }).join('；');
      const note = !cell ? '未采集' : !o ? `采集异常：${cell.latest.error}` : `最低价采集于 ${new Date(o.capturedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}；${o.market === 'DE' ? '德国站' : '美国站'}；邮编 ${o.zip}；${o.currency || '币种未知'}${rating && rating.id !== o.id ? `；评分采集于 ${new Date(rating.capturedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}` : ''}${shown?.estimated ? `；${shown.label}，优惠不叠加，未验证结算` : ''}${o.missing.length ? '；部分字段缺失' : ''}${cell.latest.id !== o.id && !['complete', 'partial'].includes(cell.latest.status) ? '；后续采集异常' : ''}`;
      values.push(shown?.cents != null ? shown.cents / 100 : '未知', o?.priceCents != null ? o.priceCents / 100 : '未知', o?.memberPriceCents != null ? o.memberPriceCents / 100 : '—', o?.referencePriceLabel || '—', o?.referencePriceCents != null ? o.referencePriceCents / 100 : '—', o?.strikethroughPresent === true ? '有' : o?.strikethroughPresent === false ? '无划线价' : '未知', o?.couponText || (o?.activity === 'unknown' || !o ? '未知' : '未发现'), estimate ? estimate.cents / 100 : '—', o ? `${labels[o.activity]}${earlier.length && o.activity !== 'active' ? '（最低价记录；当天还观察到活动）' : ''}${o.dealText ? '：' + o.dealText : ''}` : '未知', o ? `${currentTypes.map(type => promotionLabels[type]).join(' · ') || '—'}${earlierText ? `；当日还观察到 ${earlierText}` : ''}` : '未知', [o?.codeText, o?.checkoutText].filter(Boolean).join(' · ') || '—', note);
      stars.push(rating?.rating ?? (cell ? '未知' : '未采集'));
      counts.push(rating?.ratingsCount != null ? rating.ratingsApproximate ? `${rating.ratingsRaw}（近似）` : rating.ratingsCount : cell ? '未知' : '未采集');
    }
    const row = prices.addRow(values); row.height = days.some(day => (map.get(`${product.asin}:${day}`)?.observedPromotions?.length || 0) > 1) ? 74 : 58;
    for (let d = 0; d < days.length; d++) {
      const cell = map.get(`${product.asin}:${days[d]}`);
      const currency = (cell?.lowestPrice || cell?.selected)?.currency;
      for (const offset of [0, 1, 2, 4, 7]) row.getCell(3 + d * fields.length + offset).numFmt = numberFormats[currency || marketConfig[product.market].currency];
    }
    const link = `https://${marketConfig[product.market].host}/dp/${product.asin}`; // People open these links; no forced page language.
    row.getCell(1).value = { text: product.asin, hyperlink: link };
    const a = ratings.addRow(stars); const b = ratings.addRow(counts);
    // Japanese product points are recorded per day but are not a promotion, so they get their own row.
    const last = product.market === 'JP'
      ? ratings.addRow([null, null, '积分原文', ...days.map(day => { const cell = map.get(`${product.asin}:${day}`); return cell?.selected?.pointsText || (cell ? '—' : '未采集'); })])
      : b;
    a.getCell(1).value = { text: product.asin, hyperlink: link };
    ratings.mergeCells(a.number, 1, last.number, 1); ratings.mergeCells(a.number, 2, last.number, 2);
    for (let col = 4; col <= days.length + 3; col++) { a.getCell(col).numFmt = '0.0'; b.getCell(col).numFmt = '#,##0'; ratings.getColumn(col).width = 23; }
    a.height = 27; b.height = 27;
  }
  for (const sheet of [prices, ratings]) {
    sheet.getColumn(1).width = 19; sheet.getColumn(2).width = 38; if (sheet === ratings) sheet.getColumn(3).width = 15;
    sheet.eachRow((row, rowNumber) => row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { name: 'Arial', size: 10, color: { argb: 'FF243B36' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFDDE5E1' } } };
      if (rowNumber <= (sheet === prices ? 2 : 1)) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF153C36' } }; cell.font = { ...cell.font, bold: true, color: { argb: 'FFFFFFFF' } }; row.height = 30; }
    }));
  }
  products.forEach((product, productIndex) => days.forEach((day, dayIndex) => {
    const cell = map.get(`${product.asin}:${day}`);
    const o = cell?.lowestPrice || cell?.selected;
    const firstColumn = 3 + dayIndex * fields.length;
    if (o?.strikethroughPresent === true && o.referencePriceCents != null) {
      const reference = prices.getCell(productIndex + 3, firstColumn + 4);
      reference.font = { ...reference.font, strike: true, color: { argb: 'FF6D7C72' } };
    } else if (o?.strikethroughPresent === false) {
      const absent = prices.getCell(productIndex + 3, firstColumn + 5);
      absent.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF0D8' } };
      absent.font = { ...absent.font, bold: true, color: { argb: 'FF914D0A' } };
    }
  }));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
