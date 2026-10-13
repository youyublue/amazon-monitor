import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readProductPage } from '../server/collector.ts';
import { pageRules } from '../shared/markets.ts';

const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
try {
  const page = await browser.newPage();
  const check = async (content: string, present: boolean | null, label?: string, text?: string, rules = pageRules.US) => {
    await page.setContent(`<input id="ASIN" value="B0GDXV2KJ4"><div id="productTitle">Test product</div><div id="nav-global-location-popover-link">New York 10001</div><div id="buybox"></div>${content}`);
    const raw = await page.evaluate(readProductPage, rules);
    assert.equal(raw.strikethroughPresent, present);
    assert.equal(raw.referencePriceLabel, label);
    assert.equal(raw.referencePriceText, text || '');
  };
  const amount = (value: string, attributes = '') => `<span class="a-text-price" ${attributes}><span class="a-offscreen">${value}</span><span aria-hidden="true">${value}</span></span>`;
  const root = (content: string) => `<div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen">$204.99</span></span>${content}</div>`;
  await check(root(`<div>List Price: ${amount('$349.99', 'data-a-strike="true"')}</div><div>Or $51.25/2 weeks</div>`), true, 'List Price', '$349.99');
  await check(root(`<div>RRP: ${amount('€299.00', 'style="text-decoration:line-through"')}</div>`), true, 'RRP', '€299.00', pageRules.DE);
  await check(root(`<div>Recommended Retail Price: ${amount('$349.99', 'data-a-strike="true"')}</div>`), true, 'Recommended Retail Price', '$349.99');
  await check(root(`<div>Typical Price: ${amount('$219.99')}</div><div>Or $51.25/2 weeks</div>`), false);
  await check(root(`<div style="display:none">RRP: ${amount('$349.99', 'data-a-strike="true"')}</div>`), false);
  await check('<div id="corePriceDisplay_desktop_feature_div"></div>', null);
  await check('<div id="centerCol">No price block</div>', null);
  // Japanese and Mexican price blocks: no .a-offscreen text, yen without decimals, local reference labels,
  // product points inside the price block and a site-wide points banner that must be ignored.
  const parts = (symbol: string, whole: string, fraction = '') => `<span class="a-price"><span class="a-offscreen"> </span><span aria-hidden="true"><span class="a-price-symbol">${symbol}</span><span class="a-price-whole">${whole}</span>${fraction ? `<span class="a-price-fraction">${fraction}</span>` : ''}</span></span>`;
  await page.setContent(`<input id="ASIN" value="B0DZ2D6P65"><div id="productTitle">ILIFE</div><div id="buybox"></div><div id="couponsInBuybox_feature_div">エントリー プライム会員なら買えば買うほどポイントアップ</div><div id="corePriceDisplay_desktop_feature_div">${parts('￥', '21,831')}<div>参考価格: ${amount('￥28,980', 'data-a-strike="true"')}</div><div>218pt (1%)</div></div><table id="prodDetails"><tr><th>Amazon 売れ筋ランキング</th><td>ホーム＆キッチン - 7,126位 ロボット型クリーナー - 13位</td></tr></table>`);
  const jp = await page.evaluate(readProductPage, pageRules.JP);
  assert.equal(jp.priceText, '￥21,831'); assert.equal(jp.referencePriceLabel, '参考価格'); assert.equal(jp.referencePriceText, '￥28,980');
  assert.equal(jp.pointsText, '218pt (1%)'); assert.match(jp.bsrText || '', /ロボット型クリーナー - 13位/);
  await page.setContent(`<input id="ASIN" value="B0DHKQXMF9"><div id="productTitle">Tapo</div><div id="buybox"></div><div id="corePriceDisplay_desktop_feature_div">${parts('$', '2,358.', '40')}<div>Precio anterior: ${amount('$3,209.51', 'data-a-strike="true"')}</div></div>`);
  const mx = await page.evaluate(readProductPage, pageRules.MX);
  assert.equal(mx.priceText, '$2,358.40'); assert.equal(mx.referencePriceLabel, 'Precio anterior'); assert.equal(mx.pointsText, '');
  // Prime-only sale in Japan: the buy box has a Prime row and a "非セール価格" (regular) row.
  await page.setContent(`<input id="ASIN" value="B0DZ2D6P65"><div id="productTitle">ILIFE</div><div id="buybox"><div class="a-accordion-row-container" id="primeSavingsUpsellAccordionRow">取引価格 ${parts('￥', '21,831')} このセールはAmazonプライム会員限定です。</div><div class="a-accordion-row-container" data-a-accordion-row-name="regular">非セール価格 ${parts('￥', '28,980')} ポイント: 580pt (2%)</div></div><div id="corePriceDisplay_desktop_feature_div">${parts('￥', '21,831')}</div>`);
  const jpPrime = await page.evaluate(readProductPage, pageRules.JP);
  assert.equal(jpPrime.priceBasis, 'regular'); assert.equal(jpPrime.priceText, '￥28,980'); assert.equal(jpPrime.memberPriceText, '￥21,831');
  // Mexico (live 2026-10-13): Prime-only price with a "Precio sin oferta" regular row and an installment amount nearby.
  await page.setContent(`<input id="ASIN" value="B0DXPXTD87"><div id="productTitle">ILIFE</div><div id="buybox"><div class="a-accordion-row-container" id="primeSavingsUpsellAccordionRow">Precio para miembros Prime ${parts('$', '4,799.', '00')}</div><div class="a-accordion-row-container" data-a-accordion-row-name="regular">Precio sin oferta ${parts('$', '5,998.', '00')}</div></div><div id="corePriceDisplay_desktop_feature_div">${parts('$', '4,799.', '00')}<div>Precio de lista: ${amount('$5,998.00', 'data-a-strike="true"')}</div></div>`);
  const mxPrime = await page.evaluate(readProductPage, pageRules.MX);
  assert.equal(mxPrime.priceText, '$5,998.00'); assert.equal(mxPrime.memberPriceText, '$4,799.00'); assert.equal(mxPrime.referencePriceLabel, 'Precio de lista');
  console.log('Strikethrough DOM checks passed: List Price, RRP, other labels, plain text, installment, hidden and missing price block; JP and MX price blocks');
} finally {
  await browser.close();
}
