# 多站点价格监控 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在美国站、德国站之外支持日本站（JP）和墨西哥站（MX）的价格监控，并把每日总览改为“站点标签 + 我方/竞品子表”。

**Architecture:** 新建 `shared/markets.ts` 集中每个站点的域名、币种、语言、邮编、页面文字规则和榜单名；服务端解析、采集器、商品添加、导出和前端都从这里取站点差异，替换散落的 `market === 'DE'` 判断。设置里的邮编改为按站点保存，旧字段自动迁移。前端按站点分标签、站内分我方/竞品两张表。

**Tech Stack:** Node.js 24（原生 TypeScript 执行、`node:sqlite`、`node --test`）、Express 5、React 19 + Vite 7、Playwright 1.63（`channel: 'chrome'`）、ExcelJS。

**Spec:** `docs/superpowers/specs/2026-10-13-multi-market-price-monitoring-design.md`

## Global Constraints

- 站点：`US`（amazon.com）、`DE`（amazon.de）、`JP`（amazon.co.jp）、`MX`（amazon.com.mx）。
- 币种：US=USD、DE=EUR、JP=JPY（0 位小数）、MX=MXN；**币种按站点判定，不按符号**（MX 页面的 `$` 是 MXN）。
- 金额一律以“金额 × 100”存入 `priceCents` 等字段（JPY 21,831 → 2183100）。
- 默认邮编：US `90003`（保留用户现有设置，新库默认仍 `10001`）、DE `10115`、JP `100-0001`、MX `06600`；格式：US/DE/MX `^\d{5}$`，JP `^\d{3}-\d{4}$`。
- 我方品牌固定 `ILIFE`、`EASINE`；日本店铺名 `アイライフ(Ilife)` 取括号内英文名。
- 日本站积分只记录原文与比例（`pointsText`、`pointsRate`），**不进入 `promotionTypes`、不影响 `activity`、不参与估算价**。
- 活动分类只在页面明确写出类型时归类，否则 `UNCLASSIFIED`；JP/MX 不做 Coupon/CODE/结账优惠估算价。
- 关注上限：每个站点 50 个，独立计数。
- 新品评论仍只支持 US、DE。
- 美德两站现有采集与展示口径不变（唯一行为变化：德国站商品页 URL 增加 `?language=de_DE`，见 Task 5）。
- `data/` 不提交、不删除；验证用临时数据库/目录。不在 4317 端口另起服务；预览用 4318 + 数据库副本。
- 提交前 `npm run check` 通过；提交信息末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`；仅在用户同意后提交（见 `AGENTS.md`）。

## Review Focus

- 墨西哥站页面价格 `$2,358.40` 被当作美元：必须记为 MXN；若页面切成美元（出现 `US$`/`USD`），记 mismatch 而不是 MXN。（Task 3 测试）
- 日本站价格没有小数、`.a-offscreen` 为空：`￥21,831` 必须解析为 2183100，`￥21,831.5` 这类异常写法不得静默解析。（Task 3 测试）
- 旧设置只有 `zip`/`deZip`，旧 run 快照也只有这两个字段：升级后续跑中断任务、重采失败 ASIN 时必须拿到正确邮编，而不是 `undefined`。（Task 2 测试）
- 日本站全站积分横幅（`エントリー…ポイントアップ`）不得记为商品积分；1% 默认积分照常记录但不算活动。（Task 3 单元测试覆盖“不算活动”；横幅排除依赖页面结构，由 Task 11 实采核对 B0DZ2D6P65——该页实测同时有横幅——确认 `points` 只出现 `数字pt (N%)`）
- 某站点已满 50 个时，添加另一站点商品仍应成功；恢复已移除商品计入其站点上限。（Task 7 测试）

---

## 文件结构

| 文件 | 职责 | 动作 |
|---|---|---|
| `shared/markets.ts` | 站点注册表：域名、币种、语言、邮编、文字规则、榜单名、标签 | 新建 |
| `shared/types.ts` | `Market` 扩为 4 站；`Currency`；`Settings.zips`；观察新增积分字段 | 修改 |
| `shared/reviews.ts` | 新增 `ReviewMarket = 'US' \| 'DE'`，评论模块改用它 | 修改 |
| `shared/catalog.ts` | 品牌、BSR 解析补日语西语；榜单名与排序取自站点表；新增 `tableProducts` | 修改 |
| `shared/promotions.ts` / `availability.ts` / `discounts.ts` | 关键词按站点补齐；JP/MX 不估算 | 修改 |
| `server/domain.ts` | 金额、评分、评价数、站点校验、积分解析按站点；`parseProductInput` 支持 4 站 | 修改 |
| `server/settings.ts` | `zipFor`、旧设置迁移、设置校验（从 domain/store 抽出） | 新建 |
| `server/collector.ts` | 页面读取接收站点规则；浏览器配置、URL、Cookie、邮编、币种切换按站点 | 修改 |
| `server/queue.ts` | 邮编取 `zipFor`；验证暂停按 `requiresVisible` | 修改 |
| `server/store.ts` | 每站点 50 个上限；添加时可带品牌 | 修改 |
| `server/index.ts` | 添加接口带品牌；导出按站点+表筛选；`marketsVersion` | 修改 |
| `server/export.ts` | 链接、金额格式按站点；评分表增加“积分原文”行 | 修改 |
| `src/main.tsx` / `src/style.css` | 站点标签、我方/竞品子表、添加对话框品牌、4 站邮编设置、积分显示 | 修改 |
| `src/reviews.tsx` | 改用 `ReviewMarket` | 修改 |
| `scripts/market-check.ts` | 用临时目录实采指定站点 ASIN，打印逐项结果 | 新建 |
| `tests/markets.test.ts`、`tests/settings.test.ts` | 新模块测试 | 新建 |
| `使用说明.md`、`AGENTS.md`、spec | 文档 | 修改 |

---

### Task 1: 站点注册表与类型

**Files:**
- Create: `shared/markets.ts`
- Modify: `shared/types.ts`（`Market`、`Observation.currency`）、`shared/reviews.ts`、`server/review-store.ts:11-13,66`、`server/review-domain.ts:4`、`server/product-images.ts:27`、`src/reviews.tsx:10-11,59`
- Test: `tests/markets.test.ts`

**Interfaces:**
- Produces:
  - `type Market = 'US' | 'DE' | 'JP' | 'MX'`；`type Currency = 'USD' | 'EUR' | 'JPY' | 'MXN'`
  - `markets: readonly Market[]`（顺序 US、DE、JP、MX）
  - `marketConfig: Record<Market, MarketConfig>`，`MarketConfig` 字段见下方代码
  - `marketFromHost(host: string): Market | null`
  - `productUrl(market: Market, asin: string): string`（带语言参数，DE 在 Task 5 才加）
  - `type ReviewMarket = 'US' | 'DE'`（`shared/reviews.ts`）

- [ ] **Step 1: 写失败测试** `tests/markets.test.ts`

```ts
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
  assert.equal(marketConfig.DE.requiresVisible, true);
  assert.equal(marketConfig.JP.requiresVisible, false);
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
  assert.equal(productUrl('DE', 'B0F2TF7RJP'), 'https://www.amazon.de/dp/B0F2TF7RJP');
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/markets.test.ts`
Expected: FAIL，`Cannot find module '../shared/markets.ts'`

- [ ] **Step 3: 实现** `shared/markets.ts`

```ts
import type { Currency, Market } from './types.ts';

// One entry per Amazon marketplace. Every marketplace-specific rule lives here so
// collectors, parsers, exports and the UI never branch on market codes directly.
export interface MarketConfig {
  code: Market; label: string; shortLabel: string;
  host: string; currency: Currency; fractionDigits: 0 | 2;
  language: string | null; locale: string; timezoneId: string;
  profileDir: string; requiresVisible: boolean;
  defaultZip: string; zipPattern: RegExp; zipHint: string;
  cookieRejectLabel: string | null;
  roboticCategories: string[];
}
export const markets: readonly Market[] = ['US', 'DE', 'JP', 'MX'];
export const marketConfig: Record<Market, MarketConfig> = {
  US: { code: 'US', label: '美国站', shortLabel: '美国', host: 'www.amazon.com', currency: 'USD', fractionDigits: 2, language: 'en_US', locale: 'en-US', timezoneId: 'America/New_York', profileDir: 'browser-profile', requiresVisible: false, defaultZip: '10001', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 90003', cookieRejectLabel: null, roboticCategories: ['Robotic Vacuums'] },
  DE: { code: 'DE', label: '德国站', shortLabel: '德国', host: 'www.amazon.de', currency: 'EUR', fractionDigits: 2, language: null, locale: 'de-DE', timezoneId: 'Europe/Berlin', profileDir: 'browser-profile-de', requiresVisible: true, defaultZip: '10115', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 10115', cookieRejectLabel: 'Ablehnen', roboticCategories: ['Staubsaugroboter', 'Saugroboter', 'Staubsauger-Roboter'] },
  JP: { code: 'JP', label: '日本站', shortLabel: '日本', host: 'www.amazon.co.jp', currency: 'JPY', fractionDigits: 0, language: 'ja_JP', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', profileDir: 'browser-profile-jp', requiresVisible: false, defaultZip: '100-0001', zipPattern: /^\d{3}-\d{4}$/, zipHint: '7 位数字带连字符，如 100-0001', cookieRejectLabel: null, roboticCategories: ['ロボット型クリーナー', 'ロボット掃除機'] },
  MX: { code: 'MX', label: '墨西哥站', shortLabel: '墨西哥', host: 'www.amazon.com.mx', currency: 'MXN', fractionDigits: 2, language: 'es_MX', locale: 'es-MX', timezoneId: 'America/Mexico_City', profileDir: 'browser-profile-mx', requiresVisible: false, defaultZip: '06600', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 06600', cookieRejectLabel: null, roboticCategories: ['Robots Aspiradores', 'Aspiradoras Robot'] },
};
export function marketFromHost(host: string): Market | null {
  const bare = host.toLowerCase().replace(/^www\./, '');
  return markets.find(m => marketConfig[m].host.replace(/^www\./, '') === bare) ?? null;
}
export function productUrl(market: Market, asin: string): string {
  const config = marketConfig[market];
  return `https://${config.host}/dp/${asin}${config.language ? `?language=${config.language}` : ''}`;
}
export const isMarket = (value: unknown): value is Market => typeof value === 'string' && (markets as readonly string[]).includes(value);
```

- [ ] **Step 4: 修改类型**

`shared/types.ts`：
```ts
export type Market = 'US' | 'DE' | 'JP' | 'MX';
export type Currency = 'USD' | 'EUR' | 'JPY' | 'MXN';
```
并把 `Observation.currency` 改为 `currency: Currency | null`，`DailyPromotion.currency` 已引用 `Observation['currency']` 无需改。

`shared/reviews.ts` 增加 `export type ReviewMarket = 'US' | 'DE';`，把 `ReviewTarget.market`、`ReviewRun.market` 改为 `ReviewMarket`。`server/review-store.ts` 中 `reviewMarket()` 返回类型、`updateTargetDetails`/`updateTargetImage` 的参数改为 `ReviewMarket`；`server/review-domain.ts` 的 `reviewHost(market: ReviewMarket)`；`server/product-images.ts:26` 的 `cacheReviewProductImage(..., market: ReviewMarket, ...)`；`server/review-images.ts`、`server/review-queue.ts`、`server/review-collector.ts` 中评论相关的 `Market` 改为 `ReviewMarket`；`src/reviews.tsx` 中 `Market` 改为 `ReviewMarket`。

- [ ] **Step 5: 运行测试与类型检查**

Run: `node --test tests/markets.test.ts && npx tsc --noEmit`
Expected: PASS；tsc 若报 `Record<Market, …>` 缺键或 `'US' | 'DE'` 比较，逐处改用 `ReviewMarket` 或 `marketConfig`，不得加 `as any`。

- [ ] **Step 6: 全量检查并提交**

Run: `npm run check` → 全部通过
```bash
git add shared/markets.ts shared/types.ts shared/reviews.ts server/review-*.ts server/product-images.ts src/reviews.tsx tests/markets.test.ts
git commit -m "refactor: add marketplace registry for US, DE, JP and MX"
```

---

### Task 2: 按站点保存邮编

**Files:**
- Create: `server/settings.ts`
- Modify: `shared/types.ts`（`Settings`）、`server/domain.ts:51-54`（删除 `validateSettings`，改从 settings.ts 导出）、`server/store.ts:11,37-38`、`server/queue.ts:59`、`server/collector.ts:278`、`src/main.tsx` 设置对话框
- Test: `tests/settings.test.ts`

**Interfaces:**
- Consumes: `marketConfig`、`markets`、`isMarket`（Task 1）
- Produces:
  - `Settings` 增加 `zips: Record<Market, string>`；保留 `zip`、`deZip` 字段（只读兼容，写入时与 `zips.US`/`zips.DE` 同步）
  - `zipFor(settings: Partial<Settings>, market: Market): string`
  - `normalizeSettings(stored: Partial<Settings>): Settings`（读旧设置时补齐）
  - `validateSettings(value: unknown): Settings`（从 `server/domain.ts` 迁入，`server/domain.ts` 改为 `export { validateSettings } from './settings.ts'` 以保持现有 import 可用）

- [ ] **Step 1: 写失败测试** `tests/settings.test.ts`

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, validateSettings, zipFor } from '../server/settings.ts';

const base = { time: '07:00', priceIntervalHours: 2 as const, enabled: true, silent: true, timezone: 'Asia/Shanghai' as const };

test('old settings with only zip and deZip gain JP and MX defaults', () => {
  const s = normalizeSettings({ ...base, zip: '90003', deZip: '10115' });
  assert.deepEqual(s.zips, { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' });
  assert.equal(s.zip, '90003'); assert.equal(s.deZip, '10115');
});
test('old run snapshots without zips still resolve every marketplace', () => {
  const snapshot = { ...base, zip: '90003', deZip: '10117' };
  assert.equal(zipFor(snapshot, 'US'), '90003');
  assert.equal(zipFor(snapshot, 'DE'), '10117');
  assert.equal(zipFor(snapshot, 'JP'), '100-0001');
  assert.equal(zipFor({ ...snapshot, zips: { US: '90003', DE: '10117', JP: '150-0001', MX: '01000' } }, 'MX'), '01000');
});
test('validation checks each marketplace format and keeps legacy fields in sync', () => {
  const ok = validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' } });
  assert.equal(ok.zip, '90003'); assert.equal(ok.deZip, '10115');
  assert.throws(() => validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '1000001', MX: '06600' } }), /日本/);
  assert.throws(() => validateSettings({ ...base, zips: { US: '90003', DE: '10115', JP: '100-0001' } }), /墨西哥/);
  const legacy = validateSettings({ ...base, zip: '90003', deZip: '10115' });
  assert.equal(legacy.zips.JP, '100-0001');
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/settings.test.ts`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现** `server/settings.ts`

```ts
import type { Market, Settings } from '../shared/types.ts';
import { isMarket, marketConfig, markets } from '../shared/markets.ts';

const legacyZip = (s: Partial<Settings>, market: Market) => market === 'US' ? s.zip : market === 'DE' ? s.deZip : undefined;
// Run snapshots written before per-market postal codes only carry zip/deZip.
export function zipFor(settings: Partial<Settings>, market: Market): string {
  return settings.zips?.[market] || legacyZip(settings, market) || marketConfig[market].defaultZip;
}
export function normalizeSettings(stored: Partial<Settings>): Settings {
  const zips = Object.fromEntries(markets.map(m => [m, zipFor(stored, m)])) as Record<Market, string>;
  return { zip: zips.US, deZip: zips.DE, time: stored.time ?? '09:00', priceIntervalHours: stored.priceIntervalHours ?? 2, enabled: stored.enabled ?? true, silent: stored.silent ?? true, timezone: 'Asia/Shanghai', zips };
}
export function validateSettings(value: unknown): Settings {
  const s = value as Partial<Settings>;
  if (!s || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '') || ![1, 2, 4, 24].includes(s.priceIntervalHours ?? 2) || typeof s.enabled !== 'boolean' || typeof s.silent !== 'boolean') throw new Error('时间须为 HH:mm，巡检间隔和采集模式须明确选择');
  const zips = s.zips ?? { US: s.zip, DE: s.deZip };
  for (const market of markets) {
    const zip = (zips as Partial<Record<Market, string>>)[market] ?? (s.zips ? undefined : marketConfig[market].defaultZip);
    if (typeof zip !== 'string' || !marketConfig[market].zipPattern.test(zip)) throw new Error(`${marketConfig[market].label}配送邮编格式不正确：${marketConfig[market].zipHint}`);
  }
  if (Object.keys(zips).some(key => !isMarket(key))) throw new Error('邮编站点不正确');
  return normalizeSettings({ ...s, zips: zips as Record<Market, string> });
}
```

`shared/types.ts` 的 `Settings` 增加 `zips: Record<Market, string>;`。

- [ ] **Step 4: 接入**

- `server/domain.ts`：删除原 `validateSettings` 函数体，加 `export { validateSettings } from './settings.ts';`。
- `server/store.ts`：`defaults` 增加 `zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }`；`settings()` 改为 `return normalizeSettings(row ? { ...defaults, ...JSON.parse(String(row.value)) } : defaults);`（import `normalizeSettings`）。
- `server/queue.ts:59`：`product.market === 'DE' ? run.settings.deZip : run.settings.zip` → `zipFor(run.settings, product.market)`。
- `server/collector.ts:278`：`const zip = zipFor(settings, market);`。
- `src/main.tsx` 设置对话框：把“美国配送邮编”“德国配送邮编”两个 label 替换为：

```tsx
{markets.map(m => <label className="field-label" key={m}>{marketConfig[m].label}配送邮编<input value={settings.zips[m]} required onChange={e => setSettings({ ...settings, zips: { ...settings.zips, [m]: e.target.value } })} pattern={marketConfig[m].zipPattern.source.replace(/^\^|\$$/g, '')} aria-label={`${marketConfig[m].label}配送邮编`}/><small>{marketConfig[m].zipHint}</small></label>)}
```
（`import { markets, marketConfig } from '../shared/markets';`）。勾选框文案“静默采集美国站价格…（德国站价格使用可见 Chrome）”保持。

- [ ] **Step 5: 运行测试**

Run: `node --test tests/settings.test.ts tests/store.test.ts tests/queue.test.ts && npx tsc --noEmit`
Expected: PASS。`tests/store.test.ts` 中断言 settings 结构的用例若因多了 `zips` 失败，改为断言 `zips` 正确，不删用例。

- [ ] **Step 6: 全量检查并提交**

```bash
npm run check
git add server/settings.ts server/domain.ts server/store.ts server/queue.ts server/collector.ts shared/types.ts src/main.tsx tests/settings.test.ts tests/store.test.ts
git commit -m "feat: store delivery postal codes per marketplace"
```

---

### Task 3: 按站点解析金额、评分、评价数和积分

**Files:**
- Modify: `server/domain.ts:55-118`（`failedObservation`、`readMoney`、`parseObservation`）、`shared/types.ts`（`RawPage.pointsText?`、`Observation.pointsText?`、`Observation.pointsRate?`）
- Test: `tests/domain.test.ts`

**Interfaces:**
- Consumes: `marketConfig`、`marketFromHost`
- Produces: `parseObservation(asin, zip, raw, capturedAt, market)` 签名不变；新增字段 `pointsText: string`、`pointsRate: number | null`；`readMoney(text, market)` 返回 `{ cents, currency: Currency } | null`

- [ ] **Step 1: 写失败测试**（追加到 `tests/domain.test.ts`，复用文件顶部 `base()`）

```ts
const jp = (change: Partial<RawPage> = {}) => parseObservation('B0DZ2D6P65', '100-0001', base({
  url: 'https://www.amazon.co.jp/dp/B0DZ2D6P65?language=ja_JP', selectedAsin: 'B0DZ2D6P65', locationText: 'お届け先 100-0001‌',
  priceText: '￥21,831', ratingText: '5つ星のうち4.1', countText: '(195)', referencePriceText: '￥28,980', referencePriceLabel: '参考価格', strikethroughPresent: true,
  availabilityText: '在庫あり。', ...change,
}), '2026-10-13T01:00:00.000Z', 'JP');
const mx = (change: Partial<RawPage> = {}) => parseObservation('B0DHKQXMF9', '06600', base({
  url: 'https://www.amazon.com.mx/dp/B0DHKQXMF9?language=es_MX', selectedAsin: 'B0DHKQXMF9', locationText: 'Enviar a Ciudad de México 06600',
  priceText: '$2,358.40', ratingText: '4.4 de 5 estrellas', countText: '(2,022)', referencePriceText: '$3,209.51', referencePriceLabel: 'Precio anterior', strikethroughPresent: true,
  availabilityText: 'Disponible', ...change,
}), '2026-10-13T01:00:00.000Z', 'MX');

test('Japanese yen has no decimals and Japanese rating text is understood', () => {
  const o = jp();
  assert.equal(o.status, 'complete');
  assert.equal(o.currency, 'JPY');
  assert.equal(o.priceCents, 2183100);
  assert.equal(o.referencePriceCents, 2898000);
  assert.equal(o.rating, 4.1);
  assert.equal(o.ratingsCount, 195);
  assert.equal(jp({ priceText: '￥21,831.5' }).status, 'mismatch');
});
test('Mexican pesos keep their own currency even though the symbol is $', () => {
  const o = mx();
  assert.equal(o.currency, 'MXN');
  assert.equal(o.priceCents, 235840);
  assert.equal(o.rating, 4.4);
  assert.equal(o.ratingsCount, 2022);
  assert.equal(mx({ priceText: 'US$129.99' }).status, 'mismatch');
  assert.equal(mx({ url: 'https://www.amazon.com/dp/B0DHKQXMF9' }).status, 'mismatch');
});
test('US and German money parsing is unchanged', () => {
  assert.equal(parse().currency, 'USD');
  assert.equal(parse({ priceText: 'MX$2,358.40' }).status, 'mismatch');
  const de = parseObservation('B0F2TF7RJP', '10115', base({ url: 'https://www.amazon.de/dp/B0F2TF7RJP', selectedAsin: 'B0F2TF7RJP', locationText: 'Liefern an Berlin 10115', priceText: '129,99 €', ratingText: '4,2 von 5 Sternen' }), '2026-10-13T01:00:00.000Z', 'DE');
  assert.equal(de.priceCents, 12999); assert.equal(de.currency, 'EUR'); assert.equal(de.rating, 4.2);
});
test('Japanese product points are recorded but never count as a promotion', () => {
  const o = jp({ pointsText: '218pt (1%)' });
  assert.equal(o.pointsText, '218pt (1%)');
  assert.equal(o.pointsRate, 1);
  assert.equal(o.activity, 'none');
  assert.deepEqual(o.promotionTypes, []);
  assert.equal(jp({ pointsText: '2,183pt (10%)' }).pointsRate, 10);
  assert.equal(jp().pointsRate, null);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/domain.test.ts`
Expected: FAIL（JP 价格为 null、MX 币种为 USD 等）

- [ ] **Step 3: 实现**

`server/domain.ts` 中替换 `readMoney`：

```ts
import { marketConfig, marketFromHost } from '../shared/markets.ts';
import type { Currency } from '../shared/types.ts';

const currencyMarks: Record<Currency, RegExp> = { USD: /US\$|USD|\$/i, EUR: /EUR|€/i, JPY: /JPY|￥|¥|円/i, MXN: /MXN|MX\$|\$/i };
const foreignMarks: Record<Currency, RegExp> = { USD: /MX\$|MXN|€|EUR|￥|¥|JPY/i, EUR: /\$|USD|￥|¥|JPY|MXN/i, JPY: /\$|USD|€|EUR|MXN/i, MXN: /US\$|USD|€|EUR|￥|¥|JPY/i };
// The marketplace decides the currency: Mexican pages also write pesos as "$".
function readMoney(text: string, market: Market): { cents: number; currency: Currency } | null {
  const value = text.trim(); const { currency, fractionDigits } = marketConfig[market];
  if (!currencyMarks[currency].test(value) || foreignMarks[currency].test(value)) return null;
  const number = value.replace(/US\$|MX\$|USD|EUR|JPY|MXN|\$|€|￥|¥|円/gi, '').trim().match(/^[\d.,]+/);
  if (!number) return null;
  const raw = number[0];
  if (fractionDigits === 0) {
    if (!/^\d{1,3}(?:,\d{3})*$|^\d+$/.test(raw)) return null;
    return { cents: Number(raw.replace(/,/g, '')) * 100, currency };
  }
  const decimal = raw.lastIndexOf('.') > raw.lastIndexOf(',') ? '.' : ',';
  const separator = raw.lastIndexOf(decimal);
  const decimalLength = separator < 0 ? 0 : raw.length - separator - 1;
  const amount = decimalLength > 0 && decimalLength <= 2
    ? Number(raw.slice(0, separator).replace(/[.,]/g, '') + '.' + raw.slice(separator + 1))
    : Number(raw.replace(/[.,]/g, ''));
  return Number.isFinite(amount) ? { cents: Math.round(amount * 100), currency } : null;
}
```

在 `parseObservation` 中：
- 站点校验：`if (marketFromHost(host) !== market) return reject('站点不符，未记录商品数据', 'mismatch');`（替换第 83 行的两段式 host 列表）。
- 币种错误提示：`return reject(\`${marketConfig[market].label}页面未显示${marketConfig[market].currency}主报价，请检查页面币种设置\`, 'mismatch');`（替换第 88 行）。注意：DE 原文案“德国站页面未显示欧元主报价，请检查页面币种设置”，测试若断言原文案则保留 DE 原文案分支：`market === 'DE' ? '德国站页面未显示欧元主报价，请检查页面币种设置' : …`。
- 评分正则替换为：
```ts
const rating = raw.ratingText.match(/([0-5](?:[.,]\d+)?)\s+(?:out of|von|de)\s*5/i) || raw.ratingText.match(/5つ星のうち\s*([0-5](?:\.\d+)?)/);
```
- 积分（放在 `result.availability = …` 之后）：
```ts
result.pointsText = (raw.pointsText || '').trim().replace(/\s+/g, ' ').slice(0, 200);
const pointsRate = result.pointsText.match(/\((\d+(?:\.\d+)?)\s*%\)/);
result.pointsRate = pointsRate ? Number(pointsRate[1]) : null;
```
- `failedObservation` 返回值增加 `pointsText: '', pointsRate: null`。
- `shared/types.ts`：`RawPage` 加 `pointsText?: string;`，`Observation` 加 `pointsText?: string; pointsRate?: number | null;`。

- [ ] **Step 4: 运行测试**

Run: `node --test tests/domain.test.ts && npx tsc --noEmit`
Expected: PASS（含原有 US/DE 用例）

- [ ] **Step 5: 提交**

```bash
npm run check
git add server/domain.ts shared/types.ts tests/domain.test.ts
git commit -m "feat: parse prices, ratings and points per marketplace"
```

---

### Task 4: 品牌与 BSR 的日语、西语写法

**Files:**
- Modify: `shared/catalog.ts`
- Test: `tests/catalog.test.ts`

**Interfaces:**
- Consumes: `marketConfig`、`markets`
- Produces:
  - `brandFromByline(text)` 支持 JP/MX
  - `parseBsr(text)` 支持 `カテゴリ - N位` 与 `nºN en Categoría`
  - `roboticRank(ranks)` 识别所有站点 `roboticCategories`
  - `sortByRoboticRank` 站点顺序按 `markets`
  - 新增 `type TableSide = 'own' | 'competitor'`；`tableProducts(products: Product[], market: Market, side: TableSide): Product[]`（品牌为空的商品归入 `competitor`）

- [ ] **Step 1: 写失败测试**（追加到 `tests/catalog.test.ts`）

```ts
import { tableProducts } from '../shared/catalog.ts';

test('Japanese and Mexican store bylines resolve to the brand', () => {
  assert.equal(brandFromByline('アイライフ(Ilife)のストアを表示'), 'Ilife');
  assert.equal(isOwnBrand(brandFromByline('アイライフ(Ilife)のストアを表示')!), true);
  assert.equal(brandFromByline('ブランド: Anker'), 'Anker');
  assert.equal(brandFromByline('Visita la tienda de ILIFE'), 'ILIFE');
  assert.equal(brandFromByline('Marca: Tapo'), 'Tapo');
});
test('Japanese and Mexican BSR formats keep every category rank', () => {
  assert.deepEqual(parseBsr('Amazon 売れ筋ランキング ホーム＆キッチン - 7,126位 (ホーム＆キッチンの売れ筋ランキングを見る) ロボット型クリーナー - 13位'), [
    { rank: 7126, category: 'ホーム＆キッチン' }, { rank: 13, category: 'ロボット型クリーナー' },
  ]);
  assert.deepEqual(parseBsr('Clasificación en los más vendidos de Amazon nº164 en Hogar y Cocina (Ver el Top 100 en Hogar y Cocina) nº1 en Robots Aspiradores'), [
    { rank: 164, category: 'Hogar y Cocina' }, { rank: 1, category: 'Robots Aspiradores' },
  ]);
  assert.deepEqual(roboticRank([{ rank: 13, category: 'ロボット型クリーナー' }]), { rank: 13, category: 'ロボット型クリーナー' });
  assert.deepEqual(roboticRank([{ rank: 1, category: 'Robots Aspiradores' }]), { rank: 1, category: 'Robots Aspiradores' });
});
test('each marketplace tab splits own products from competitors, unknown brands go to competitors', () => {
  const items = [product('A000000001', 'ILIFE'), product('A000000002', 'roborock'), product('A000000003', 'EASINE', 'DE'), product('A000000004', ''), product('A000000005', 'ILIFE', 'JP')];
  assert.deepEqual(tableProducts(items, 'US', 'own').map(p => p.asin), ['A000000001']);
  assert.deepEqual(tableProducts(items, 'US', 'competitor').map(p => p.asin), ['A000000002', 'A000000004']);
  assert.deepEqual(tableProducts(items, 'DE', 'own').map(p => p.asin), ['A000000003']);
  assert.deepEqual(tableProducts(items, 'JP', 'own').map(p => p.asin), ['A000000005']);
  assert.deepEqual(tableProducts(items, 'MX', 'competitor'), []);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/catalog.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**（`shared/catalog.ts`）

`brandFromByline` 的匹配链改为：
```ts
const match = value.match(/^Visit the (.+?) Store$/i)
  || value.match(/^Besuche(?:n Sie)? den (.+?)-Store$/i)
  || value.match(/^Visita la tienda de (.+)$/i)
  || value.match(/^(.+?)のストアを表示$/)
  || value.match(/^(?:Brand|Marke|Marca|ブランド)[:：]\s*(.+)$/i);
let brand = match?.[1].trim() || '';
// Japanese store names add the Latin brand in brackets: アイライフ(Ilife)
const latin = brand.match(/[(（]([A-Za-z][A-Za-z0-9 &.-]*)[)）]/);
if (latin) brand = latin[1];
return brand ? normalizeBrand(brand) : null;
```

`parseBsr` 改为三种格式依次尝试（保留现有英德实现为 `westernRanks(body)`）：
```ts
export function parseBsr(text: string): BsrRank[] {
  const value = text.replace(/\s+/g, ' ').replace(/\((?:See|Siehe|Ver el) Top 100[^)]*\)|\([^)]*売れ筋ランキングを見る\)/gi, ' ');
  const jp = value.search(/売れ筋ランキング/);
  if (jp >= 0) return [...value.slice(jp).replace(/^.*?売れ筋ランキング\s*/, '').matchAll(/(.+?)\s+-\s+(\d{1,3}(?:,\d{3})+|\d+)位/g)]
    .map(m => ({ rank: Number(m[2].replace(/,/g, '')), category: m[1].trim() })).filter(r => r.rank > 0 && r.category);
  const mx = value.search(/Clasificaci[oó]n en los m[aá]s vendidos/i);
  if (mx >= 0) return [...value.slice(mx).matchAll(/nº\s*(\d{1,3}(?:,\d{3})+|\d+) en (.+?)(?=\s+nº|\s*$)/g)]
    .map(m => ({ rank: Number(m[1].replace(/,/g, '')), category: m[2].trim() })).filter(r => r.rank > 0 && r.category);
  return westernRanks(value);
}
```
`westernRanks(value)` 为原 `parseBsr` 中从 `const ranks: BsrRank[] = []` 到 `return ranks` 的部分（输入改为已清洗的 `value`）。

`roboticRank`：
```ts
const roboticNames = new Set(markets.flatMap(m => marketConfig[m].roboticCategories.map(name => name.toLowerCase())));
export function roboticRank(ranks: BsrRank[] | null | undefined): BsrRank | null {
  return ranks?.find(r => roboticNames.has(r.category.toLowerCase())) || null;
}
```
`sortByRoboticRank` 中 `order` 改为 `const order = (market: Product['market']) => markets.indexOf(market);`。

新增：
```ts
export type TableSide = 'own' | 'competitor';
export function tableProducts(products: Product[], market: Market, side: TableSide): Product[] {
  return products.filter(p => p.market === market && (side === 'own') === isOwnBrand(p.brand || ''));
}
```

- [ ] **Step 4: 运行测试**

Run: `node --test tests/catalog.test.ts && npx tsc --noEmit`
Expected: PASS（含原有用例）

- [ ] **Step 5: 提交**

```bash
npm run check
git add shared/catalog.ts tests/catalog.test.ts
git commit -m "feat: read brands and BSR from Japanese and Mexican pages"
```

---

### Task 5: 采集器按站点工作

**Files:**
- Modify: `server/collector.ts`（`readProductPage`、`open`、`openForVerification`、`readVerificationPage`、`verificationStatus`、`ensureGermanEuro`→`ensureCurrency`、`lookupImage`、`capture`）、`shared/markets.ts`（DE `language: 'de_DE'`）、`tests/markets.test.ts`（DE URL 断言）
- Test: `tests/collector-browser.test.ts`

**Interfaces:**
- Consumes: `marketConfig`、`productUrl`、`marketFromHost`、`zipFor`
- Produces: `readProductPage(rules: PageRules): RawPage`，其中
```ts
export interface PageRules { currencyToken: string; referenceLabels: string; dealWords: string; couponWords: string; readPoints: boolean }
export const pageRules: Record<Market, PageRules>
```
（定义在 `shared/markets.ts`，只含字符串，便于传入浏览器）

- [ ] **Step 1: 写失败测试**（追加到 `tests/collector-browser.test.ts`）

```ts
test('each marketplace opens its own profile, language and visibility', async () => {
  const collector = new Collector('/tmp/collector-browser-test');
  const openings: Array<{ market: string; visible: boolean }> = []; const visits: string[] = [];
  collector.open = async (market, visible) => {
    openings.push({ market: market!, visible: visible! });
    collector.context = {} as Collector['context'];
    collector.page = { isClosed: () => false } as NonNullable<Collector['page']>;
    collector.market = market!; collector.visible = visible!;
  };
  collector.navigate = async (url: string) => { visits.push(url); throw new Error('stop before network'); };
  const settings = { zip: '90003', deZip: '10115', zips: { US: '90003', DE: '10115', JP: '100-0001', MX: '06600' }, time: '09:00', priceIntervalHours: 2 as const, enabled: true, silent: true, timezone: 'Asia/Shanghai' as const };
  for (const [asin, market] of [['B0DZ2D6P65', 'JP'], ['B0DHKQXMF9', 'MX'], ['B0F2TF7RJP', 'DE']] as const) {
    await assert.rejects(() => collector.capture(asin, settings, market), /stop before network/);
  }
  assert.deepEqual(openings, [{ market: 'JP', visible: false }, { market: 'MX', visible: false }, { market: 'DE', visible: true }]);
  assert.deepEqual(visits, ['https://www.amazon.co.jp/dp/B0DZ2D6P65?language=ja_JP', 'https://www.amazon.com.mx/dp/B0DHKQXMF9?language=es_MX', 'https://www.amazon.de/dp/B0F2TF7RJP?language=de_DE']);
});
```
并把 `tests/markets.test.ts` 中 DE 的 URL 断言改为 `'https://www.amazon.de/dp/B0F2TF7RJP?language=de_DE'`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/collector-browser.test.ts tests/markets.test.ts`
Expected: FAIL（访问的 URL 不同、JP/MX 未打开）

- [ ] **Step 3: 页面规则**（`shared/markets.ts` 追加）

```ts
export interface PageRules { currencyToken: string; referenceLabels: string; dealWords: string; couponWords: string; readPoints: boolean }
// Plain strings only: these are passed into the page by Playwright.
export const pageRules: Record<Market, PageRules> = {
  US: { currencyToken: 'US\\$|USD|\\$', referenceLabels: 'List Price|Typical Price|RRP|MSRP|Was Price|Regular Price', dealWords: 'deal|prime|limited time|early access', couponWords: 'coupon', readPoints: false },
  DE: { currencyToken: 'EUR|€', referenceLabels: 'UVP|Statt|Unverb\\. Preisempf\\.|RRP|List Price|Typical Price|Was Price', dealWords: 'deal|prime|angebot|aktion|rabatt|zeitlich begrenzt|limited time', couponWords: 'gutschein|coupon', readPoints: false },
  JP: { currencyToken: '￥|¥|JPY|円', referenceLabels: '参考価格|過去価格|通常価格', dealWords: 'セール|タイムセール|特価|プライム|deal', couponWords: 'クーポン', readPoints: true },
  MX: { currencyToken: 'MX\\$|MXN|\\$', referenceLabels: 'Precio anterior|Precio de lista|Precio sugerido', dealWords: 'oferta|promoci[oó]n|prime|tiempo limitado', couponWords: 'cup[oó]n', readPoints: false },
};
```

- [ ] **Step 4: 修改 `readProductPage(rules: PageRules)`**（函数仍需自包含，只用参数里的字符串）

在函数开头：
```ts
export function readProductPage(rules: PageRules): RawPage {
  const money = new RegExp(rules.currencyToken, 'i');
```
- `priceIn`：拼接分支改为允许无小数：
```ts
return symbol && whole && (!fraction || /^\d{2}$/.test(fraction)) ? `${symbol}${whole}${fraction ? '.' + fraction : ''}` : '';
```
（`whole` 保留逗号：`el?.querySelector('.a-price-whole')?.textContent?.replace(/[^\d,]/g, '').replace(/,$/, '')`）
- 参考价标签：`new RegExp(\`\\b?(${rules.referenceLabels})\\s*[:：]\`, 'iu')` 替换原 `List Price|Typical Price|…` 正则；第二个兜底正则与第 43 行的 `/(?:US\$|USD|\$|EUR|€)/i` 都改用 `money`。
- Deal 文本过滤：`new RegExp(rules.dealWords, 'i')` 替换原 `/deal|prime|limited time|early access|angebot|aktion|rabatt|zeitlich begrenzt/i`。
- Coupon 过滤：`new RegExp(rules.couponWords, 'i')` 替换 `/coupon|gutschein/i`。
- 积分（`readPoints` 为真时）：
```ts
const pointsText = rules.readPoints
  ? [...document.querySelectorAll('#points_feature_div, #pointsInsideBuyBox_feature_div, #buybox [id*="points"], #corePriceDisplay_desktop_feature_div')]
      .map(e => (e as HTMLElement).innerText.replace(/\s+/g, ' ').match(/[\d,]+\s*pt\s*\(\d+(?:\.\d+)?%\)/)?.[0] || '')
      .find(Boolean) || ''
  : '';
```
并在返回对象中加 `pointsText`。只匹配 `数字pt (N%)` 形式，全站横幅文字不会命中。
- `blocked` 检测补日语西语：`/…|入力された文字|ロボットではありません|no soy un robot|introduce los caracteres/i`。
- `signedIn` 判断补 `ログイン|identifícate|hola, identifícate`：`!/sign in|anmelden|ログイン|identif[ií]cate/i.test(account)`。

- [ ] **Step 5: 修改 Collector 方法**

- `open(market, visible)`：
```ts
const config = marketConfig[market];
const context = await chromium.launchPersistentContext(path.join(this.directory, config.profileDir), {
  channel: 'chrome', headless: !visible, locale: config.locale, timezoneId: config.timezoneId,
  viewport: { width: 1440, height: 1000 }, chromiumSandbox: true,
});
```
- `readPage()`、`readVerificationPage()`、`verificationStatus()` 中所有 `page.evaluate(readProductPage)` 改为 `page.evaluate(readProductPage, pageRules[this.market ?? 'US'])`（`verificationStatus` 用参数 `market`）。
- `openForVerification`、`readVerificationPage`、`verificationStatus`、`lookupImage` 中的 host 计算改为 `marketConfig[market].host`（比较时用 `marketFromHost(url.hostname) === market`）；`lookupImage` 访问 `productUrl(market, asin)`。
- `capture`：
```ts
const visible = marketConfig[market].requiresVisible || !settings.silent;
const zip = zipFor(settings, market);
const url = productUrl(market, asin);
const rejectCookies = async () => { const label = marketConfig[market].cookieRejectLabel; if (label) await page.getByRole('button', { name: label, exact: true }).first().click({ timeout: 2500 }).catch(() => {}); };
```
两处 `if (market === 'DE') await page.getByRole('button', { name: 'Ablehnen' …` 改为 `await rejectCookies();`。
- 邮编设置：日本站输入框可能拆成两格，先试单框，再试两格：
```ts
const single = page.locator('#GLUXZipUpdateInput');
if (await single.isVisible({ timeout: 3000 }).catch(() => false)) await single.fill(zip, { timeout: 7000 });
else {
  const [first, second] = zip.split('-');
  await page.locator('#GLUXZipUpdateInput_0').fill(first, { timeout: 7000 });
  await page.locator('#GLUXZipUpdateInput_1').fill(second || '', { timeout: 7000 });
}
```
- 币种切换泛化：`ensureGermanEuro()` 改名 `ensureCurrency(market)`，`EUR` 改为 `marketConfig[market].currency`，成功判断改为 `new RegExp(pageRules[market].currencyToken, 'i').test(raw.priceText)`；`capture` 末尾条件改为：
```ts
if (raw.productLoaded && !raw.blocked && raw.priceText && !new RegExp(pageRules[market].currencyToken, 'i').test(raw.priceText)) {
  await this.ensureCurrency(market).catch(() => {}); raw = await this.readPage();
}
```
（MX 的 token 含 `\$`，美元页面会显示 `US$`，此时由 Task 3 的 `foreignMarks` 判为 mismatch。）
- `shared/markets.ts` 中 DE 的 `language` 改为 `'de_DE'`。

- [ ] **Step 6: 运行测试**

Run: `node --test tests/collector-browser.test.ts tests/markets.test.ts && npx tsc --noEmit`
Expected: PASS（含原有“German price visits use one visible browser…”用例）

- [ ] **Step 7: 提交**

```bash
npm run check
git add server/collector.ts shared/markets.ts tests/collector-browser.test.ts tests/markets.test.ts
git commit -m "feat: drive the collector from per-marketplace rules"
```

---

### Task 6: 活动、库存和估算价的站点关键词

**Files:**
- Modify: `shared/promotions.ts`、`shared/availability.ts`、`shared/discounts.ts:6-13`
- Test: `tests/pricing.test.ts`、`tests/domain.test.ts`

**Interfaces:**
- Consumes: `Observation.market`
- Produces: `availabilitySignal(o)` 识别 JP/MX；`bestEstimatedOffer(o)` 对 JP/MX 返回 `null`；`classifyPromotions` 对 JP `タイムセール` 不猜类型（`UNCLASSIFIED`）

- [ ] **Step 1: 写失败测试**（追加到 `tests/pricing.test.ts`）

```ts
import { availabilitySignal } from '../shared/availability.ts';
import { bestEstimatedOffer } from '../shared/discounts.ts';
import { classifyPromotions } from '../shared/promotions.ts';
import { failedObservation } from '../server/domain.ts';

test('Japanese and Mexican stock text is understood', () => {
  const o = (market: 'JP' | 'MX', availability: string) => ({ ...failedObservation('B0DZ2D6P65', '100-0001', '', 'complete', '2026-10-13T01:00:00Z', market), availability, error: null });
  assert.equal(availabilitySignal(o('JP', '在庫あり。')), false);
  assert.equal(availabilitySignal(o('JP', '現在お取り扱いできません。')), true);
  assert.equal(availabilitySignal(o('JP', '一時的に在庫切れ; 入荷時期は未定です。')), true);
  assert.equal(availabilitySignal(o('MX', 'Disponible')), false);
  assert.equal(availabilitySignal(o('MX', 'No disponible por el momento.')), true);
});
test('no coupon estimate is made for Japan or Mexico', () => {
  const o = { ...failedObservation('B0DHKQXMF9', '06600', '', 'complete', '2026-10-13T01:00:00Z', 'MX'), priceCents: 235840, couponText: 'Aplica cupón de 10%', error: null };
  assert.equal(bestEstimatedOffer(o), null);
});
test('Japanese sale badges stay unclassified unless the type is explicit', () => {
  assert.deepEqual(classifyPromotions(['タイムセール'], [], [], false), ['UNCLASSIFIED']);
  assert.deepEqual(classifyPromotions(['プライム感謝祭先行セール'], [], [], false), ['UNCLASSIFIED']);
  assert.deepEqual(classifyPromotions([], ['10%OFF クーポン'], [], false), ['COUPON']);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/pricing.test.ts`
Expected: FAIL（库存文字未识别、MX 有估算）

- [ ] **Step 3: 实现**

`shared/availability.ts` 两个正则末尾分别补：
```ts
// out of stock
|現在お取り扱いできません|在庫切れ|no disponible|agotado
// in stock
|在庫あり|^disponible\b|en existencia
```
（注意 `no disponible` 必须先于 `disponible` 判断——原函数已先判缺货。）

`shared/discounts.ts` 中 `bestEstimatedOffer` 开头加：
```ts
if (o.market === 'JP' || o.market === 'MX') return null; // Estimates are only verified for US and DE wording.
```
`classifyPromotions` 无需改：JP 文字不命中英文 BD/LD/Prime 规则，自然落到 `UNCLASSIFIED`；`COUPON` 由 couponTexts 非空决定。

- [ ] **Step 4: 运行测试并提交**

```bash
node --test tests/pricing.test.ts && npm run check
git add shared/availability.ts shared/discounts.ts tests/pricing.test.ts
git commit -m "feat: stock and estimate rules for Japan and Mexico"
```

---

### Task 7: 添加商品：4 站链接识别、每站 50 个、可选品牌

**Files:**
- Modify: `server/domain.ts:24-48`（`parseProductInput`）、`server/store.ts:97-115`（`addProducts`）、`server/index.ts:72-77`
- Test: `tests/domain.test.ts`、`tests/store.test.ts`

**Interfaces:**
- Consumes: `marketFromHost`、`isMarket`、`marketConfig`、`normalizeBrand`
- Produces:
  - `parseProductInput(input, defaultMarket)` 接受 4 站
  - `store.addProducts(asins, markets?, brand?: string)`：`brand` 非空时为本批全部商品设手动品牌
  - `POST /api/products` body `{ input: string; market?: Market; brand?: string }`

- [ ] **Step 1: 写失败测试**

`tests/domain.test.ts` 追加：
```ts
test('Japanese and Mexican links are recognised', () => {
  assert.deepEqual(parseProductInput('https://www.amazon.co.jp/dp/B0DZ2D6P65 https://www.amazon.com.mx/dp/B0DXPXTD87 B0GDXV2KJ4', 'JP'), [
    { asin: 'B0DZ2D6P65', market: 'JP' }, { asin: 'B0DXPXTD87', market: 'MX' }, { asin: 'B0GDXV2KJ4', market: 'JP' },
  ]);
});
```
并把原用例中 `/amazon\.com|amazon\.de/` 的报错断言改为 `/amazon\.co\.jp/`（报错文案列出 4 个域名）。

`tests/store.test.ts` 追加：
```ts
test('the 50-product limit applies to each marketplace separately and a brand can be set on add', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(Array.from({ length: 50 }, (_, i) => `B${String(i).padStart(9, '0')}`));
    assert.throws(() => store.addProducts(['B999999999']), /美国站最多关注 50 个/);
    store.addProducts(['B0DZ2D6P65'], { B0DZ2D6P65: 'JP' }, 'ILIFE');
    const jp = store.products().find(p => p.asin === 'B0DZ2D6P65')!;
    assert.equal(jp.market, 'JP'); assert.equal(jp.brand, 'ILIFE'); assert.equal(jp.brandSource, 'manual');
    store.updateProduct('B000000001', { removed: true });
    store.addProducts(['B999999999']);
    assert.throws(() => store.addProducts(['B000000001']), /美国站最多关注 50 个/);
  } finally { store.close(); }
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/domain.test.ts tests/store.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`server/domain.ts`：删除本地 `marketHosts`，改用 `marketFromHost(url.hostname)`；`defaultMarket` 校验改为 `if (!isMarket(defaultMarket)) throw new Error('请选择站点');`；两处报错文案改为 `amazon.com / amazon.de / amazon.co.jp / amazon.com.mx`。

`server/store.ts` 的 `addProducts`：
```ts
addProducts(asins: string[], markets: Partial<Record<string, Market>> = {}, brand = '') {
  const all = new Map(this.products(true).map(p => [p.asin, p]));
  const unique = [...new Set(asins)];
  if (unique.some(a => !/^[A-Z0-9]{10}$/.test(a))) throw new Error('ASIN 格式错误');
  const target = (asin: string) => markets[asin] || all.get(asin)?.market || 'US';
  for (const market of new Set(unique.map(target))) {
    const active = this.products().filter(p => p.market === market).map(p => p.asin);
    const incoming = unique.filter(a => target(a) === market && !active.includes(a));
    if (active.length + incoming.length > 50) throw new Error(`${marketConfig[market].label}最多关注 50 个 ASIN，请先移除不再关注的商品`);
  }
  // …保留原有“已有历史不能换站点”校验与插入/移动逻辑，`label()` 改用 marketConfig[market].label…
  if (brand.trim()) for (const asin of unique) this.updateProduct(asin, { brand });
}
```
注意：被移除商品（`removed=1`）不在 `this.products()` 中，恢复时计入 `incoming`，符合测试最后一段。

`server/index.ts`：
```ts
app.post('/api/products', (req, res) => {
  if (req.body?.brand !== undefined && typeof req.body.brand !== 'string') throw new Error('品牌格式错误');
  const entries = parseProductInput(req.body?.input, req.body?.market ?? 'US');
  const asins = entries.map(e => e.asin);
  store.addProducts(asins, Object.fromEntries(entries.map(e => [e.asin, e.market])), req.body?.brand ?? '');
  imageWorker.enqueue(asins);
  res.json({ added: asins.length, markets: entries });
});
```

- [ ] **Step 4: 运行测试并提交**

```bash
node --test tests/domain.test.ts tests/store.test.ts && npm run check
git add server/domain.ts server/store.ts server/index.ts tests/domain.test.ts tests/store.test.ts
git commit -m "feat: add Japan and Mexico products with per-site limits and brand"
```

---

### Task 8: 队列与验证暂停按站点

**Files:**
- Modify: `server/queue.ts:59,80-86`
- Test: `tests/queue.test.ts`

**Interfaces:**
- Consumes: `zipFor`、`marketConfig[market].requiresVisible`
- Produces: 只有 `requiresVisible` 的站点在末尾重试仍受阻时暂停等待人工验证；其他站点直接记失败

- [ ] **Step 1: 写失败测试**

在 `tests/queue.test.ts` 找到现有“德国站末尾重试受阻会暂停”的用例，复制一份把 ASIN 的站点设为 `JP`（`store.addProducts([asin], { [asin]: 'JP' })`），断言 run 最终 `status === 'completed'`、`failures === 1`，且 `pauseReason` 不是 `'verification'`。另加一条：某个 JP 商品采集失败时，失败记录的 `zip` 为 `'100-0001'`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/queue.test.ts`
Expected: JP 邮编断言 FAIL（Task 2 已改邮编则此条可能已通过，保留作为回归测试）

- [ ] **Step 3: 实现**

`server/queue.ts:80` 的 `product.market === 'DE' && … !run.verificationMarkets?.includes('DE')` 改为：
```ts
if (marketConfig[product.market].requiresVisible && observation.status === 'blocked' && !run.verificationMarkets?.includes(product.market)) {
```
第 85 行 `[…, 'DE']` 改为 `[…, product.market]`。

- [ ] **Step 4: 运行测试并提交**

```bash
node --test tests/queue.test.ts && npm run check
git add server/queue.ts tests/queue.test.ts
git commit -m "refactor: pause for verification only on visible-browser marketplaces"
```

---

### Task 9: 前端按站点分页

**Files:**
- Modify: `src/main.tsx`、`src/style.css`、`server/index.ts`（`marketsVersion: 1`）
- Test: `tests/catalog.test.ts`（`tableProducts` 已在 Task 4 覆盖）；页面用 4318 预览服务人工核对

**Interfaces:**
- Consumes: `markets`、`marketConfig`、`tableProducts`、`TableSide`、`sortByRoboticRank`、`roboticRank`
- Produces: 无（页面）

- [ ] **Step 1: 状态与数据流**

在 `App` 中：
- 删除 `group`/`setGroup` 与 `groupCount`、三段式“全部/我方/竞品”按钮。
- 新增：
```ts
const [market, setMarket] = useState<Market>(() => { try { const saved = localStorage.getItem('asin-diary:market'); return isMarket(saved) ? saved : 'US'; } catch { return 'US'; } });
const [side, setSide] = useState<TableSide>('own');
useEffect(() => { try { localStorage.setItem('asin-diary:market', market); } catch { /* Market tab is only a per-browser convenience. */ } }, [market]);
```
- 商品管道改为：
```ts
const searched = data?.products.filter(p => `${p.asin} ${p.title} ${p.note} ${p.brand || ''}`.toLowerCase().includes(search.toLowerCase())) || [];
const table = tableProducts(searched, market, side);
const brandOptions = [...new Map(table.filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand])).values()].sort((a, b) => a.localeCompare(b));
const filtered = filterProducts(table, { group: 'all', brand });
const products = sort === 'bsr' ? sortByRoboticRank(filtered, asin => rankOn(asin, to)) : filtered;
const marketCount = (m: Market) => (data?.products || []).filter(p => p.market === m).length;
const sideCount = (s: TableSide) => tableProducts(searched, market, s).length;
const marketProducts = activeProducts.filter(p => p.market === market);
```
- 切换站点或我方/竞品时清空 `brand`：`onClick={() => { setMarket(m); setBrand(''); }}`。

- [ ] **Step 2: 标签栏**（放在状态栏之前，替换原页面副标题下方区域）

```tsx
<nav className="market-tabs" aria-label="站点">{markets.map(m => <button key={m} type="button" className={market === m ? 'selected' : ''} aria-current={market === m ? 'page' : undefined} onClick={() => { setMarket(m); setBrand(''); }}>{marketConfig[m].shortLabel}<span>{marketCount(m)}</span></button>)}</nav>
```
表格工具栏原 `segmented` 品牌分组位置改为：
```tsx
<div className="segmented" role="group" aria-label="我方或竞品">{(['own', 'competitor'] as const).map(value => <button key={value} type="button" className={side === value ? 'selected' : ''} aria-pressed={side === value} onClick={() => { setSide(value); setBrand(''); }}>{value === 'own' ? '我方' : '竞品'}<span>{sideCount(value)}</span></button>)}</div>
```
表头标题 `每日记录` 改为 `{marketConfig[market].label} · {side === 'own' ? '我方' : '竞品'}`。

- [ ] **Step 3: 状态栏只统计当前站点**：状态栏 4 个数字中的 `activeProducts` 换成 `marketProducts`；`strip-run` 与 run 面板不变。

- [ ] **Step 4: 商品列与日期格**
- `productUrl` 改为 `import { productUrl as marketUrl } from '../shared/markets'` 后 `const productUrl = (p: Product) => \`https://${marketConfig[p.market].host}/dp/${p.asin}\`;`
- 商品列 `tiny-status` 中 `${p.market} · 监控中` 保持；品牌为空时在品牌位显示 `<span className="brand-chip pending">品牌待识别</span>`。
- `money()` 已用 `Intl.NumberFormat('en-US', { currency })`，JPY 自动无小数、MXN 显示 `MX$`，无需改。
- 日期格在 `day-bsr` 之后加：
```tsx
{o.pointsText ? <div className="day-points" title={o.pointsText}>积分 {o.pointsRate != null ? `${o.pointsRate}%` : o.pointsText}</div> : null}
```
- 采集详情 `<dl>` 在 BSR 之后加 `{o.market === 'JP' && <><dt>积分</dt><dd>{o.pointsText || '页面未显示'}</dd></>}`；顶部 `{o.market === 'DE' ? '德国站' : '美国站'}` 改为 `{marketConfig[o.market].label}`；`verification-context` 中同理。

- [ ] **Step 5: 添加对话框**
- `addMarket` 状态类型改为 `Market`，打开对话框时 `setAddMarket(market)`（在 `openAdd` 里）。
- 站点下拉改为 `{markets.map(m => <option key={m} value={m}>{marketConfig[m].label} · {marketConfig[m].host.replace('www.', '')}</option>)}`。
- `detectedMarkets` 改为用 `marketFromHost(new URL(token).hostname)`（try/catch），计数标签用 `marketConfig[m].label`。
- 新增品牌选择：
```tsx
const [addBrand, setAddBrand] = useState(''); const [customBrand, setCustomBrand] = useState(false);
// …在站点下拉之后：
<label className="field-label add-market">品牌<select value={customBrand ? '__custom' : addBrand} onChange={e => { const v = e.target.value; setCustomBrand(v === '__custom'); setAddBrand(v === '__custom' ? '' : v); }}><option value="">自动识别（推荐）</option>{allBrands.map(b => <option key={b} value={b}>{b}</option>)}<option value="__custom">自定义…</option></select></label>
{customBrand && <input className="add-brand-input" value={addBrand} maxLength={40} placeholder="输入品牌名" onChange={e => setAddBrand(e.target.value)} aria-label="自定义品牌"/>}
```
其中 `const allBrands = [...new Map((data?.products || []).filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand])).values()].sort((a, b) => a.localeCompare(b));`。提交 body 改为 `{ input, market: addMarket, brand: addBrand.trim() }`，提交成功后重置 `addBrand`、`customBrand`。
- 说明文字改为：“链接按域名自动识别站点（amazon.com / .de / .co.jp / .com.mx）；只填 ASIN 的按下方站点添加。品牌默认由采集时的店铺链接自动识别。”

- [ ] **Step 6: 关注清单默认当前站点**：管理对话框列表改为 `data?.products.filter(p => p.market === market)`，标题行 `已关注 {n} / 50` 中 n 为当前站点数；加一个小字“{marketConfig[market].label}，切换站点标签查看其他站点”。

- [ ] **Step 7: 版本号与重启提示**：`server/index.ts` dashboard 返回加 `marketsVersion: 1`；`shared/types.ts` 的 `Dashboard` 加 `marketsVersion?: number`；`src/main.tsx` 把 `catalogVersion !== 2` 那条提示改为 `marketsVersion !== 1`，文案“多站点（日本、墨西哥）已更新，后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本。”

- [ ] **Step 8: 样式**（追加到 `src/style.css`）

```css
.market-tabs{display:flex;gap:4px;margin-bottom:12px;border-bottom:1px solid var(--line)}
.market-tabs button{padding:9px 16px;border:0;border-bottom:2px solid transparent;background:none;color:#6d7d74;font:inherit;font-size:13px}
.market-tabs button.selected{border-bottom-color:var(--green);color:var(--green);font-weight:600}
.market-tabs button span{margin-left:6px;font-size:11px;color:#98a299}
.brand-chip.pending{background:#f6f1e6;color:#a07d43;font-weight:400}
.day-points{color:#8a978d;font-size:10px}
.add-brand-input{width:100%;margin-top:8px}
```

- [ ] **Step 9: 预览核对**

```bash
npm run check
```
然后按此前做法复制数据库到 scratchpad、`PORT=4318 MONITOR_NO_SCHEDULE=1 MONITOR_DATA_DIR=<副本> node server/index.ts` 启动预览，在浏览器核对：默认美国站；切到德国站显示 4 个 EASINE 于“我方”；“竞品”表含品牌待识别商品；添加对话框站点默认跟随当前标签；设置里 4 栏邮编；刷新后记住所选站点。结束后停止预览服务、删除副本。

- [ ] **Step 10: 提交**

```bash
git add src/main.tsx src/style.css server/index.ts shared/types.ts
git commit -m "feat: marketplace tabs with own and competitor tables"
```

---

### Task 10: Excel 导出按站点

**Files:**
- Modify: `server/export.ts:33-44`、`server/index.ts`（`/api/export`）、`src/main.tsx`（导出链接）
- Test: `tests/export.test.ts`

**Interfaces:**
- Consumes: `marketConfig`、`productUrl`、`tableProducts`
- Produces: `GET /api/export?from&to&market=JP&side=own&brand=`；评分表对日本站商品多一行“积分原文”

- [ ] **Step 1: 写失败测试**（追加到 `tests/export.test.ts`）

```ts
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
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/export.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`server/export.ts`：
```ts
const numberFormats: Record<Currency, string> = { USD: '$#,##0.00', EUR: '€#,##0.00', JPY: '¥#,##0', MXN: '"MX$"#,##0.00' };
// 第 42 行：
for (const offset of [0, 1, 2, 4, 7]) row.getCell(3 + d * fields.length + offset).numFmt = numberFormats[currency || marketConfig[product.market].currency];
// 第 44 行：
const link = productUrl(product.market, product.asin);
```
（若当前 numFmt 逻辑基于 `currency === 'EUR'`，按上式替换；`currency` 变量取该格观察的币种。）
评分表：对 `product.market === 'JP'` 的商品，在“评价总数”行之后追加 `[null, null, '积分原文', ...days.map(day => map.get(\`${product.asin}:${day}\`)?.selected?.pointsText || (map.get(...) ? '—' : '未采集'))]`。

`server/index.ts` 导出接口：
```ts
const market = isMarket(req.query.market) ? req.query.market : null;
const side = req.query.side === 'own' || req.query.side === 'competitor' ? req.query.side : null;
let products = store.products(req.query.archived === 'true');
if (market && side) products = tableProducts(products, market, side);
products = filterProducts(products, { group: 'all', brand: typeof req.query.brand === 'string' ? req.query.brand : '' });
```
（保留旧 `group` 参数兼容：`market`/`side` 缺省时沿用 `group`。）

`src/main.tsx` 导出链接改为 `` `/api/export?${query}&market=${market}&side=${side}&brand=${encodeURIComponent(brand)}` ``。

- [ ] **Step 4: 运行测试并提交**

```bash
node --test tests/export.test.ts && npm run check
git add server/export.ts server/index.ts src/main.tsx tests/export.test.ts
git commit -m "feat: export by marketplace table with yen and points"
```

---

### Task 11: 实采检查脚本与日本站核对

**Files:**
- Create: `scripts/market-check.ts`
- Modify: 依核对结果修正 `shared/markets.ts` 的 `pageRules` / `server/collector.ts`，并为每个修正在 `tests/domain.test.ts` 或 `tests/catalog.test.ts` 增加用真实文字的测试

**Interfaces:**
- Consumes: `Collector`、`normalizeSettings`、`roboticRank`、`brandFromByline`

- [ ] **Step 1: 写脚本** `scripts/market-check.ts`

```ts
// Usage: node scripts/market-check.ts JP B0DZ2D6P65 B0GWDG6XPC
// Captures with a throwaway browser profile and prints every field; never touches data/.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Collector } from '../server/collector.ts';
import { normalizeSettings } from '../server/settings.ts';
import { isMarket } from '../shared/markets.ts';
import { brandFromByline, roboticRank } from '../shared/catalog.ts';

const [market, ...asins] = process.argv.slice(2);
if (!isMarket(market) || !asins.length) { console.error('用法：node scripts/market-check.ts <US|DE|JP|MX> <ASIN>…'); process.exit(1); }
const directory = mkdtempSync(path.join(tmpdir(), `market-check-${market}-`));
const collector = new Collector(directory);
const settings = normalizeSettings({ silent: true, enabled: false });
try {
  for (const asin of asins) {
    const o = await collector.capture(asin, settings, market);
    console.log(JSON.stringify({
      asin, status: o.status, error: o.error, zip: o.zip, location: o.raw?.locationText,
      price: o.priceCents, currency: o.currency, reference: [o.referencePriceLabel, o.referencePriceCents, o.strikethroughPresent],
      rating: o.rating, ratings: o.ratingsCount, brand: brandFromByline(o.raw?.bylineText || ''), byline: o.raw?.bylineText,
      bsr: roboticRank(o.bsrRanks), bsrText: o.bsrText, points: [o.pointsText, o.pointsRate],
      deals: o.raw?.dealTexts, coupons: o.raw?.couponTexts, types: o.promotionTypes, availability: o.availability,
      screenshot: o.evidence?.image ? path.join(directory, 'screenshots', o.evidence.image) : null,
    }, null, 2));
  }
} finally { await collector.close(); }
```

- [ ] **Step 2: 运行日本站核对**（需用户同意脚本访问亚马逊；会打开无界面 Chrome，访问间隔 ≥10 秒）

Run: `node scripts/market-check.ts JP B0DZ2D6P65 B0GWDG6XPC B0F1FCM99S`
Expected 逐项：`status: complete`；`zip: 100-0001` 且 `location` 含 `100-0001`；`currency: JPY`、`price` 为整数日元×100；B0DZ2D6P65 的 `reference` 为 `参考価格`、带金额、`true`；`rating`、`ratings` 非空；`brand` 为 `Ilife`；`bsr.category` 为 `ロボット型クリーナー`；`points` 有值时形如 `218pt (1%)`；查看截图确认与页面一致。

- [ ] **Step 3: 修正不一致项**

对每个不一致字段：先把脚本输出中的真实原文写成失败测试（`tests/domain.test.ts` 或 `tests/catalog.test.ts`），再修改 `pageRules.JP` 或 collector 中对应逻辑，重跑测试与脚本直到全部一致。邮编若停在用户地址或空白，按 Task 5 的两格输入分支调整选择器（用截图判断实际输入框结构）。

- [ ] **Step 4: 提交**

```bash
npm run check
git add scripts/market-check.ts shared/markets.ts server/collector.ts tests/
git commit -m "feat: live market check script; Japan rules verified on real pages"
```
然后请用户重启服务，添加日本站商品，观察一轮定时采集。

---

### Task 12: 墨西哥站核对

**Files:**
- Modify: 依核对结果修正 `shared/markets.ts` 的 `pageRules.MX` / `server/collector.ts`，并补测试

- [ ] **Step 1: 运行核对**

Run: `node scripts/market-check.ts MX B0DXPXTD87 B0DHKQXMF9 B0GDXV2KJ4`
Expected：`zip: 06600`、`location` 含 `06600`；`currency: MXN`；B0DHKQXMF9 `reference` 为 `Precio anterior` 且 `true`；`brand`：B0DXPXTD87 为 `ILIFE`、B0DHKQXMF9 为 `Tapo`；`bsr.category` 为 `Robots Aspiradores`；缺货商品 `availability` 为 `No disponible…` 且价格为空时状态为 `partial`。

- [ ] **Step 2: 修正不一致项**（同 Task 11 Step 3，用 `pageRules.MX`）

- [ ] **Step 3: 提交**

```bash
npm run check
git add shared/markets.ts server/collector.ts tests/
git commit -m "fix: Mexico rules verified on real pages"
```

---

### Task 13: 文档

**Files:**
- Modify: `使用说明.md`、`AGENTS.md`、`docs/superpowers/specs/2026-10-13-multi-market-price-monitoring-design.md`

- [ ] **Step 1: 使用说明**

- “日常使用”增加“站点标签与我方/竞品”条目：默认美国站；站点标签记在当前浏览器；品牌待识别商品在竞品表；每站点上限 50；四站加满约 200 个、一轮 70–80 分钟，“每 1 小时”时未完成的时段会被跳过。
- “采集设置”说明改为 4 个站点各一栏邮编及默认值。
- 新增“日本站积分”说明：只记录购买区“数字pt (N%)”，不算活动，不参与估算价；全站积分横幅不记录。
- 说明 JP/MX 不做 Coupon/CODE/结账优惠估算价，活动类型未明确时显示“类型待核实”。
- “本地文件与备份”补 `data/browser-profile-jp/`、`data/browser-profile-mx/`。
- 开发检查补 `node scripts/market-check.ts <站点> <ASIN>…`。

- [ ] **Step 2: AGENTS.md**

在“项目边界与验证”下加一行：
`- 站点差异集中在 shared/markets.ts（站点注册表与 pageRules）。新增或修正站点规则时，先用 scripts/market-check.ts 取得真实页面原文并写成测试，再改规则；不要在业务代码里新增 market === 'XX' 分支。`

- [ ] **Step 3: spec 校正**

spec 第 4 节“Excel 增加‘积分原文’列”改为“Excel 评分表为日本站商品增加‘积分原文’行”（避免每日期多一列打乱现有列位置），并在状态行注明“已实施”。

- [ ] **Step 4: 提交**

```bash
git add 使用说明.md AGENTS.md docs/superpowers/specs/2026-10-13-multi-market-price-monitoring-design.md
git commit -m "docs: multi-market usage, maintainer rule and spec correction"
```

---

## Self-Review 记录

- **Spec 覆盖**：站点配置（T1、T5）、邮编（T2）、币种/积分（T3）、品牌与 BSR（T4）、活动与库存（T6）、添加商品与上限（T7）、验证暂停（T8）、站点标签与子表、添加对话框品牌、设置、价格与积分显示（T9）、导出（T10）、分步上线与实采核对（T11、T12）、文档（T13）。评论模块不扩展（T1 用 `ReviewMarket` 锁定）。
- **偏离 spec 一处**：Excel 积分由“列”改为评分表“行”，原因见 T13 Step 3。
- **类型一致**：`Market`、`Currency`、`MarketConfig`、`PageRules`、`TableSide`、`zipFor`、`normalizeSettings`、`tableProducts` 在定义任务与使用任务中名称一致。
