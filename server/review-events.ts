import type { DatabaseSync } from 'node:sqlite';
import type { ReviewEntry, ReviewEvent, ReviewEventType, ReviewLinkStatus, ReviewRun } from '../shared/reviews.ts';
import type { ReviewStore } from './review-store.ts';
import { normalizeSettings, reviewTimesFor } from './settings.ts';

const severityOf: Record<ReviewEventType, ReviewEvent['severity']> = {
  new_negative: 'high', removed: 'high', login_required: 'high', verification_required: 'high', review_limited: 'high', login_failures: 'high', sales_sync_failed: 'high',
  suspected_missing: 'warn', edited: 'warn', count_drop: 'warn', merge_change: 'warn', sales_alerts: 'warn',
  new_review: 'normal', reappeared: 'normal', daily_summary: 'normal',
};
const negative = (rating: number | null | undefined) => rating != null && rating <= 3;
const brief = (e: ReviewEntry) => ({ reviewId: e.reviewId, rating: e.rating, title: e.title, body: e.body, author: e.author, kind: e.kind, vine: e.vine, verifiedPurchase: e.verifiedPurchase, hasMedia: e.hasMedia, date: e.date, url: e.url, image: e.image });

export interface NotificationScope { reviews: boolean; sales: boolean; system: boolean }

function scopeFilter(scope?: NotificationScope) {
  if (!scope) return '1';
  const clauses = [
    scope.sales && "type GLOB 'sales_*'",
    scope.reviews && "type NOT GLOB 'sales_*' AND type != 'login_failures'",
    scope.system && "type = 'login_failures'",
  ].filter(Boolean);
  return clauses.length ? '(' + clauses.join(' OR ') + ')' : '0';
}

// Compares each finished review capture with what was known before and records what changed.
// A review missing from a complete capture is only suspected; it counts as removed once its own
// link shows Amazon's not-found page (see confirmLink).
export class ReviewEvents {
  db: DatabaseSync; reviews: ReviewStore;
  private mutationVersion = 0;
  dataRevision() { return `${this.mutationVersion}:${this.db.prepare('PRAGMA data_version').get()?.data_version}`; }
  constructor(db: DatabaseSync, reviews: ReviewStore) {
    this.db = db; this.reviews = reviews;
    db.exec(`CREATE TABLE IF NOT EXISTS review_events (id INTEGER PRIMARY KEY, asin TEXT NOT NULL, reviewId TEXT, runId INTEGER, day TEXT NOT NULL, type TEXT NOT NULL, severity TEXT NOT NULL, createdAt TEXT NOT NULL, readAt TEXT, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS review_events_unread ON review_events(readAt, id);
      CREATE INDEX IF NOT EXISTS review_events_asin_day ON review_events(asin, day);`);
    if (!db.prepare('PRAGMA table_info(review_targets)').all().some(row => row.name === 'eventsBaseline')) db.exec('ALTER TABLE review_targets ADD COLUMN eventsBaseline TEXT');
    // Removals recorded before removedAt existed take it from their (latest) removal notice.
    db.exec(`UPDATE review_entries SET removedAt=(SELECT MAX(createdAt) FROM review_events v WHERE v.asin=review_entries.asin AND v.reviewId=review_entries.reviewId AND v.type='removed')
      WHERE status='removed' AND removedAt IS NULL`);
  }
  add(type: ReviewEventType, asin: string, day: string, payload: Record<string, unknown>, reviewId: string | null = null, runId: number | null = null, severity = severityOf[type], createdAt = new Date().toISOString()) {
    this.db.prepare('INSERT INTO review_events(asin,reviewId,runId,day,type,severity,createdAt,readAt,payload) VALUES(?,?,?,?,?,?,?,NULL,?)')
      .run(asin, reviewId, runId, day, type, severity, createdAt, JSON.stringify(payload));
    this.mutationVersion++;
  }
  // Browser-wide problems (login, CAPTCHA, rate limits) are reported once per marketplace per window.
  addOnce(type: ReviewEventType, asin: string, day: string, payload: Record<string, unknown>, windowMs: number, runId: number | null = null) {
    const since = new Date(Date.now() - windowMs).toISOString();
    const market = type !== 'sales_sync_failed' && typeof payload.market === 'string' && payload.market ? payload.market : null;
    const exists = market
      ? this.db.prepare("SELECT 1 FROM review_events WHERE type=? AND createdAt>? AND json_extract(payload,'$.market')=? LIMIT 1").get(type, since, market)
      : this.db.prepare('SELECT 1 FROM review_events WHERE type=? AND createdAt>? LIMIT 1').get(type, since);
    if (exists) return;
    this.add(type, asin, day, payload, null, runId);
  }
  applyRun(run: ReviewRun, complete: boolean) {
    const target = this.db.prepare('SELECT eventsBaseline FROM review_targets WHERE asin=?').get(run.asin);
    if (!target) return;
    const at = run.finishedAt || new Date().toISOString();
    if (!target.eventsBaseline) {
      // First capture after the upgrade: what is visible now is the starting point, not news.
      this.db.prepare('UPDATE review_targets SET eventsBaseline=? WHERE asin=?').run(at, run.asin);
      return;
    }
    const captured = new Map(this.db.prepare('SELECT reviewId,payload FROM review_captures WHERE runId=?').all(run.id).map(r => [String(r.reviewId), JSON.parse(String(r.payload)) as ReviewEntry]));
    const states = this.db.prepare('SELECT reviewId,status,missCount,missingSince,payload FROM review_entries WHERE asin=?').all(run.asin);
    const previousCapture = this.db.prepare('SELECT payload FROM review_captures WHERE asin=? AND reviewId=? AND runId<? ORDER BY runId DESC, id DESC LIMIT 1');
    let missingEvents = 0;
    for (const [reviewId, entry] of captured) {
      const prior = previousCapture.get(run.asin, reviewId, run.id);
      if (!prior) { this.add(negative(entry.rating) ? 'new_negative' : 'new_review', run.asin, run.day, brief(entry), reviewId, run.id); continue; }
      const before = JSON.parse(String(prior.payload)) as ReviewEntry;
      if (before.rating !== entry.rating || before.title !== entry.title || before.body !== entry.body) {
        const lower = before.rating != null && entry.rating != null && entry.rating < before.rating;
        this.add('edited', run.asin, run.day, { before: brief(before), after: brief(entry) }, reviewId, run.id, lower ? 'high' : 'warn');
      }
    }
    for (const row of states) {
      const reviewId = String(row.reviewId); const status = String(row.status); const entry = JSON.parse(String(row.payload)) as ReviewEntry;
      if (captured.has(reviewId)) {
        if (status !== 'active' || row.missingSince) {
          this.db.prepare("UPDATE review_entries SET status='active', removedAt=NULL, missCount=0, missingSince=NULL, linkStatus=NULL, linkCheckedAt=NULL, linkImage=NULL WHERE asin=? AND reviewId=?").run(run.asin, reviewId);
          this.reviews.bump();
        }
        if (status !== 'active') this.add('reappeared', run.asin, run.day, { ...brief(entry), previousStatus: status }, reviewId, run.id);
        continue;
      }
      if (!complete || status === 'removed') continue;
      this.db.prepare("UPDATE review_entries SET status='suspected', missCount=?, missingSince=? WHERE asin=? AND reviewId=?")
        .run(Number(row.missCount || 0) + 1, row.missingSince ?? at, run.asin, reviewId);
      this.reviews.bump();
      missingEvents++;
    }
    const snapshot = this.reviews.snapshot(run.id);
    const previous = snapshot ? this.reviews.snapshots(run.asin, 1000).find(s => s.runId !== run.id && s.capturedAt <= snapshot.capturedAt) : undefined;
    if (snapshot?.writtenDelta != null && snapshot.writtenDelta < 0 && !missingEvents) this.add('count_drop', run.asin, run.day, { writtenDelta: snapshot.writtenDelta, writtenTotal: snapshot.writtenTotal }, null, run.id);
    if (snapshot && previous) {
      const a = previous.ratingsTotal; const b = snapshot.ratingsTotal;
      const jump = a != null && b != null && Math.abs(b - a) >= 20 && Math.abs(b - a) >= a * 0.5;
      const familyChanged = (previous.familyWrittenTotal == null) !== (snapshot.familyWrittenTotal == null) && previous.filters?.format === snapshot.filters?.format;
      if (jump || familyChanged) this.add('merge_change', run.asin, run.day, { ratingsBefore: a, ratingsAfter: b, familyWrittenBefore: previous.familyWrittenTotal ?? null, familyWrittenAfter: snapshot.familyWrittenTotal ?? null }, null, run.id);
    }
  }
  // Reviews missing from the list whose own link still has to be checked.
  suspects(asin: string) {
    return this.db.prepare("SELECT reviewId FROM review_entries WHERE asin=? AND status='suspected' ORDER BY missingSince, reviewId").all(asin).map(r => String(r.reviewId));
  }
  confirmLink(run: ReviewRun, reviewId: string, result: { status: ReviewLinkStatus; image: string | null }) {
    const row = this.db.prepare('SELECT status,missingSince,payload FROM review_entries WHERE asin=? AND reviewId=?').get(run.asin, reviewId);
    if (!row || row.status !== 'suspected') return;
    const entry = JSON.parse(String(row.payload)) as ReviewEntry; const at = new Date().toISOString();
    const missing = { ...brief(entry), lastSeen: entry.capturedAt, missingSince: row.missingSince, linkCheckedAt: at };
    if (result.status === 'gone') {
      this.db.prepare("UPDATE review_entries SET status='removed', removedAt=?, linkStatus='gone', linkCheckedAt=?, linkImage=? WHERE asin=? AND reviewId=?").run(at, at, result.image, run.asin, reviewId);
      this.reviews.bump();
      this.add('removed', run.asin, run.day, { ...missing, linkImage: result.image }, reviewId, run.id, undefined, at);
    } else if (result.status === 'live') {
      // Still online, just not in the list: keep missingSince so the page can say so.
      this.db.prepare("UPDATE review_entries SET status='active', missCount=0, linkStatus='live', linkCheckedAt=? WHERE asin=? AND reviewId=?").run(at, run.asin, reviewId);
      this.reviews.bump();
    } else {
      this.db.prepare('UPDATE review_entries SET linkStatus=?, linkCheckedAt=? WHERE asin=? AND reviewId=?').run(result.status, at, run.asin, reviewId);
      this.reviews.bump();
      // One notice per disappearance: nothing new until the review has come back in between.
      const told = this.db.prepare("SELECT 1 FROM review_events WHERE asin=? AND reviewId=? AND type='suspected_missing' AND id>(SELECT IFNULL(MAX(id),0) FROM review_events WHERE asin=? AND reviewId=? AND type='reappeared') LIMIT 1").get(run.asin, reviewId, run.asin, reviewId);
      if (!told) this.add('suspected_missing', run.asin, run.day, { ...missing, reason: result.status }, reviewId, run.id);
    }
  }
  // Incremental products are never read in full, so their Vine and negative reviews are sampled
  // by link instead, longest unchecked first, skipping reviews already checked within 7 days.
  watchList(asin: string, limit: number, staleBefore = new Date(Date.now() - 7 * 86400000).toISOString()) {
    if (limit <= 0) return [];
    return this.db.prepare(`SELECT reviewId FROM review_entries WHERE asin=? AND status='active'
      AND (json_extract(payload,'$.vine')=1 OR json_extract(payload,'$.rating')<=3)
      AND (linkCheckedAt IS NULL OR linkCheckedAt < ?)
      ORDER BY linkCheckedAt IS NOT NULL, linkCheckedAt, reviewId LIMIT ?`).all(asin, staleBefore, limit).map(r => String(r.reviewId));
  }
  checkWatched(run: ReviewRun, reviewId: string, result: { status: ReviewLinkStatus; image: string | null }) {
    const row = this.db.prepare('SELECT status,payload FROM review_entries WHERE asin=? AND reviewId=?').get(run.asin, reviewId);
    if (!row || row.status !== 'active') return;
    const entry = JSON.parse(String(row.payload)) as ReviewEntry; const at = new Date().toISOString();
    if (result.status === 'gone') {
      this.db.prepare("UPDATE review_entries SET status='removed', removedAt=?, missingSince=?, linkStatus='gone', linkCheckedAt=?, linkImage=? WHERE asin=? AND reviewId=?").run(at, at, at, result.image, run.asin, reviewId);
      this.reviews.bump();
      this.add('removed', run.asin, run.day, { ...brief(entry), lastSeen: entry.capturedAt, missingSince: at, linkCheckedAt: at, linkImage: result.image }, reviewId, run.id, undefined, at);
    } else if (result.status === 'live') {
      this.db.prepare('UPDATE review_entries SET linkCheckedAt=? WHERE asin=? AND reviewId=?').run(at, run.asin, reviewId);
      this.reviews.bump();
    }
  }
  // After the day's last review slot (and its link checks), one summary per product.
  dailySummary(run: ReviewRun) {
    if (!run.slot) return;
    const row = this.db.prepare("SELECT value FROM meta WHERE key='settings'").get();
    const settings = normalizeSettings(row ? JSON.parse(String(row.value)) : {});
    const times = [...reviewTimesFor(settings, run.market || 'US')].sort();
    const daily = Boolean(this.db.prepare('SELECT daily FROM review_targets WHERE asin=?').get(run.asin)?.daily);
    const targetTime = daily ? times[0] : times.at(-1);
    if (!targetTime || run.slot !== `${run.day}T${targetTime}`) return;
    const counts = Object.fromEntries(this.db.prepare('SELECT type, COUNT(*) AS n FROM review_events WHERE asin=? AND day=? GROUP BY type').all(run.asin, run.day).map(r => [String(r.type), Number(r.n)]));
    const vineRemoved = Number(this.db.prepare("SELECT COUNT(*) AS n FROM review_events WHERE asin=? AND day=? AND type='removed' AND json_extract(payload,'$.vine')=1").get(run.asin, run.day)?.n || 0);
    const today = this.reviews.days(run.asin).find(d => d.day === run.day);
    const snapshots = this.reviews.snapshots(run.asin, 1000);
    const latest = snapshots[0]; const before = snapshots.find(s => s.day < run.day);
    this.add('daily_summary', run.asin, run.day, {
      newReviews: (counts.new_review || 0) + (counts.new_negative || 0), newNegative: counts.new_negative || 0,
      removed: counts.removed || 0, vineRemoved, suspected: counts.suspected_missing || 0, edited: counts.edited || 0,
      ratingOnlyDelta: today?.ratingOnlyDelta ?? null, ratingOnly: latest?.ratingOnlyEstimate ?? null,
      starsBefore: before?.stars ?? null, starsAfter: latest?.stars ?? null, average: latest?.average ?? null,
    }, null, run.id);
  }
  // Unread (high severity first), read (most recently read first), or both with the unread first.
  list(options: { unreadOnly?: boolean; readOnly?: boolean; limit?: number; scope?: NotificationScope }): ReviewEvent[] {
    const read = options.unreadOnly ? ' AND readAt IS NULL' : options.readOnly ? ' AND readAt IS NOT NULL' : '';
    const order = options.readOnly ? 'readAt DESC, id DESC' : "(readAt IS NOT NULL), CASE severity WHEN 'high' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, id DESC";
    return this.db.prepare(`SELECT * FROM review_events WHERE ${scopeFilter(options.scope)}${read} ORDER BY ${order} LIMIT ?`)
      .all(options.limit ?? 200).map(r => ({ ...r, id: Number(r.id), runId: r.runId == null ? null : Number(r.runId), payload: JSON.parse(String(r.payload)) }) as unknown as ReviewEvent);
  }
  unreadCount(scope?: NotificationScope) {
    return Number(this.db.prepare(`SELECT COUNT(*) AS n FROM review_events WHERE readAt IS NULL AND ${scopeFilter(scope)}`).get()?.n || 0);
  }
  markRead(ids: number[] | 'all', scope?: NotificationScope) {
    const now = new Date().toISOString();
    const update = `UPDATE review_events SET readAt=? WHERE readAt IS NULL AND ${scopeFilter(scope)}`;
    if (ids === 'all') this.db.prepare(update).run(now);
    else {
      const mark = this.db.prepare(update + ' AND id=?');
      for (const id of ids) mark.run(now, id);
    }
    this.mutationVersion++;
  }
  dayCounts(asin: string) {
    return new Map(this.db.prepare("SELECT day, SUM(type='new_negative') AS negative, SUM(type='removed') AS removed FROM review_events WHERE asin=? GROUP BY day").all(asin).map(r => [String(r.day), { negative: Number(r.negative), removed: Number(r.removed) }]));
  }
}
