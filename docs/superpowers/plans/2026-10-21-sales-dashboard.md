# 销量看板（异动优先）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 「销量」 page per marketplace that opens on anomaly cards (sales drop, surge, low stock, idle ads, ACoAS up) with the period's price/promotion/BSR/rating changes, above a table/heatmap of all own products, fed every 4 hours from LingXing.

**Architecture:** Pure alert rules (`server/sales-alerts.ts`) and context lines (`server/sales-context.ts`) over the existing `sales_days` table; a `SalesSync` scheduler (`server/sales-sync.ts`) refreshes the last 7 local days per market and raises bell events; `server/sales-api.ts` serves one `SalesView` per market; `src/sales.tsx` renders it. Shared types live in `shared/sales.ts`.

**Tech Stack:** Node 24 (type stripping — no TS parameter properties/enums), Express 5, node:sqlite, React 19, `node --test`.

**Spec:** `docs/superpowers/specs/2026-10-21-sales-dashboard-design.md`

## Global Constraints

- Products in scope: `products` rows with `removed=0`, `productGroup=''`, `isOwnBrand(brand)` — same filter as `scripts/sales-import.ts`.
- Days are the marketplace's local order date (`marketConfig[m].timezoneId`). Local "today" is partial: shown as 「今天（进行中）」, never used in alerts.
- Default rules (all editable): drop ≤ 50 % of baseline; baseline = median of the 14 days before the last 3; baseline < 3 units/day → no drop/surge alert; surge ≥ 2×; FBA stock days < 20; idle ads = 3 days at 0 units with spend ≥ US 30 / DE 30 / JP 4500 / MX 600; ACoAS up ≥ 5 points with last-7-day spend ≥ US 100 / DE 100 / JP 15000 / MX 2000.
- Gross profit is never shown.
- Only LingXing read tools; `data/lingxing.json` is the only place the key is written; the key is never sent back to the browser.
- Refresh every 4 hours per market (retry failed markets after 30 minutes); bell summary once per market per local day, not before 09:00 local; sync-failure bell at most once per 6 hours.
- Permissions: viewing needs none; 「立即更新」 = `collect`; rules and LingXing config = `settings`. No new permission keys.
- Money shown in each market's own currency, never converted. UI copy in Chinese.
- Each task is its own commit; `npm run check` must pass (capture `rc`, commit only when 0).

## Review Focus

1. A product added to the watch list today has no `sales_days` rows → the next sync backfills 30 days; until then it shows 「暂无领星数据」, no alert, no crash. (Task 3 test `backfills 30 days for a product without rows`.)
2. Market time zones straddle Beijing midnight (JP ahead, US/MX behind) → "yesterday" is computed per market, not from Beijing time. (Task 1 test `localDay uses the marketplace time zone`.)
3. LingXing key expired / endpoint down → page keeps the last data, shows 「领星更新失败：…」 and the last success time; one bell event per 6 h. (Task 3 test `failure keeps data, records the error and notifies once`.)
4. FBM product (no `stockDays`), zero sessions or zero sales → no low-stock alert, ratios show 「—」, no `NaN`/`Infinity`. (Task 1 test `null and zero metrics never alert or divide`.)
5. A product removed from the watch list or switched to a competitor brand → disappears from the page and alerts at once, its stored rows stay. (Task 4 test `view only lists in-scope products`.)

---

### Task 1: Shared sales types, rules and the alert engine

**Files:**
- Create: `shared/sales.ts`, `server/sales-alerts.ts`, `tests/sales-alerts.test.ts`
- Modify: `server/sales.ts` (import `SalesMetrics` from `shared/sales.ts` and re-export it; no behaviour change)

**Interfaces:**
- Produces (`shared/sales.ts`):
  - `type SalesAlertType = 'drop' | 'surge' | 'low_stock' | 'idle_ads' | 'acos_up'`
  - `salesAlertLabels: Record<SalesAlertType, string>` = 销量突然下跌 / 销量明显上涨 / 库存不够 / 没销量还在花广告 / 广告变贵
  - `interface SalesMetrics` (moved verbatim from `server/sales.ts`)
  - `interface SalesRules { dropRatio: number; surgeRatio: number; minBaseline: number; baselineDays: number; recentDays: number; stockDays: number; idleDays: number; idleSpend: Record<Market, number>; acosRisePoints: number; acosMinSpend: Record<Market, number> }`
  - `defaultSalesRules: SalesRules` = `{ dropRatio: 0.5, surgeRatio: 2, minBaseline: 3, baselineDays: 14, recentDays: 3, stockDays: 20, idleDays: 3, idleSpend: { US: 30, DE: 30, JP: 4500, MX: 600 }, acosRisePoints: 5, acosMinSpend: { US: 100, DE: 100, JP: 15000, MX: 2000 } }`
  - `normalizeSalesRules(value: unknown): SalesRules` — missing keys take defaults; throws `Error('销量提醒规则格式不正确')` when `dropRatio ∉ (0,1)`, `surgeRatio ≤ 1`, any day count not an integer in 1..60, or any money < 0.
  - `localDay(market: Market, now: Date): string` (YYYY-MM-DD in `marketConfig[market].timezoneId`), `shiftDay(day: string, n: number): string`
  - `salesMoney(value: number | null, currency: string): string` — `Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 })`, `'—'` for null/empty currency.
  - `interface SalesAlert { type: SalesAlertType; asin: string; summary: string; context: string[] }`
  - `interface SalesRow { asin: string; label: string; image: string | null; days: Record<string, SalesMetrics> }`
  - `interface SalesView { market: Market; currency: string; today: string; days: string[]; rows: SalesRow[]; alerts: SalesAlert[]; alertCounts: Record<Market, number>; updatedAt: string | null; lastError: string | null; configured: boolean; rules: SalesRules }` (`days` = 30 local days ending today, ascending)
- Produces (`server/sales-alerts.ts`): `median(values: number[]): number | null`; `salesAlerts(market: Market, days: string[], series: Map<string, Record<string, SalesMetrics>>, rules: SalesRules): SalesAlert[]` — `days` ascending and ending at local yesterday; `context` left `[]`.

Rules per ASIN (`series.get(asin)[day]`, a missing day counts as 0 units / 0 spend):
- recent = mean units of the last `recentDays` days; baseline = `median` of the `baselineDays` days before them; drop/surge only when at least 7 baseline days have rows and baseline ≥ `minBaseline`.
- `low_stock`: `stockDays` of the last day not null and < `rules.stockDays`.
- `idle_ads`: last `idleDays` days all 0 units and their spend sum ≥ `idleSpend[market]`.
- `acos_up`: last 7 vs previous 7 days, both with sales > 0, last-7 spend ≥ `acosMinSpend[market]`, ACoAS (spend/sales) rise ≥ `acosRisePoints`.
- Summary copy (numbers rounded to integers except ACoAS with one decimal):
  `近 3 天日均 4 件，平时 10 件（▼ 60%）` · `近 3 天日均 25 件，平时 10 件（▲ 150%）` · `FBA 可售约 12 天` · `连续 3 天 0 单，广告花费 $35` · `ACoAS 10.0% → 16.0%（近 7 天花费 $160）`
- Order: drop, idle_ads, low_stock, acos_up, surge; within a type, bigger change first.

- [ ] **Step 1: Write the failing tests** in `tests/sales-alerts.test.ts`, building series with a helper `day(units, extra?)` over 17 consecutive days ending 2026-10-20:
  - `median ignores promo spikes`: `median([10,10,60,60,10,10,10,10,10,10,10,10,10,10]) === 10`; `median([]) === null`; `median([1,2,3,4]) === 2.5`.
  - `drop below half of the usual level`: baseline days 10 (two of them 60), last 3 days 4 → one `drop` alert, summary `近 3 天日均 4 件，平时 10 件（▼ 60%）`.
  - `small sellers and new products do not alert`: baseline 2/day then 0 → none; a product with only 5 days of rows → no drop/surge.
  - `surge`: baseline 10, last 3 days 25 → summary `近 3 天日均 25 件，平时 10 件（▲ 150%）`.
  - `low stock`: last day `stockDays: 12` → `FBA 可售约 12 天`; `stockDays: null` → none.
  - `idle ads in local currency`: US last 3 days 0 units, spend 15/10/10 → `连续 3 天 0 单，广告花费 $35`; same spend in JP → none.
  - `acos up`: previous 7 days spend 100 / sales 1000, last 7 spend 160 / sales 1000 → `ACoAS 10.0% → 16.0%（近 7 天花费 $160）`; last-7 spend 90 → none.
  - `null and zero metrics never alert or divide`: all-null metrics and zero sales → `[]`, and no summary contains `NaN` or `Infinity`.
  - `localDay uses the marketplace time zone`: `localDay('JP', new Date('2026-10-20T16:30:00Z')) === '2026-10-21'`, `localDay('US', …same) === '2026-10-20'`.
  - `rules are validated`: `normalizeSalesRules({}).stockDays === 20`; `normalizeSalesRules({ dropRatio: 1.5 })` throws `/销量提醒规则/`.
- [ ] **Step 2:** `node --test tests/sales-alerts.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement `shared/sales.ts` and `server/sales-alerts.ts` as specified; move `SalesMetrics` and update `server/sales.ts` imports.
- [ ] **Step 4:** `node --test tests/sales-alerts.test.ts tests/sales.test.ts` → PASS.
- [ ] **Step 5:** `npm run check` → rc 0; commit `feat(sales): alert rules for drops, surges, stock, idle ads and ACoAS`.

### Task 2: What else changed in the same period

**Files:**
- Create: `server/sales-context.ts`, `tests/sales-context.test.ts`

**Interfaces:**
- Consumes: `DailyCell` (`shared/types.ts`), `displayPrice` (`shared/pricing.ts`), `observedPromotionTypes`, `promotionLabels` (`shared/promotions.ts`).
- Produces: `periodChanges(cells: DailyCell[], negativeReviews: number): string[]` — `cells` are one ASIN's cells over the alert window (caller filters `store.daily(from, to)`), any order.

Compares the earliest and the latest cell that have a `selected` observation:
- displayed price change ≥ 5 % → `价格 $129.99 → $109.99` (format with the observation's currency, cents/100, two decimals; JPY no decimals)
- promotion types present only in the later cell → `新增活动：Coupon`; only in the earlier → `活动结束：Coupon` (labels from `promotionLabels`)
- first BSR rank (`bsrRanks[0]`) changes by ≥ 30 % → `BSR #16 → #25`
- rating changes by ≥ 0.1 → `评分 4.3 → 4.1`
- any day with `availability.outOfStock` → `页面显示缺货`
- `negativeReviews > 0` → `新增差评 2 条`
Fewer than one usable cell → `[]`.

- [ ] **Step 1: Write the failing tests** with two hand-made cells (2026-10-14 and 2026-10-20): price 12999 → 10999 cents USD, COUPON only in the first, BSR 16 → 25, rating 4.3 → 4.1, `negativeReviews` 2 → exactly `['价格 $129.99 → $109.99', '活动结束：Coupon', 'BSR #16 → #25', '评分 4.3 → 4.1', '新增差评 2 条']`; a 3 % price move and BSR 16 → 18 → `[]`; `periodChanges([], 0)` → `[]`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** `npm run check` → rc 0; commit `feat(sales): list the price, promotion, BSR and rating changes of an alert's period`.

### Task 3: Scheduled refresh from LingXing, with bell events

**Files:**
- Create: `server/sales-sync.ts`, `tests/sales-sync.test.ts`
- Modify: `shared/reviews.ts` (add `'sales_alerts' | 'sales_sync_failed'` to `ReviewEventType`), `server/review-events.ts` (`severityOf`: sales_alerts `warn`, sales_sync_failed `high`), `shared/review-event-text.ts` (`describeEvent` copy below), `server/sales.ts` (add `SalesStore.state()` / `setState()` on `meta` key `sales-sync`, and `SalesStore.hasRows(market, asin, from)`)

**Interfaces:**
- Consumes: `importSales`, `SalesStore`, `SalesClient` (`server/sales.ts`), `salesAlerts`, `localDay`, `shiftDay`.
- Produces:
  - `interface SalesSyncState { markets: Partial<Record<Market, { lastSuccess?: string; lastAttempt?: string; lastError?: string | null }>>; notified: Partial<Record<Market, string>> }`
  - `class SalesSync` — `constructor(options: { sales: SalesStore; events: ReviewEvents; products: () => { asin: string; market: Market }[]; client: () => SalesClient | null; rules: () => SalesRules; now?: () => Date })`; `tick(): Promise<void>`; `refresh(market?: Market): Promise<void>` (manual, ignores the 4 h wait); `start(): void` (`tick` every 30 min, `unref`); `stop(): void`; `busy: boolean`.
- `tick` per market that has products: refresh when `lastSuccess` is missing or ≥ 4 h old and `lastAttempt` is missing or ≥ 30 min old. Range `shiftDay(today, -6)..today` (local), or `shiftDay(today, -29)..today` when any of that market's ASINs has no row since `shiftDay(today, -29)`. One market at a time; `busy` prevents overlap.
- Failure: keep rows, set `lastError` to the message, `events.addOnce('sales_sync_failed', '-', today, { market, error }, 6 * 3600_000)`.
- Notify: when local hour ≥ 9 and `notified[market] !== yesterday`, compute `salesAlerts` over the 30 days ending yesterday; if any, `events.add('sales_alerts', '-', yesterday, { market, count, items: alerts.map(a => ({ asin: a.asin, type: a.type })) })`; always set `notified[market] = yesterday`.
- `describeEvent`: `sales_alerts` → title `${marketConfig[market].label} ${count} 个产品销量异动`, detail = the distinct alert labels joined with `、`; `sales_sync_failed` → title `领星销量更新失败`, detail `${label}：${error}`.

- [ ] **Step 1: Write the failing tests** with a fake client (counts calls, returns rows for the requested range) and a fake clock:
  - `refreshes each market every 4 hours, not more`: two ticks 1 h apart → one import per market; a tick 4 h later → again.
  - `backfills 30 days for a product without rows`: a new US ASIN → that import's `start_date` is 29 days before local today.
  - `failure keeps data, records the error and notifies once`: client throws `领星密钥无效或已过期` → existing rows unchanged, `state().markets.US.lastError` holds the message, two failing ticks 1 h apart create one `sales_sync_failed` event.
  - `daily summary after 09:00 local, once`: at 08:30 JST no `sales_alerts`; at 09:10 JST one event with `count` matching `salesAlerts`; a second tick the same day adds none.
  - `no client configured → nothing happens` (`client: () => null`).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** `npm run check` → rc 0; commit `feat(sales): refresh from LingXing every 4 hours and report anomalies in the bell`.

### Task 4: Sales API, LingXing settings and wiring

**Files:**
- Create: `server/sales-api.ts`, `tests/sales-api.test.ts`
- Modify: `server/auth.ts` (`permissionFor`: `POST /api/sales/refresh` → `collect`; `PUT /api/sales/rules`, `PUT /api/sales/lingxing` → `settings`), `server/lingxing.ts` (add `parseLingxingInput(text: string, current: { url: string; key: string } | null): { url: string; key: string }`), `server/index.ts` (construct `SalesStore`, `SalesSync`; mount API; `salesSync.start()` unless `MONITOR_NO_SCHEDULE=1`; `salesSync.stop()` on shutdown), `tests/auth.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3, `Store.daily`, `ReviewStore.targets()` (labels: `model + color` as in the review page, else ASIN; image `image || listImage`), negative review counts from `review_events` (`type='new_negative'`, `day` in the window).
- Produces (HTTP):
  - `GET /api/sales?market=US` → `SalesView`; alerts get `context = periodChanges(...)` over the 17 days ending yesterday; `alertCounts` for all four markets.
  - `POST /api/sales/refresh` `{ market? }` → `{ ok: true }` after `salesSync.refresh(market)`; 409-style error `正在更新，请稍候` when `busy`.
  - `PUT /api/sales/rules` `{ rules }` → normalized rules, stored in `meta` key `sales-rules`.
  - `GET /api/sales/lingxing` → `{ configured: boolean; host: string | null; lastSuccess: Partial<Record<Market,string>> }` (never the key).
  - `PUT /api/sales/lingxing` `{ text }` — `parseLingxingInput` accepts the full MCP JSON (`mcpServers.*.url` + `headers['X-Mcp-Key']`) or a bare key (keeps the current url); url must start with `https://openmcp.lingxing.com/`; tries `get_my_sids` with the new config before writing `data/lingxing.json` (mode 0600); errors `领星配置格式不正确` / `领星接口验证失败：…`.

- [ ] **Step 1: Write the failing tests:**
  - `tests/auth.test.ts`: `permissionFor('POST','/api/sales/refresh',{}) === 'collect'`, `permissionFor('PUT','/api/sales/rules',{}) === 'settings'`, `permissionFor('PUT','/api/sales/lingxing',{}) === 'settings'`, `permissionFor('GET','/api/sales',{}) === null`.
  - `tests/sales-api.test.ts` (express app on an ephemeral port, in-memory `Store`, fake sync): `view only lists in-scope products` (a removed own product and a competitor with rows are absent; a grouped product absent); `today is marked and excluded from alerts` (`view.today` is the last of `view.days`; a today-only zero does not create `idle_ads`); `parseLingxingInput` accepts the pasted JSON and a bare key, rejects `http://evil.example`; `GET /api/sales/lingxing` response contains no key.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement and wire into `server/index.ts`. **Step 4:** run → PASS.
- [ ] **Step 5:** `npm run check` → rc 0; commit `feat(sales): sales API, LingXing settings and scheduler wiring`.

### Task 5: 销量 page, settings section, bell routing and docs

**Files:**
- Create: `src/sales.tsx`
- Modify: `src/main.tsx` (nav item 「销量」 under 每日观察 after 评论监控; `view: 'sales'`; topbar crumb; bell `onOpenEvent`: `sales_*` events → `setView('sales')` and select `payload.market`; settings modal: a 「领星与销量提醒」 section with its own save buttons calling `PUT /api/sales/lingxing` and `PUT /api/sales/rules`, wrapped in `perm-settings`), `src/style.css`, `scripts/ui-check.ts` (sales page smoke check), `使用说明.md` (new 「销量看板」 section: data source, refresh times, alert rules, key update)

**Interfaces:**
- Consumes: `GET /api/sales`, `POST /api/sales/refresh`, `SalesView`, `salesAlertLabels`, `salesMoney`.
- Produces: `export function SalesPanel({ market, onMarket }: { market: Market; onMarket: (m: Market) => void })`.

Layout (from the approved mockup C, `docs/superpowers/specs/2026-10-21-sales-dashboard-design.md` 「页面」):
- Header: eyebrow `AMAZON US / DE / JP / MX · SALES`, h1 「销量」, line 「领星数据更新于 10/21 08:05 · 按当地下单日期」 or 「领星更新失败：…」; button 「立即更新」 (`perm-collect`).
- Market tabs with `⚠ n` from `alertCounts`; remember the market in `localStorage` key `asin-diary:sales-site` (try/catch).
- Alert cards: label + product name/ASIN, `summary`, 14-day units sparkline, `context` lines; click scrolls to the product row. Empty → 「近期没有需要注意的产品」.
- Detail with toggle 「表格 / 热力表」 (remembered in `asin-diary:sales-view`): table = 近 7 天销量, 环比 (vs previous 7), 30 天走势, 销售额, ACoAS, 转化率 (units/sessions), 可售天数 (< rules.stockDays highlighted); heatmap = last 14 days, metric switch 销量 / 销售额 / 广告花费, totals row. Today's column labelled 「今天（进行中）」. Rows without data: 「暂无领星数据」.

- [ ] **Step 1:** Add the sales smoke check to `scripts/ui-check.ts`: seed `sales_days` for one US product with a 3-day drop, open the page, assert the card text `销量突然下跌` and `近 3 天日均`, switch to 热力表 and assert 14 day columns.
- [ ] **Step 2:** `node scripts/ui-check.ts` → FAIL. **Step 3:** implement. **Step 4:** `node scripts/ui-check.ts` → PASS; `npm run check` → rc 0.
- [ ] **Step 5:** Preview on port 4318 with a DB copy (`MONITOR_NO_SCHEDULE=1`) and check desktop and 375 px widths; then commit `feat(sales): 销量 page with anomaly cards, table and heatmap` and, separately, `docs: 销量看板 in the user guide`.
- [ ] **Step 6:** Push; confirm no active runs; `~/monitor.sh restart`; check the log for the first LingXing refresh and `GET /api/sales?market=US` on 127.0.0.1.
