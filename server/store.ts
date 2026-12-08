import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Product, Observation, DailyCell, Run, Settings, Market, DashboardRevisions } from '../shared/types.ts';
import { dayInShanghai, validateSettings } from './domain.ts';
import { normalizeSettings } from './settings.ts';
import { observedPromotionTypes } from '../shared/promotions.ts';
import { availabilitySignal } from '../shared/availability.ts';
import { displayPrice } from '../shared/pricing.ts';
import { brandFromByline, brandFromTitle, normalizeBrand, ownBrandFromTitle } from '../shared/catalog.ts';
import { marketConfig } from '../shared/markets.ts';
import { preparePriceSummaries } from './price-summaries.ts';

export const defaults: Settings = { reviewTimes: ['08:00', '20:00'], reviewGapMinutes: 20, zip: '10001', deZip: '10115', zips: { US: '10001', DE: '10115', JP: '100-0001', MX: '06600' }, time: '00:00', priceIntervalHours: 2, enabled: true, silent: true, timezone: 'Asia/Shanghai' };
const germanAsins = ['B0H4PYWXWZ', 'B0F2TF7RJP', 'B0GTP9GG42', 'B0H3Z1CSKH'];
export function normalizeGroup(name: unknown) {
  if (typeof name !== 'string') throw new Error('分组名称格式错误');
  const group = name.trim().replace(/\s+/g, ' ');
  if (group.length > 40) throw new Error('分组名称最多 40 个字符');
  return group;
}
export class Store {
  db: DatabaseSync;
  private dailyDayCache = new Map<string, { version: number; cells: DailyCell[] }>();
  private dailyCacheDataVersion = -1;
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA cache_size=-65536; PRAGMA temp_store=MEMORY;${file !== ':memory:' ? ' PRAGMA synchronous=NORMAL;' : ''}
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS products (asin TEXT PRIMARY KEY, market TEXT NOT NULL DEFAULT 'US', title TEXT NOT NULL DEFAULT '', image TEXT, active INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, day TEXT NOT NULL, slot TEXT, status TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs ((1)) WHERE status IN ('running','paused');
      CREATE TABLE IF NOT EXISTS observations (id INTEGER PRIMARY KEY, asin TEXT NOT NULL REFERENCES products(asin), day TEXT NOT NULL, capturedAt TEXT NOT NULL, status TEXT NOT NULL, runId INTEGER, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS observations_day ON observations(day,asin,capturedAt);`);
    if (!this.db.prepare('PRAGMA table_info(products)').all().some(row => row.name === 'market')) this.db.exec("ALTER TABLE products ADD COLUMN market TEXT NOT NULL DEFAULT 'US'");
    if (!this.db.prepare('PRAGMA table_info(runs)').all().some(row => row.name === 'slot')) this.db.exec('ALTER TABLE runs ADD COLUMN slot TEXT');
    const productColumns = new Set(this.db.prepare('PRAGMA table_info(products)').all().map(row => String(row.name)));
    if (!productColumns.has('brand')) this.db.exec("ALTER TABLE products ADD COLUMN brand TEXT NOT NULL DEFAULT ''");
    if (!productColumns.has('brandSource')) this.db.exec("ALTER TABLE products ADD COLUMN brandSource TEXT NOT NULL DEFAULT ''");
    if (!productColumns.has('productGroup')) this.db.exec("ALTER TABLE products ADD COLUMN productGroup TEXT NOT NULL DEFAULT ''");
    this.db.exec('BEGIN');
    try {
      for (const row of this.db.prepare("SELECT id,day,payload FROM runs WHERE kind='scheduled' AND slot IS NULL").all()) {
        const prior = JSON.parse(String(row.payload)) as Run;
        this.db.prepare('UPDATE runs SET slot=? WHERE id=?').run(`${row.day}T${prior.settings?.time || defaults.time}`, row.id as number);
      }
      this.db.exec("DROP INDEX IF EXISTS one_scheduled_day; CREATE UNIQUE INDEX IF NOT EXISTS one_scheduled_slot ON runs(slot) WHERE kind='scheduled'");
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    preparePriceSummaries(this.db);
  }
  close() { this.db.close(); }
  dataVersion(): number { return Number(this.db.prepare('PRAGMA data_version').get()?.data_version ?? 0); }
  settings(): Settings { const row = this.db.prepare("SELECT value FROM meta WHERE key='settings'").get(); if (!row) return normalizeSettings(defaults); const stored = JSON.parse(String(row.value)); return normalizeSettings({ ...defaults, zips: undefined, ...stored }); }
  setSettings(value: unknown) { const settings = validateSettings(value); this.db.prepare("INSERT INTO meta VALUES ('settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(settings)); return settings; }
  seed(products: { asin: string; image?: string | null; active?: boolean; note?: string; market?: string }[]) {
    if (this.db.prepare("SELECT 1 FROM meta WHERE key='seeded'").get()) { this.migrateGermanProducts(); return; }
    this.db.exec('BEGIN');
    try {
      this.addProducts(products.map(p => p.asin));
      for (const p of products) {
        if (p.image) this.db.prepare('UPDATE products SET image=? WHERE asin=?').run(p.image, p.asin);
        if (p.market) {
          if (!['US', 'DE'].includes(p.market)) throw new Error('种子商品站点错误');
          this.db.prepare('UPDATE products SET market=? WHERE asin=?').run(p.market, p.asin);
        }
      }
      for (const p of products) {
        if (p.active === false) this.db.prepare('UPDATE products SET active=0 WHERE asin=?').run(p.asin);
        if (p.note) this.db.prepare('UPDATE products SET note=? WHERE asin=?').run(p.note, p.asin);
      }
      this.db.prepare("INSERT INTO meta VALUES ('seeded','true')").run();
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    this.migrateGermanProducts();
  }
  migrateGermanProducts() {
    this.migrateBrands();
    if (this.db.prepare("SELECT 1 FROM meta WHERE key='german-market-v1'").get()) return;
    this.db.exec('BEGIN');
    try {
      const update = this.db.prepare("UPDATE products SET market='DE', active=CASE WHEN removed=0 AND note='德国站，暂不采集' THEN 1 ELSE active END, note=CASE WHEN note='德国站，暂不采集' THEN '德国站 · 邮编 10115' ELSE note END WHERE asin=?");
      for (const asin of germanAsins) update.run(asin);
      this.db.prepare("INSERT INTO meta VALUES ('german-market-v1','true')").run();
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  // One-time backfill from US titles; German titles start with model numbers, so
  // those products get their brand from the store byline on the next capture.
  migrateBrands() {
    this.migrateOwnBrandTitles();
    if (this.db.prepare("SELECT 1 FROM meta WHERE key='brand-v1'").get()) return;
    this.db.exec('BEGIN');
    try {
      const update = this.db.prepare("UPDATE products SET brand=?, brandSource='auto' WHERE asin=? AND brandSource=''");
      for (const row of this.db.prepare("SELECT asin,title FROM products WHERE market='US'").all()) {
        const brand = brandFromTitle(String(row.title));
        if (brand) update.run(brand, String(row.asin));
      }
      this.db.prepare("INSERT INTO meta VALUES ('brand-v1','true')").run();
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  // One-time pass for any marketplace: products still without a brand whose title starts with ours.
  migrateOwnBrandTitles() {
    if (this.db.prepare("SELECT 1 FROM meta WHERE key='brand-v2'").get()) return;
    this.db.exec('BEGIN');
    try {
      for (const row of this.db.prepare("SELECT asin,title FROM products WHERE brandSource=''").all()) this.fillBrand(String(row.asin), '', String(row.title));
      this.db.prepare("INSERT INTO meta VALUES ('brand-v2','true')").run();
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  // The store byline is the source of truth; an own-brand title covers products not yet captured.
  fillBrand(asin: string, bylineText: string, title: string) {
    const brand = brandFromByline(bylineText) || ownBrandFromTitle(title);
    if (brand) this.updateAutoBrand(asin, brand);
  }
  updateAutoBrand(asin: string, brand: string) {
    this.db.prepare("UPDATE products SET brand=?, brandSource='auto' WHERE asin=? AND brandSource<>'manual'").run(normalizeBrand(brand), asin);
  }
  products(includeRemoved = false): Product[] {
    return this.db.prepare(`SELECT * FROM products ${includeRemoved ? '' : 'WHERE removed=0'} ORDER BY createdAt, rowid`).all().map(r => ({ ...r, active: Boolean(r.active), removed: Boolean(r.removed) })) as unknown as Product[];
  }
  // Without a marketplace an existing product keeps its own; new products default to US.
  // The 50-product limit applies to each marketplace; restoring a removed product counts again.
  addProducts(asins: string[], markets: Partial<Record<string, Market>> = {}, brand = '', productGroup = '') {
    const group = normalizeGroup(productGroup);
    const existing = new Map(this.products(true).map(p => [p.asin, p]));
    const unique = [...new Set(asins)];
    if (unique.some(a => !/^[A-Z0-9]{10}$/.test(a))) throw new Error('ASIN 格式错误');
    if (brand) normalizeBrand(brand);
    const target = (asin: string): Market => markets[asin] || existing.get(asin)?.market || 'US';
    for (const market of new Set(unique.map(target))) {
      const active = new Set(this.products().filter(p => p.market === market).map(p => p.asin));
      const incoming = unique.filter(a => target(a) === market && !active.has(a));
      if (active.size + incoming.length > 50) throw new Error(`${marketConfig[market].label}最多关注 50 个 ASIN，请先移除不再关注的商品`);
    }
    for (const asin of unique) {
      const current = existing.get(asin); const market = markets[asin];
      if (current && market && current.market !== market && this.db.prepare('SELECT 1 FROM observations WHERE asin=? LIMIT 1').get(asin)) throw new Error(`${asin} 已有${marketConfig[current.market].label}历史记录，不能改为${marketConfig[market].label}；如需监控另一站点，请先移除`);
    }
    const stmt = this.db.prepare('INSERT INTO products(asin,market,createdAt) VALUES (?,?,?) ON CONFLICT(asin) DO UPDATE SET removed=0, active=1');
    const move = this.db.prepare('UPDATE products SET market=? WHERE asin=?');
    for (const asin of unique) {
      stmt.run(asin, markets[asin] || 'US', new Date().toISOString());
      if (markets[asin] && existing.get(asin)?.market !== markets[asin]) move.run(markets[asin]!, asin);
    }
    if (brand.trim()) for (const asin of unique) this.updateProduct(asin, { brand });
    if (group) for (const asin of unique) this.updateProduct(asin, { productGroup: group });
  }
  updateProduct(asin: string, patch: { active?: boolean; removed?: boolean; title?: string; image?: string | null; brand?: string; productGroup?: string }) {
    if (!this.db.prepare('SELECT 1 FROM products WHERE asin=?').get(asin)) throw new Error('商品不存在');
    // A manual brand is kept until it is cleared; clearing lets the next capture fill it again.
    if (patch.brand !== undefined) { const brand = normalizeBrand(patch.brand); this.db.prepare('UPDATE products SET brand=?, brandSource=? WHERE asin=?').run(brand, brand ? 'manual' : '', asin); }
    if (patch.productGroup !== undefined) this.db.prepare('UPDATE products SET productGroup=? WHERE asin=?').run(normalizeGroup(patch.productGroup), asin);
    for (const key of ['active', 'removed', 'title', 'image'] as const) {
      if (patch[key] !== undefined) this.db.prepare(`UPDATE products SET ${key}=? WHERE asin=?`).run(typeof patch[key] === 'boolean' ? Number(patch[key]) : patch[key] as string | null, asin);
    }
    if (patch.removed) this.db.prepare('UPDATE products SET active=0 WHERE asin=?').run(asin);
  }
  // Enabled products with no record at all yet (e.g. added while the service was stopped).
  neverCaptured(): string[] {
    return this.db.prepare('SELECT asin FROM products p WHERE removed=0 AND active=1 AND NOT EXISTS (SELECT 1 FROM observations o WHERE o.asin=p.asin) ORDER BY createdAt, rowid').all().map(r => String(r.asin));
  }
  saveObservation(o: Observation, runId?: number) {
    const result = this.db.prepare('INSERT INTO observations(asin,day,capturedAt,status,runId,payload) VALUES(?,?,?,?,?,?)').run(o.asin, o.day, o.capturedAt, o.status, runId ?? null, JSON.stringify(o));
    return { ...o, id: Number(result.lastInsertRowid), runId };
  }
  decodeObservation(row: Record<string, unknown>): Observation { return { market: 'US', ...JSON.parse(String(row.payload)), id: Number(row.id), runId: row.runId ? Number(row.runId) : undefined }; }
  observations(asin: string, day: string) { return this.db.prepare('SELECT * FROM observations WHERE asin=? AND day=? ORDER BY capturedAt DESC,id DESC').all(asin, day).map(r => this.decodeObservation(r)); }
  dashboardRevisions(from: string, to: string, today: string): Omit<DashboardRevisions, 'generation'> {
    const row = this.db.prepare(`SELECT
      (SELECT version FROM dashboard_revisions WHERE scope='catalog') AS catalog,
      (SELECT version FROM dashboard_revisions WHERE scope=?) AS today,
      (SELECT SUM(version) FROM dashboard_revisions WHERE scope BETWEEN ? AND ? AND scope<>?) AS history`
    ).get(today, from, to, today)!;
    return { catalog: Number(row.catalog ?? 0), today: Number(row.today ?? 0), history: Number(row.history ?? 0) };
  }
  // The summary rows omit raw evidence. Both sources use the same daily selection rules.
  private buildDailyCells(rows: Iterable<Record<string, unknown>>): DailyCell[] {
    const groups = new Map<string, Observation[]>();
    for (const row of rows) {
      const o = this.decodeObservation(row); const key = `${o.asin}:${o.day}`;
      let list = groups.get(key);
      if (!list) { list = []; groups.set(key, list); }
      list.push(o);
    }
    return [...groups.values()].map(items => {
      const superseded = new Set(items.map(o => o.correctionOf).filter((id): id is number => id != null));
      const current = items.filter(o => o.id == null || !superseded.has(o.id));
      const observedPromotions: NonNullable<DailyCell['observedPromotions']> = [];
      const seen = new Set<string>();
      for (const o of current) {
        if (!['complete', 'partial'].includes(o.status)) continue;
        for (const type of observedPromotionTypes(o)) {
          if (seen.has(type)) continue;
          seen.add(type);
          observedPromotions.push({ type, observedAt: o.capturedAt, priceCents: o.priceCents, currency: o.currency });
        }
      }
      const availabilityObservation = current.find(o => availabilitySignal(o) !== null);
      const availability = availabilityObservation ? { outOfStock: availabilitySignal(availabilityObservation) === true, capturedAt: availabilityObservation.capturedAt, rawText: availabilityObservation.availability } : null;
      const valid = current.filter(o => ['complete', 'partial'].includes(o.status));
      const lowestPrice = valid.reduce<Observation | null>((best, o) => {
        const price = displayPrice(o).cents;
        if (price === null) return best;
        const bestPrice = best ? displayPrice(best).cents : null;
        return bestPrice === null || price < bestPrice ? o : best;
      }, null);
      return { asin: items[0].asin, day: items[0].day, selected: valid.find(o => o.status === 'complete') || valid[0] || null, lowestPrice, latest: items[0], attempts: items.length, observedPromotions, availability };
    });
  }
  private cachedSummaryDaily(from: string, to: string): DailyCell[] | null {
    const fromMs = Date.parse(`${from}T00:00:00Z`);
    const toMs = Date.parse(`${to}T00:00:00Z`);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return null;
    const span = Math.round((toMs - fromMs) / 86400000) + 1;
    if (span > 120) return null;
    // PRAGMA data_version detects writes from other SQLite connections; same-connection writes bump dashboard_revisions via triggers.
    const dv = Number(this.db.prepare('PRAGMA data_version').get()?.data_version ?? 0);
    if (dv !== this.dailyCacheDataVersion) {
      this.dailyDayCache.clear();
      this.dailyCacheDataVersion = dv;
    }
    const revisions = new Map<string, number>();
    for (const row of this.db.prepare('SELECT scope, version FROM dashboard_revisions WHERE scope BETWEEN ? AND ?').all(from, to)) {
      revisions.set(String(row.scope), Number(row.version));
    }
    const allDays = Array.from({ length: span }, (_, i) => new Date(fromMs + i * 86400000).toISOString().slice(0, 10));
    const missing: string[] = [];
    for (const day of allDays) {
      const version = revisions.get(day) ?? 0;
      const cached = this.dailyDayCache.get(day);
      if (!cached || cached.version !== version) missing.push(day);
    }
    if (missing.length) {
      const placeholders = missing.map(() => '?').join(',');
      const rows = this.db.prepare(`SELECT id,runId,payload FROM observation_summaries WHERE day IN (${placeholders}) ORDER BY capturedAt DESC,id DESC`).iterate(...missing);
      const computed = this.buildDailyCells(rows);
      const byDay = new Map<string, DailyCell[]>();
      for (const cell of computed) {
        let list = byDay.get(cell.day);
        if (!list) { list = []; byDay.set(cell.day, list); }
        list.push(cell);
      }
      for (const day of missing) {
        this.dailyDayCache.set(day, { version: revisions.get(day) ?? 0, cells: byDay.get(day) ?? [] });
      }
      while (this.dailyDayCache.size > 400) {
        const oldest = this.dailyDayCache.keys().next().value;
        if (oldest === undefined) break;
        this.dailyDayCache.delete(oldest);
      }
    }
    const result: DailyCell[] = [];
    for (let i = allDays.length - 1; i >= 0; i--) {
      const entry = this.dailyDayCache.get(allDays[i]);
      if (entry?.cells.length) result.push(...entry.cells);
    }
    return result;
  }
  daily(from: string, to: string, asins?: string[], source: 'full' | 'summary' = 'full'): DailyCell[] {
    if (asins && !asins.length) return [];
    if (source === 'summary' && !asins) {
      const cached = this.cachedSummaryDaily(from, to);
      if (cached !== null) return cached;
    }
    const only = asins ? ` AND asin IN (${asins.map(() => '?').join(',')})` : '';
    const table = source === 'summary' ? 'observation_summaries' : 'observations';
    return this.buildDailyCells(this.db.prepare(`SELECT id,runId,payload FROM ${table} WHERE day BETWEEN ? AND ?${only} ORDER BY capturedAt DESC,id DESC`).iterate(from, to, ...(asins ?? [])));
  }
  createRun(kind: Run['kind'], asins: string[], day = dayInShanghai(new Date()), scheduledSlot?: string): Run {
    if (this.activeRun()) throw new Error('已有采集任务，请等待完成或先取消');
    if (!asins.length) throw new Error('没有可采集的关注商品');
    const run: Run = { id: 0, kind, day, asins, status: 'running', pauseReason: null, startedAt: new Date().toISOString(), finishedAt: null, nextIndex: 0, successes: 0, partials: 0, failures: 0, message: '等待采集', settings: this.settings(), deferredAsins: [], verificationMarkets: [] };
    const slot = kind === 'scheduled' ? scheduledSlot || `${day}T${run.settings.time}` : null;
    const result = this.db.prepare('INSERT INTO runs(kind,day,slot,status,payload) VALUES(?,?,?,?,?)').run(kind, day, slot, run.status, JSON.stringify(run));
    run.id = Number(result.lastInsertRowid); return run;
  }
  updateRun(run: Run) { this.db.prepare('UPDATE runs SET status=?,payload=? WHERE id=?').run(run.status, JSON.stringify(run), run.id); }
  decodeRun(row: Record<string, unknown> | undefined): Run | null { return row ? { ...JSON.parse(String(row.payload)), id: Number(row.id) } : null; }
  activeRun() { return this.decodeRun(this.db.prepare("SELECT * FROM runs WHERE status IN ('running','paused') LIMIT 1").get()); }
  run(id: number) { return this.decodeRun(this.db.prepare('SELECT * FROM runs WHERE id=?').get(id)); }
  failedAsins(runId: number): string[] {
    const run = this.run(runId); if (!run) return [];
    const enabled = new Set(this.products().filter(p => p.active).map(p => p.asin));
    const processed = new Set(run.asins.slice(0, run.nextIndex));
    const latest = new Map<string, string>();
    for (const row of this.db.prepare('SELECT asin,status FROM observations WHERE runId=? ORDER BY id DESC').all(runId)) {
      const asin = String(row.asin);
      if (!latest.has(asin)) latest.set(asin, String(row.status));
    }
    return run.asins.filter(asin => processed.has(asin) && enabled.has(asin) && ['failed', 'mismatch', 'blocked'].includes(latest.get(asin) || ''));
  }
  lastRun() { return this.decodeRun(this.db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get()); }
  lastScheduledDay(): string | null { const row = this.db.prepare("SELECT day FROM runs WHERE kind='scheduled' ORDER BY day DESC LIMIT 1").get(); return row ? String(row.day) : null; }
  hasScheduledSlot(slot: string) { return Boolean(this.db.prepare("SELECT 1 FROM runs WHERE kind='scheduled' AND slot=?").get(slot)); }
  recover() {
    const run = this.activeRun();
    if (!run) return false;
    if (run.day !== dayInShanghai(new Date())) {
      this.updateRun({ ...run, status: 'cancelled', finishedAt: new Date().toISOString(), message: '跨日未完成任务已结束；已取得的历史保留' });
      return false;
    }
    if (run.status === 'paused') return run.pauseReason === 'interrupted';
    this.updateRun({ ...run, status: 'paused', pauseReason: 'interrupted', message: '程序上次退出时任务未完成，正在从未完成的商品恢复' });
    return true;
  }
}
