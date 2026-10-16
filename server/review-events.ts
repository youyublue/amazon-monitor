import type { DatabaseSync } from 'node:sqlite';
import type { ReviewEntry, ReviewEvent, ReviewEventType, ReviewRun } from '../shared/reviews.ts';
import type { ReviewStore } from './review-store.ts';

const severityOf: Record<ReviewEventType, ReviewEvent['severity']> = {
  new_negative: 'high', removed: 'high', login_required: 'high', verification_required: 'high',
  suspected_missing: 'warn', edited: 'warn', count_drop: 'warn', merge_change: 'warn',
  new_review: 'normal', reappeared: 'normal', daily_summary: 'normal',
};
const negative = (rating: number | null | undefined) => rating != null && rating <= 3;
const brief = (e: ReviewEntry) => ({ reviewId: e.reviewId, rating: e.rating, title: e.title, body: e.body, author: e.author, kind: e.kind, vine: e.vine, verifiedPurchase: e.verifiedPurchase, hasMedia: e.hasMedia, date: e.date, url: e.url, image: e.image });

// Compares each finished review capture with what was known before and records what changed.
// Only complete captures (every listed review seen) can move a review towards "removed".
export class ReviewEvents {
  db: DatabaseSync; reviews: ReviewStore;
  constructor(db: DatabaseSync, reviews: ReviewStore) {
    this.db = db; this.reviews = reviews;
    db.exec(`CREATE TABLE IF NOT EXISTS review_events (id INTEGER PRIMARY KEY, asin TEXT NOT NULL, reviewId TEXT, runId INTEGER, day TEXT NOT NULL, type TEXT NOT NULL, severity TEXT NOT NULL, createdAt TEXT NOT NULL, readAt TEXT, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS review_events_unread ON review_events(readAt, id);
      CREATE INDEX IF NOT EXISTS review_events_asin_day ON review_events(asin, day);`);
    if (!db.prepare('PRAGMA table_info(review_targets)').all().some(row => row.name === 'eventsBaseline')) db.exec('ALTER TABLE review_targets ADD COLUMN eventsBaseline TEXT');
  }
  add(type: ReviewEventType, asin: string, day: string, payload: Record<string, unknown>, reviewId: string | null = null, runId: number | null = null, severity = severityOf[type]) {
    this.db.prepare('INSERT INTO review_events(asin,reviewId,runId,day,type,severity,createdAt,readAt,payload) VALUES(?,?,?,?,?,?,?,NULL,?)')
      .run(asin, reviewId, runId, day, type, severity, new Date().toISOString(), JSON.stringify(payload));
  }
  // Browser-wide problems (login, CAPTCHA) are reported once per window, not once per product.
  addOnce(type: ReviewEventType, asin: string, day: string, payload: Record<string, unknown>, windowMs: number, runId: number | null = null) {
    const since = new Date(Date.now() - windowMs).toISOString();
    if (this.db.prepare('SELECT 1 FROM review_events WHERE type=? AND createdAt>? LIMIT 1').get(type, since)) return;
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
    const states = this.db.prepare('SELECT reviewId,status,missCount,payload FROM review_entries WHERE asin=?').all(run.asin);
    const previousCapture = this.db.prepare('SELECT payload FROM review_captures WHERE asin=? AND reviewId=? AND runId<? ORDER BY runId DESC, id DESC LIMIT 1');
    const setState = this.db.prepare('UPDATE review_entries SET status=?, missCount=?, missingSince=? WHERE asin=? AND reviewId=?');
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
        if (status !== 'active') { setState.run('active', 0, null, run.asin, reviewId); this.add('reappeared', run.asin, run.day, { ...brief(entry), previousStatus: status }, reviewId, run.id); }
        continue;
      }
      if (!complete || status === 'removed') continue;
      const missCount = Number(row.missCount || 0) + 1;
      if (missCount === 1) {
        setState.run('suspected', 1, at, run.asin, reviewId);
        this.add('suspected_missing', run.asin, run.day, { ...brief(entry), lastSeen: entry.capturedAt }, reviewId, run.id);
      } else {
        this.db.prepare("UPDATE review_entries SET status='removed', missCount=? WHERE asin=? AND reviewId=?").run(missCount, run.asin, reviewId);
        this.add('removed', run.asin, run.day, { ...brief(entry), lastSeen: entry.capturedAt }, reviewId, run.id);
      }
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
    if (run.slot) this.dailySummary(run);
  }
  // After the day's last review slot, one summary per product.
  dailySummary(run: ReviewRun) {
    const settings = this.db.prepare("SELECT value FROM meta WHERE key='settings'").get();
    const times: string[] = settings ? JSON.parse(String(settings.value)).reviewTimes || ['08:00', '20:00'] : ['08:00', '20:00'];
    const last = [...times].sort().pop();
    if (run.slot !== `${run.day}T${last}`) return;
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
  list(options: { unreadOnly: boolean; limit?: number }): ReviewEvent[] {
    return this.db.prepare(`SELECT * FROM review_events ${options.unreadOnly ? 'WHERE readAt IS NULL' : ''} ORDER BY (readAt IS NOT NULL), CASE severity WHEN 'high' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, id DESC LIMIT ?`)
      .all(options.limit ?? 200).map(r => ({ ...r, id: Number(r.id), runId: r.runId == null ? null : Number(r.runId), payload: JSON.parse(String(r.payload)) }) as unknown as ReviewEvent);
  }
  unreadCount() { return Number(this.db.prepare('SELECT COUNT(*) AS n FROM review_events WHERE readAt IS NULL').get()?.n || 0); }
  markRead(ids: number[] | 'all') {
    const now = new Date().toISOString();
    if (ids === 'all') this.db.prepare('UPDATE review_events SET readAt=? WHERE readAt IS NULL').run(now);
    else for (const id of ids) this.db.prepare('UPDATE review_events SET readAt=? WHERE id=? AND readAt IS NULL').run(now, id);
  }
  dayCounts(asin: string) {
    return new Map(this.db.prepare("SELECT day, SUM(type='new_negative') AS negative, SUM(type='removed') AS removed FROM review_events WHERE asin=? GROUP BY day").all(asin).map(r => [String(r.day), { negative: Number(r.negative), removed: Number(r.removed) }]));
  }
}
