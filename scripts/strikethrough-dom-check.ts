import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readProductPage } from '../server/collector.ts';

const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
try {
  const page = await browser.newPage();
  const check = async (content: string, present: boolean | null, label?: string, text?: string) => {
    await page.setContent(`<input id="ASIN" value="B0GDXV2KJ4"><div id="productTitle">Test product</div><div id="nav-global-location-popover-link">New York 10001</div><div id="buybox"></div>${content}`);
    const raw = await page.evaluate(readProductPage);
    assert.equal(raw.strikethroughPresent, present);
    assert.equal(raw.referencePriceLabel, label);
    assert.equal(raw.referencePriceText, text || '');
  };
  const amount = (value: string, attributes = '') => `<span class="a-text-price" ${attributes}><span class="a-offscreen">${value}</span><span aria-hidden="true">${value}</span></span>`;
  const root = (content: string) => `<div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen">$204.99</span></span>${content}</div>`;
  await check(root(`<div>List Price: ${amount('$349.99', 'data-a-strike="true"')}</div><div>Or $51.25/2 weeks</div>`), true, 'List Price', '$349.99');
  await check(root(`<div>RRP: ${amount('€299.00', 'style="text-decoration:line-through"')}</div>`), true, 'RRP', '€299.00');
  await check(root(`<div>Recommended Retail Price: ${amount('$349.99', 'data-a-strike="true"')}</div>`), true, 'Recommended Retail Price', '$349.99');
  await check(root(`<div>Typical Price: ${amount('$219.99')}</div><div>Or $51.25/2 weeks</div>`), false);
  await check(root(`<div style="display:none">RRP: ${amount('$349.99', 'data-a-strike="true"')}</div>`), false);
  await check('<div id="corePriceDisplay_desktop_feature_div"></div>', null);
  await check('<div id="centerCol">No price block</div>', null);
  console.log('Strikethrough DOM checks passed: List Price, RRP, other labels, plain text, installment, hidden and missing price block');
} finally {
  await browser.close();
}
