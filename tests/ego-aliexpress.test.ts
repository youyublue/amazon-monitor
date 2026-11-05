import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { EgoAliClient, aliShotPattern, handOffScript, heldScript, visitScript } from '../server/ego-aliexpress.ts';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const out = (value: unknown) => `log\n__STARMAP_EGO__${JSON.stringify(value)}\n`;

test('the scripts are valid JS, use their own space and set the site currency before the visit', () => {
  for (const script of [visitScript('星图采集', 'pl', '1005011812252622', '/tmp/a.png'), handOffScript('星图采集', 'pl', '1'), heldScript('星图采集')]) assert.doesNotThrow(() => new AsyncFunction(script));
  const visit = visitScript('星图采集', 'pl', '1005011812252622', '/tmp/a.png');
  assert.match(visit, /星图速卖通-星图采集/);
  assert.ok(visit.indexOf('c_tp=PLN') < visit.indexOf('page.goto'));
  assert.match(visit, /https:\/\/pl\.aliexpress\.com\/item\/1005011812252622\.html/);
});

test('a visit returns the parsed page and a screenshot name; a slider screenshot is dropped', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ali-'));
  try {
    const client = new EgoAliClient(dir, () => '星图采集');
    client.run = async () => out({ raw: { url: 'https://pl.aliexpress.com/item/1.html', title: 'W90 - AliExpress', image: '', lines: ['378,59zł', '65,00zł off on 365,00zł'] } });
    const ok = await client.visit('pl', '1005011812252622');
    assert.equal(ok.page.finalPrice, 313.59); assert.match(ok.shot!, aliShotPattern);
    client.run = async () => out({ raw: { url: 'https://pl.aliexpress.com/_____tmd_____/punish?x', title: '验证码拦截', image: '', lines: [] } });
    const blocked = await client.visit('pl', '1005011812252622');
    assert.equal(blocked.page.status, 'verification'); assert.equal(blocked.shot, null);
    client.run = async () => out({ handedOff: true });
    assert.equal((await client.visit('pl', '1')).page.status, 'verification');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('closing ends only the AliExpress space and never fails', async () => {
  const client = new EgoAliClient('/tmp', () => '星图采集');
  const scripts: string[] = [];
  client.run = async (s: string) => { scripts.push(s); throw new Error('ego not running'); };
  await client.close();
  assert.match(scripts[0], /星图速卖通-星图采集/); assert.match(scripts[0], /finish\(\{ keep: \[\] \}\)/);
  assert.equal(existsSync('/tmp/never'), false);
});
