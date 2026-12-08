import type { DatabaseSync } from 'node:sqlite';
import type { ReviewCapture, ReviewDay, ReviewEntry, ReviewRun, ReviewSnapshot, ReviewSummary, ReviewTarget } from '../shared/reviews.ts';
import { isReviewMarket, type ReviewMarket } from '../shared/reviews.ts';
import { dayInShanghai } from './domain.ts';
import { isReviewLimitError } from './review-domain.ts';
import { colorFromTitle, colorFromVariant, modelFromTitle } from '../shared/review-model.ts';

function groupLabel(value: string) {
  const label = value.trim();
  if (label.length > 40 || /[\x00-\x1f\x7f]/.test(label)) throw new Error('型号和颜色最多 40 个字符，且不能包含换行或控制字符');
  return label;
}
function reviewSku(value: string) {
  const sku = value.trim();
  if (sku.length > 80 || /[\x00-\x1f\x7f]/.test(sku)) throw new Error('SKU 名称最多 80 个字符，且不能包含换行或控制字符');
  return sku;
}
function reviewMarket(value: string): ReviewMarket {
  if (!isReviewMarket(value)) throw new Error('请选择美国、德国、日本或墨西哥站');
  return value;
}

// Snapshots from old all-variant runs: ratings were family-wide either way, but their written count
// was the whole family's, so it is reported as the family count and not as this variant's.
function variantScope(s: ReviewSnapshot): ReviewSnapshot {
  if (s.filters?.format !== 'all_formats') return s;
  return { ...s, familyWrittenTotal: s.familyWrittenTotal ?? s.writtenTotal, familyWrittenRaw: s.familyWrittenRaw ?? s.writtenRaw, writtenTotal: null, writtenRaw: '', writtenDelta: null };
}
export class ReviewStore {
  db: DatabaseSync;
  private mutationVersion = 0;
  private markChanged() { this.mutationVersion++; }
  bump() { this.mutationVersion++; }
  dataRevision() { return `${this.mutationVersion}:${this.db.prepare('PRAGMA data_version').get()?.data_version}`; }
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS review_targets (asin TEXT PRIMARY KEY, market TEXT NOT NULL DEFAULT 'US', sku TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', image TEXT, active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS review_runs (id INTEGER PRIMARY KEY, asin TEXT NOT NULL REFERENCES review_targets(asin), kind TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_review_run ON review_runs((1)) WHERE status IN ('running','paused');
      CREATE INDEX IF NOT EXISTS review_runs_asin_id ON review_runs(asin, id DESC);
      CREATE TABLE IF NOT EXISTS review_entries (asin TEXT NOT NULL, reviewId TEXT NOT NULL, firstSeen TEXT NOT NULL, lastSeen TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(asin,reviewId));
      CREATE TABLE IF NOT EXISTS review_captures (id INTEGER PRIMARY KEY, asin TEXT NOT NULL, reviewId TEXT NOT NULL, runId INTEGER NOT NULL REFERENCES review_runs(id), capturedAt TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(runId,reviewId));
      CREATE INDEX IF NOT EXISTS review_captures_lookup ON review_captures(asin, reviewId, capturedAt DESC, id DESC);
      CREATE TABLE IF NOT EXISTS review_snapshots (runId INTEGER PRIMARY KEY REFERENCES review_runs(id), asin TEXT NOT NULL, day TEXT NOT NULL, capturedAt TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS review_snapshot_asin ON review_snapshots(asin,capturedAt);`);
    const columns = new Set(db.prepare('PRAGMA table_info(review_targets)').all().map(row => String(row.name)));
    if (!columns.has('market')) db.exec("ALTER TABLE review_targets ADD COLUMN market TEXT NOT NULL DEFAULT 'US'");
    if (!columns.has('sku')) db.exec("ALTER TABLE review_targets ADD COLUMN sku TEXT NOT NULL DEFAULT ''");
    if (!columns.has('image')) db.exec('ALTER TABLE review_targets ADD COLUMN image TEXT');
    if (!columns.has('brand')) db.exec("ALTER TABLE review_targets ADD COLUMN brand TEXT NOT NULL DEFAULT ''");
    if (!columns.has('model')) db.exec("ALTER TABLE review_targets ADD COLUMN model TEXT NOT NULL DEFAULT ''");
    if (!columns.has('color')) db.exec("ALTER TABLE review_targets ADD COLUMN color TEXT NOT NULL DEFAULT ''");
    if (!columns.has('daily')) db.exec('ALTER TABLE review_targets ADD COLUMN daily INTEGER NOT NULL DEFAULT 0');
    const entryColumns = new Set(db.prepare('PRAGMA table_info(review_entries)').all().map(row => String(row.name)));
    if (!entryColumns.has('status')) db.exec("ALTER TABLE review_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    if (!entryColumns.has('missCount')) db.exec('ALTER TABLE review_entries ADD COLUMN missCount INTEGER NOT NULL DEFAULT 0');
    if (!entryColumns.has('missingSince')) db.exec('ALTER TABLE review_entries ADD COLUMN missingSince TEXT');
    for (const column of ['linkStatus', 'linkCheckedAt', 'linkImage', 'removedAt']) if (!entryColumns.has(column)) db.exec(`ALTER TABLE review_entries ADD COLUMN ${column} TEXT`);
    // Reviews are scheduled per time slot (twice a day) instead of once per day.
    if (!db.prepare('PRAGMA table_info(review_runs)').all().some(row => row.name === 'slot')) db.exec('ALTER TABLE review_runs ADD COLUMN slot TEXT');
    db.exec(`UPDATE review_runs SET slot=day || 'Tlegacy' WHERE kind='scheduled' AND slot IS NULL;
      DROP INDEX IF EXISTS one_review_scheduled_day;
      CREATE UNIQUE INDEX IF NOT EXISTS one_review_scheduled_slot ON review_runs(asin,slot) WHERE kind='scheduled';`);
    if (!db.prepare("SELECT 1 FROM meta WHERE key='review-seeded-v1'").get()) {
      this.addTarget('B0HB8ZSCD2');
      db.prepare("INSERT INTO meta VALUES('review-seeded-v1','true')").run();
    }
  }
  // Model and colour: set by hand, else recognised from the review page / watch-list title and the reviews' variant label.
  targets(): ReviewTarget[] {
    const products = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='products'").get();
    const rows = this.db.prepare(`SELECT t.*${products ? ', p.title AS listTitle, p.image AS listImage' : ''} FROM review_targets t${products ? ' LEFT JOIN products p ON p.asin=t.asin' : ''} ORDER BY t.createdAt, t.asin`).all();
    const needsVariant = rows.some(r => !String(r.color || ''));
    const topVariant = new Map<string, string>();
    if (needsVariant) {
      const variants = this.db.prepare(`WITH counts AS (
          SELECT asin, json_extract(payload,'$.variant') AS v, COUNT(*) AS n
          FROM review_entries
          WHERE status<>'removed' AND json_extract(payload,'$.variant')<>''
          GROUP BY asin, v
        )
        SELECT asin, v FROM (
          SELECT asin, v, ROW_NUMBER() OVER (PARTITION BY asin ORDER BY n DESC, v ASC) AS rn FROM counts
        ) WHERE rn=1`).all();
      for (const row of variants) topVariant.set(String(row.asin), String(row.v || ''));
    }
    return rows.map(({ listTitle, listImage, model, color, ...r }) => {
      const title = String(r.title || listTitle || '');
      const asin = String(r.asin);
      // listImage: the watch list's image of the same ASIN, shown until the target's own image is fetched.
      return { ...r, listImage: listImage || null, active: Boolean(r.active), daily: Boolean(r.daily), modelSet: String(model || ''), colorSet: String(color || ''),
        model: String(model || '') || modelFromTitle(title), color: String(color || '') || colorFromVariant(topVariant.get(asin) || '') || colorFromTitle(title) };
    }) as unknown as ReviewTarget[];
  }
  overview(preloadedTargets?: ReviewTarget[]) {
    const targets = preloadedTargets ?? this.targets();
    const countsByAsin = new Map<string, { total: number; negative: number; removed: number; suspected: number }>();
    for (const c of this.db.prepare(`SELECT asin, COUNT(*) AS total,
      SUM(status='active' AND json_extract(payload,'$.rating')<=3) AS negative,
      SUM(status='removed') AS removed, SUM(status='suspected') AS suspected
      FROM review_entries GROUP BY asin`).all()) {
      countsByAsin.set(String(c.asin), {
        total: Number(c.total || 0), negative: Number(c.negative || 0),
        removed: Number(c.removed || 0), suspected: Number(c.suspected || 0),
      });
    }
    const latestSnapshot = new Map<string, ReviewSnapshot>();
    for (const s of this.db.prepare(`SELECT asin, payload FROM (
      SELECT asin, payload, ROW_NUMBER() OVER (PARTITION BY asin ORDER BY capturedAt DESC, runId DESC) AS rn
      FROM review_snapshots
    ) WHERE rn=1`).all()) {
      latestSnapshot.set(String(s.asin), variantScope(JSON.parse(String(s.payload))));
    }
    const latestRun = new Map<string, ReviewRun>();
    for (const r of this.db.prepare(`SELECT r.* FROM review_runs r
      JOIN (SELECT asin, MAX(id) AS id FROM review_runs GROUP BY asin) m ON m.id=r.id`).all()) {
      const decoded = this.decodeRun(r);
      if (decoded) latestRun.set(decoded.asin, decoded);
    }
    return targets.map(target => {
      const c = countsByAsin.get(target.asin);
      return { target, snapshot: latestSnapshot.get(target.asin) || null, storedReviews: c?.total ?? 0,
        negative: c?.negative ?? 0, removed: c?.removed ?? 0, suspected: c?.suspected ?? 0, lastRun: latestRun.get(target.asin) || null };
    });
  }
  // Consecutive runs that stopped at a login or CAPTCHA page since the last run that got through.
  browserHealth() {
    let failures = 0; let since: string | null = null;
    for (const row of this.db.prepare('SELECT * FROM review_runs ORDER BY id DESC LIMIT 200').all()) {
      const run = this.decodeRun(row)!;
      if (run.status === 'completed' || run.status === 'partial') break;
      if (run.status === 'failed' && /需要登录|验证码/.test(run.message || '')) { failures++; since = run.finishedAt || run.startedAt || since; }
    }
    return { loginNeeded: failures > 0, failures, since };
  }
  addTarget(asin: string, market?: ReviewMarket, sku = '') {
    if (!/^[A-Z0-9]{10}$/.test(asin)) throw new Error('请输入 10 位 ASIN');
    const existing = this.targets().find(t => t.asin === asin);
    const selectedMarket = reviewMarket(market ?? existing?.market ?? 'US'); const selectedSku = reviewSku(sku);
    if (!existing && this.targets().length >= 50) throw new Error('评论监控最多关注 50 个 ASIN');
    if (existing && existing.market !== selectedMarket) this.updateTargetDetails(asin, { market: selectedMarket });
    if (existing) {
      this.db.prepare('UPDATE review_targets SET active=1,sku=CASE WHEN ?<>\'\' THEN ? ELSE sku END WHERE asin=?').run(selectedSku, selectedSku, asin);
    } else this.db.prepare('INSERT INTO review_targets(asin,market,sku,createdAt) VALUES(?,?,?,?)').run(asin, selectedMarket, selectedSku, new Date().toISOString());
    this.markChanged();
  }
  // Adds products not tracked yet (in the marketplaces review collection supports); returns the added ASINs.
  importTargets(list: { asin: string; market: string }[]) {
    const tracked = new Set(this.targets().map(t => t.asin)); const added: string[] = [];
    for (const { asin, market } of list) if (!tracked.has(asin) && isReviewMarket(market)) { this.addTarget(asin, market); tracked.add(asin); added.push(asin); }
    return added;
  }
  // Brand read from the product page's store link when the main image is fetched.
  setTargetBrand(asin: string, brand: string) { this.db.prepare('UPDATE review_targets SET brand=? WHERE asin=?').run(brand.trim().slice(0, 40), asin); this.markChanged(); }
  updateTarget(asin: string, active: boolean) { if (!this.db.prepare('UPDATE review_targets SET active=? WHERE asin=?').run(Number(active), asin).changes) throw new Error('评论关注商品不存在'); this.markChanged(); }
  // Once-a-day targets are collected in the first review slot of each day only.
  setTargetDaily(asin: string, daily: boolean) { if (!this.db.prepare('UPDATE review_targets SET daily=? WHERE asin=?').run(Number(daily), asin).changes) throw new Error('评论关注商品不存在'); this.markChanged(); }
  updateTargetDetails(asin: string, patch: { market?: ReviewMarket; sku?: string; model?: string; color?: string }) {
    const current = this.targets().find(t => t.asin === asin);
    if (!current) throw new Error('评论关注商品不存在');
    const market = patch.market === undefined ? current.market : reviewMarket(patch.market);
    const sku = patch.sku === undefined ? current.sku : reviewSku(patch.sku);
    if (market !== current.market && this.db.prepare('SELECT 1 FROM review_runs WHERE asin=? LIMIT 1').get(asin)) throw new Error('该 ASIN 已有评论历史，不能更换站点');
    this.db.prepare('UPDATE review_targets SET market=?,sku=?,image=CASE WHEN market<>? THEN NULL ELSE image END,title=CASE WHEN market<>? THEN \'\' ELSE title END WHERE asin=?').run(market, sku, market, market, asin);
    for (const key of ['model', 'color'] as const) if (patch[key] !== undefined) this.db.prepare(`UPDATE review_targets SET ${key}=? WHERE asin=?`).run(groupLabel(patch[key]!), asin);
    this.markChanged();
  }
  updateTargetImage(asin: string, market: ReviewMarket, image: string, title: string) {
    const valid = /^[A-Z0-9]{10}$/.test(asin) && isReviewMarket(market) && (
      image === `/products/${asin}.jpeg` ||
      new RegExp(`^/product-images/${asin}\\.png\\?v=\\d+$`).test(image) ||
      new RegExp(`^/review-product-images/${market}-${asin}\\.png\\?v=\\d+$`).test(image)
    );
    if (!valid) throw new Error('商品主图地址无效');
    this.db.prepare('UPDATE review_targets SET image=?,title=CASE WHEN ?<>\'\' THEN ? ELSE title END WHERE asin=? AND market=?').run(image, title, title, asin, market);
    this.markChanged();
  }
  createRun(asin: string, kind: ReviewRun['kind'], silent: boolean, day = dayInShanghai(new Date()), slot: string | null = null): ReviewRun {
    if (this.activeRun()) throw new Error('已有评论采集任务，请先完成或取消');
    if (!this.targets().some(t => t.asin === asin && t.active)) throw new Error('请先启用该商品的评论记录');
    const market = this.targets().find(t => t.asin === asin)!.market;
    const run: ReviewRun = { id: 0, asin, market, kind, silent, day, status: 'running', pauseReason: null, startedAt: new Date().toISOString(), finishedAt: null, nextPage: 1, reviewIds: [], newReviews: 0, message: '等待评论采集', errors: [], slot };
    const result = this.db.prepare('INSERT INTO review_runs(asin,kind,day,status,payload,slot) VALUES(?,?,?,?,?,?)').run(asin, kind, day, run.status, JSON.stringify(run), slot);
    this.markChanged();
    return { ...run, id: Number(result.lastInsertRowid) };
  }
  decodeRun(row: Record<string, unknown> | undefined): ReviewRun | null { return row ? { market: 'US', ...JSON.parse(String(row.payload)), id: Number(row.id) } : null; }
  activeRun() { return this.decodeRun(this.db.prepare("SELECT * FROM review_runs WHERE status IN ('running','paused')").get()); }
  lastRun(asin: string) { return this.decodeRun(this.db.prepare('SELECT * FROM review_runs WHERE asin=? ORDER BY id DESC LIMIT 1').get(asin)); }
  updateRun(run: ReviewRun) { this.db.prepare('UPDATE review_runs SET status=?,payload=? WHERE id=?').run(run.status, JSON.stringify(run), run.id); this.markChanged(); }
  saveEntry(entry: ReviewEntry, runId: number) {
    const existing = this.db.prepare('SELECT payload FROM review_entries WHERE asin=? AND reviewId=?').get(entry.asin, entry.reviewId);
    this.db.prepare('INSERT INTO review_captures(asin,reviewId,runId,capturedAt,payload) VALUES(?,?,?,?,?) ON CONFLICT(runId,reviewId) DO NOTHING').run(entry.asin, entry.reviewId, runId, entry.capturedAt, JSON.stringify(entry));
    // An unchanged review seen again without a new screenshot keeps its last one on the review itself.
    let latest = entry;
    if (existing && !entry.image) { const before = JSON.parse(String(existing.payload)) as ReviewEntry; if (before.image) latest = { ...entry, image: before.image }; }
    this.db.prepare('INSERT INTO review_entries(asin,reviewId,firstSeen,lastSeen,payload) VALUES(?,?,?,?,?) ON CONFLICT(asin,reviewId) DO UPDATE SET lastSeen=excluded.lastSeen,payload=excluded.payload').run(entry.asin, entry.reviewId, entry.capturedAt, entry.capturedAt, JSON.stringify(latest));
    this.markChanged();
    return !existing;
  }
  entries(asin: string): ReviewEntry[] {
    return this.db.prepare(`SELECT e.*, COALESCE(c.captures, 0) AS captures
      FROM review_entries e
      LEFT JOIN (SELECT reviewId, COUNT(*) AS captures FROM review_captures WHERE asin=? GROUP BY reviewId) c ON c.reviewId=e.reviewId
      WHERE e.asin=? ORDER BY json_extract(e.payload,'$.date') DESC, e.firstSeen DESC`).all(asin, asin).map(r => ({ ...JSON.parse(String(r.payload)), firstSeen: String(r.firstSeen), lastSeen: String(r.lastSeen), captures: Number(r.captures), status: String(r.status || 'active'), missCount: Number(r.missCount || 0), missingSince: r.missingSince == null ? null : String(r.missingSince), linkStatus: r.linkStatus == null ? null : String(r.linkStatus), linkCheckedAt: r.linkCheckedAt == null ? null : String(r.linkCheckedAt), linkImage: r.linkImage == null ? null : String(r.linkImage), removedAt: r.removedAt == null ? null : String(r.removedAt) }));
  }
  captures(asin: string, reviewId: string): ReviewCapture[] { return this.db.prepare('SELECT * FROM review_captures WHERE asin=? AND reviewId=? ORDER BY capturedAt DESC,id DESC').all(asin, reviewId).map(r => ({ ...JSON.parse(String(r.payload)), id: Number(r.id), runId: Number(r.runId) })); }
  evidenceComplete(runId: number) { return this.db.prepare('SELECT payload FROM review_captures WHERE runId=?').all(runId).every(r => { const e: ReviewEntry = JSON.parse(String(r.payload)); return e.image && e.rating != null && e.date && e.title && (e.body || e.hasMedia) && e.kind !== 'UNKNOWN'; }); }
  snapshots(asin: string, limit = 120): ReviewSnapshot[] { return this.db.prepare('SELECT payload FROM review_snapshots WHERE asin=? ORDER BY capturedAt DESC,runId DESC LIMIT ?').all(asin, limit).map(r => variantScope(JSON.parse(String(r.payload)))); }
  snapshot(runId: number): ReviewSnapshot | null { const row = this.db.prepare('SELECT payload FROM review_snapshots WHERE runId=?').get(runId); return row ? variantScope(JSON.parse(String(row.payload))) : null; }
  // Old runs read every variant ("all_formats") and could keep reviews of other colours or merged models.
  // A review counts as another variant's when it was only ever seen in such runs and its variant label
  // differs from the one seen in this product's own current-variant runs.
  otherVariantEntries(): { asin: string; reviewId: string; variant: string; date: string | null }[] {
    const format = new Map(this.db.prepare('SELECT runId, payload FROM review_snapshots').all().map(r => [Number(r.runId), (JSON.parse(String(r.payload)) as ReviewSnapshot).filters?.format ?? null]));
    const seen = new Map<string, Set<string | null>>();
    for (const c of this.db.prepare('SELECT asin, reviewId, runId FROM review_captures').all()) {
      const key = `${c.asin} ${c.reviewId}`; if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key)!.add(format.get(Number(c.runId)) ?? null);
    }
    const entries = this.db.prepare('SELECT asin, reviewId, payload FROM review_entries').all().map(r => ({ asin: String(r.asin), reviewId: String(r.reviewId), entry: JSON.parse(String(r.payload)) as ReviewEntry }));
    const familyOnly = (e: { asin: string; reviewId: string }) => { const f = seen.get(`${e.asin} ${e.reviewId}`); return Boolean(f && f.size && [...f].every(v => v === 'all_formats')); };
    const ownVariants = new Map<string, Set<string>>();
    for (const e of entries) if (!familyOnly(e) && e.entry.variant) { if (!ownVariants.has(e.asin)) ownVariants.set(e.asin, new Set()); ownVariants.get(e.asin)!.add(e.entry.variant); }
    return entries.filter(e => familyOnly(e) && ownVariants.has(e.asin) && e.entry.variant && !ownVariants.get(e.asin)!.has(e.entry.variant))
      .map(e => ({ asin: e.asin, reviewId: e.reviewId, variant: e.entry.variant, date: e.entry.date }));
  }
  removeEntries(list: { asin: string; reviewId: string }[]) {
    let removed = 0;
    for (const { asin, reviewId } of list) {
      this.db.prepare('DELETE FROM review_captures WHERE asin=? AND reviewId=?').run(asin, reviewId);
      if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='review_events'").get()) this.db.prepare('DELETE FROM review_events WHERE asin=? AND reviewId=?').run(asin, reviewId);
      removed += Number(this.db.prepare('DELETE FROM review_entries WHERE asin=? AND reviewId=?').run(asin, reviewId).changes);
    }
    if (removed) this.markChanged();
    return removed;
  }
  saveSummary(summary: ReviewSummary, runId: number, title: string) {
    if (this.snapshot(runId)) return;
    const previous = this.snapshots(summary.asin).find(s => s.filtersVerified && s.ratingsTotal != null);
    // Deltas only compare snapshots taken with the same variant scope (all variants vs current variant).
    const comparable = summary.filtersVerified && summary.ratingsTotal != null && previous && (previous.filters?.format ?? null) === (summary.filters?.format ?? null);
    const snapshot: ReviewSnapshot = { ...summary, runId, day: dayInShanghai(new Date(summary.capturedAt)), capturedReviews: 0, coverage: 'collecting', latestReviewDate: null, latestReviewDateRaw: '', previousCapturedAt: comparable ? previous.capturedAt : null,
      ratingsDelta: comparable ? summary.ratingsTotal! - previous.ratingsTotal! : null,
      writtenDelta: comparable && summary.writtenTotal != null && previous.writtenTotal != null ? summary.writtenTotal - previous.writtenTotal : null,
      ratingOnlyDelta: comparable && summary.ratingOnlyEstimate != null && previous.ratingOnlyEstimate != null ? summary.ratingOnlyEstimate - previous.ratingOnlyEstimate : null };
    this.db.prepare('INSERT INTO review_snapshots VALUES(?,?,?,?,?)').run(runId, summary.asin, snapshot.day, summary.capturedAt, JSON.stringify(snapshot));
    if (title) this.db.prepare('UPDATE review_targets SET title=? WHERE asin=?').run(title, summary.asin);
    this.markChanged();
  }
  updateCoverage(run: ReviewRun, coverage: ReviewSnapshot['coverage']) {
    const snapshot = this.snapshot(run.id); if (!snapshot) return;
    const entries: ReviewEntry[] = this.db.prepare('SELECT payload FROM review_captures WHERE runId=?').all(run.id).map(r => JSON.parse(String(r.payload)));
    const latest = entries.filter(e => e.date).sort((a, b) => b.date!.localeCompare(a.date!))[0];
    const updated = { ...snapshot, coverage, capturedReviews: entries.length, latestReviewDate: latest?.date || null, latestReviewDateRaw: latest?.dateRaw || '' };
    this.db.prepare('UPDATE review_snapshots SET payload=? WHERE runId=?').run(JSON.stringify(updated), run.id);
    this.markChanged();
  }
  days(asin: string): ReviewDay[] {
    const grouped = new Map<string, ReviewSnapshot[]>();
    for (const snapshot of this.snapshots(asin, 1000)) grouped.set(snapshot.day, [...(grouped.get(snapshot.day) || []), snapshot]);
    const sum = (rows: ReviewSnapshot[], key: 'ratingsDelta' | 'writtenDelta' | 'ratingOnlyDelta') => { const values = rows.map(r => r[key]).filter(v => v != null); return values.length ? values.reduce((a, b) => a + b, 0) : null; };
    return [...grouped].map(([day, rows]) => ({ day, snapshot: rows[0], ratingsDelta: sum(rows, 'ratingsDelta'), writtenDelta: sum(rows, 'writtenDelta'), ratingOnlyDelta: sum(rows, 'ratingOnlyDelta'), attempts: rows.length }));
  }
  scheduledInSlot(asin: string, slot: string) { return Boolean(this.db.prepare("SELECT 1 FROM review_runs WHERE asin=? AND slot=? AND kind='scheduled'").get(asin, slot)); }
  scheduledToday(asin: string, day: string) { return Boolean(this.db.prepare("SELECT 1 FROM review_runs WHERE asin=? AND day=? AND kind='scheduled'").get(asin, day)); }
  lastFinishedAt(market: ReviewMarket, beforeMs?: number): number | null {
    for (const row of this.db.prepare("SELECT * FROM review_runs WHERE status IN ('completed','partial','failed') ORDER BY id DESC LIMIT 200").all()) {
      const run = this.decodeRun(row);
      if (!run || run.market !== market || !run.finishedAt) continue;
      const ms = Date.parse(run.finishedAt);
      if (Number.isFinite(ms) && (beforeMs === undefined || ms <= beforeMs)) return ms;
    }
    return null;
  }
  consecutiveLimitFailures(market: ReviewMarket): { failures: number; distinctAsins: number } {
    let failures = 0; const asins = new Set<string>();
    for (const row of this.db.prepare('SELECT * FROM review_runs ORDER BY id DESC LIMIT 200').all()) {
      const run = this.decodeRun(row);
      if (!run || run.market !== market) continue;
      if (run.status === 'completed' || run.status === 'partial') break;
      if (run.status === 'failed' && isReviewLimitError(run.message || '')) { failures++; asins.add(run.asin); continue; }
      if (run.status !== 'running' && run.status !== 'paused') break;
    }
    return { failures, distinctAsins: asins.size };
  }
  recover() {
    const run = this.activeRun(); if (!run) return false;
    // Older versions paused the whole queue for login/CAPTCHA; close those so scheduling and settings resume.
    if (run.status === 'paused' && (run.pauseReason === 'login' || run.pauseReason === 'captcha')) { this.updateCoverage(run, 'partial'); this.updateRun({ ...run, status: 'failed', pauseReason: null, finishedAt: new Date().toISOString(), message: '旧版本因需要登录 / 验证而暂停的任务已结束；登录后下一个时段会自动重试' }); return false; }
    if (run.day !== dayInShanghai(new Date())) { this.updateCoverage(run, 'partial'); this.updateRun({ ...run, status: 'partial', finishedAt: new Date().toISOString(), message: '已跨日，旧任务保留为部分采集' }); return false; }
    if (run.status === 'paused') return run.pauseReason === 'interrupted';
    this.updateRun({ ...run, status: 'paused', pauseReason: 'interrupted', message: '程序上次中断，准备恢复评论采集' }); return true;
  }
}
