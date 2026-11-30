import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LingXing } from '../server/lingxing.ts';

test('LingXing clients share tool spacing and back off together after an HTTP 429', async () => {
  const starts: number[] = [];
  const response = (result: unknown) => Response.json({ result }, { headers: { 'Mcp-Session-Id': 'test-session' } });
  const mock: typeof fetch = async (_url, options) => {
    const request = JSON.parse(String(options?.body));
    if (request.method === 'initialize') return response({});
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 });
    starts.push(Date.now());
    if (starts.length === 3) return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
    return response({ content: [{ text: JSON.stringify({ code: 1, data: { list: [] } }) }] });
  };
  const logistics = new LingXing({ url: 'https://example.invalid/mcp', key: 'test-logistics' }, mock);
  const sales = new LingXing({ url: 'https://example.invalid/mcp', key: 'test-sales' }, mock);
  const results = await Promise.allSettled([logistics.call('get_my_sids', {}), sales.call('get_my_sids', {})]);
  assert.ok(results.some(result => result.status === 'rejected' && /已限流/.test(String(result.reason))));
  assert.equal(starts.length, 3);
  assert.ok(starts.slice(1).every((at, index) => at - starts[index] >= 990));
  await assert.rejects(sales.call('get_my_sids', {}), /已限流/);
  assert.equal(starts.length, 3);
});
