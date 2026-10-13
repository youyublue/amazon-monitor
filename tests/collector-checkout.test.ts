import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readProductPage } from '../server/collector.ts';
import { pageRules } from '../shared/markets.ts';

test('product page recognizes a checkout offer followed by Shop items', () => {
  const offer = { innerText: 'Save 15% at checkout Shop items >', getClientRects: () => [1] };
  const document = {
    querySelectorAll: (selector: string) => selector.startsWith('#centerCol ') ? [offer] : [],
    querySelector: () => null,
    body: { innerText: 'Product page' },
  };
  const raw = runInNewContext(`(${readProductPage.toString()})(${JSON.stringify(pageRules.US)})`, {
    document, location: { href: 'https://www.amazon.com/dp/B0FKH1RW65' },
    getComputedStyle: () => ({ visibility: 'visible', display: 'block' }),
  });
  assert.deepEqual([...raw.checkoutTexts], ['Save 15% at checkout Shop items >']);
});

test('German product page recognizes the exact checkout offer shown beside the selected item', () => {
  const offer = { innerText: 'Spare 26 % an der Kasse Bedingungen', getClientRects: () => [1] };
  const document = {
    querySelectorAll: (selector: string) => selector.startsWith('#centerCol ') ? [offer] : [],
    querySelector: () => null,
    body: { innerText: 'Product page' },
  };
  const raw = runInNewContext(`(${readProductPage.toString()})(${JSON.stringify(pageRules.DE)})`, {
    document, location: { href: 'https://www.amazon.de/dp/B0F2TF7RJP' },
    getComputedStyle: () => ({ visibility: 'visible', display: 'block' }),
  });
  assert.deepEqual([...raw.checkoutTexts], ['Spare 26 % an der Kasse Bedingungen']);
});
