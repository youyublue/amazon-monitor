import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { readProductPage } from '../server/collector.ts';
import { pageRules } from '../shared/markets.ts';
await mkdir('output/acceptance', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
const page = await browser.newPage({ viewport: { width: 1512, height: 1100 } });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
const errors: string[] = [];
page.on('pageerror', e => errors.push(e.message));
try {
  // Regression fixture from the live page: Amazon leaves .a-offscreen blank.
  await page.setContent('<span id="productTitle">Robot vacuum</span><input id="ASIN" value="B0GGRSMXKN"><div id="buybox">In stock</div><div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen"> </span><span class="a-price-symbol">$</span><span class="a-price-whole">499<span>.</span></span><span class="a-price-fraction">99</span></span><span class="a-price a-text-price"><span class="a-offscreen">$699.99</span></span></div>');
  assert.equal((await page.evaluate(readProductPage, pageRules.US)).priceText, '$499.99');
  await page.goto('http://127.0.0.1:4317', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '价格与活动', exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 17);
  await page.getByRole('textbox', { name: '搜索商品' }).fill('B0GDXV2KJ4');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByRole('button', { name: `B0GDXV2KJ4 ${today} 查看记录` }).click();
  const history = page.getByRole('dialog'); await history.waitFor();
  const latest = history.locator('.history-card').first();
  await latest.getByText('查看本次商品截图').click();
  await latest.locator('.evidence-image').waitFor();
  await page.waitForFunction(() => {
    const image = document.querySelector<HTMLImageElement>('.evidence-image');
    return Boolean(image?.complete && image.naturalWidth > 0);
  });
  assert.match(await history.innerText(), /普通买家价/);
  await history.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('textbox', { name: '搜索商品' }).fill('');
  await page.screenshot({ path: 'output/acceptance/interface-prices.png' });
  await page.getByRole('button', { name: '评分与评价', exact: true }).click();
  await page.getByRole('heading', { name: '评分与评价', exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 34);
  await page.screenshot({ path: 'output/acceptance/interface-ratings.png' });
  await page.getByRole('button', { name: '采集设置', exact: true }).click();
  const dialog = page.getByRole('dialog'); await dialog.waitFor();
  assert.equal(await dialog.getByLabel('美国配送邮编').inputValue(), '10001');
  assert.equal(await dialog.getByLabel('每日采集时间').inputValue(), '09:00');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: /关注清单/ }).click();
  for (const asin of ['B0H4PYWXWZ', 'B0F2TF7RJP', 'B0GTP9GG42', 'B0H3Z1CSKH']) {
    const germany = page.locator('.manage-row').filter({ hasText: asin });
    assert.match(await germany.innerText(), /德国站/);
    assert.equal(await germany.getByRole('button', { name: '启用', exact: true }).count(), 1);
  }
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'output/acceptance/interface-mobile.png' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  await writeFile('output/acceptance/ui-check.json', JSON.stringify({ passed: true, cases: ['visible price fallback', '17 products', 'search', 'history screenshot', '34 rating rows', 'persisted settings', 'four German ASINs paused', 'mobile overflow', 'no browser errors'] }, null, 2));
  console.log('UI and live-DOM regression checks passed');
} finally { await browser.close(); }
