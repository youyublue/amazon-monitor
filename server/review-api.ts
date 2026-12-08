import { isOwnBrand } from '../shared/catalog.ts';
import type { Express } from 'express';
import path from 'node:path';
import { ReviewStore } from './review-store.ts';
import { ReviewQueue } from './review-queue.ts';
import { ReviewImageWorker } from './review-images.ts';
import { Store } from './store.ts';
import { dayInShanghai } from './domain.ts';
import { safeReviewImage } from './review-domain.ts';
import { isReviewMarket, type ReviewMarket } from '../shared/reviews.ts';
import type { ReviewEvents } from './review-events.ts';
import { ResponseCache, sendCachedJson } from './response-cache.ts';

export function reviewApi(app: Express, store: Store, reviews: ReviewStore, queue: ReviewQueue, images: ReviewImageWorker, directory: string, events: ReviewEvents, syncCatalog: () => void = () => {}) {
  const dashboardCache = new ResponseCache(48, 16 * 1024 * 1024);
  const eventsCache = new ResponseCache(16, 4 * 1024 * 1024);
  app.get('/api/reviews/dashboard', (req, res) => {
    const requested = typeof req.query.asin === 'string' ? req.query.asin : '';
    const existing = requested
      ? store.db.prepare('SELECT asin FROM review_targets WHERE asin=?').get(requested)
      : store.db.prepare('SELECT asin FROM review_targets ORDER BY createdAt, asin LIMIT 1').get();
    if (!existing) throw new Error('请选择已关注的评论 ASIN');
    const asin = String(existing.asin);
    const today = dayInShanghai(new Date());
    const settings = store.settings();
    const schedule = {
      times: settings.reviewTimes,
      gapMinutes: settings.reviewGapMinutes ?? 20,
      marketTimes: settings.reviewMarketTimes || {},
      enabled: settings.enabled,
      paused: Object.fromEntries(Object.entries(settings.reviewPausedUntil || {}).filter(([, until]) => until && until >= today)),
    };
    const catalogRev = store.dashboardRevisions(today, today, today).catalog;
    const key = JSON.stringify([asin, today, reviews.dataRevision(), events.dataRevision(), catalogRev, queue.mainBusy(), queue.pending.length, schedule]);
    sendCachedJson(req, res, dashboardCache, key, () => {
      const targets = reviews.targets();
      const counts = events.dayCounts(asin);
      const days = reviews.days(asin).map(d => ({ ...d, negative: counts.get(d.day)?.negative ?? 0, removed: counts.get(d.day)?.removed ?? 0 }));
      return {
        targets,
        overview: reviews.overview(targets),
        entries: reviews.entries(asin),
        snapshots: reviews.snapshots(asin),
        days,
        run: reviews.activeRun(),
        lastRun: reviews.lastRun(asin),
        mainBusy: queue.mainBusy(),
        pending: queue.pending.length,
        browser: reviews.browserHealth(),
        schedule,
        today,
      };
    });
  });
  app.get('/api/review-events', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
    const unreadOnly = req.query.unread === '1';
    const readOnly = req.query.read === '1';
    const scope = res.locals.notificationScope;
    const key = JSON.stringify([unreadOnly, readOnly, limit, scope, events.dataRevision(), scope?.reviews === false ? '' : reviews.dataRevision()]);
    sendCachedJson(req, res, eventsCache, key, () => ({
      events: events.list({ unreadOnly, readOnly, limit, scope }),
      unread: events.unreadCount(scope),
      targets: scope?.reviews === false ? [] : reviews.targets(),
    }));
  });
  app.post('/api/review-events/read', (req, res) => {
    if (req.body?.all === true) events.markRead('all', res.locals.notificationScope);
    else if (Array.isArray(req.body?.ids) && req.body.ids.every((id: unknown) => Number.isSafeInteger(id))) events.markRead(req.body.ids, res.locals.notificationScope);
    else throw new Error('请指定要标为已读的通知');
    res.json({ unread: events.unreadCount(res.locals.notificationScope) });
  });
  app.post('/api/reviews/targets', (req, res) => {
    const asin = typeof req.body?.asin === 'string' ? req.body.asin.trim().toUpperCase() : '';
    const market = req.body?.market;
    const sku = req.body?.sku === undefined ? '' : req.body.sku;
    if (market !== undefined && typeof market !== 'string' || typeof sku !== 'string') throw new Error('站点或 SKU 格式错误');
    reviews.addTarget(asin, market as ReviewMarket | undefined, sku); images.enqueue([asin]); syncCatalog(); res.json({ asin });
  });
  // Every own-brand (ILIFE / EASINE) product of the main watch list.
  app.post('/api/reviews/targets/import-own', (_req, res) => {
    const own = store.products().filter(p => p.active && !p.productGroup && isOwnBrand(p.brand || '')).map(p => ({ asin: p.asin, market: p.market }));
    const added = reviews.importTargets(own); images.enqueue(added);
    res.json({ added, skipped: own.filter(p => !isReviewMarket(p.market)).length });
  });
  app.patch('/api/reviews/targets/:asin', (req, res) => {
    const asin = String(req.params.asin);
    if (req.body?.active !== undefined && typeof req.body.active !== 'boolean') throw new Error('启用状态格式错误');
    if (req.body?.sku !== undefined && typeof req.body.sku !== 'string' || req.body?.market !== undefined && typeof req.body.market !== 'string') throw new Error('站点或 SKU 格式错误');
    for (const key of ['model', 'color'] as const) if (req.body?.[key] !== undefined && typeof req.body[key] !== 'string') throw new Error('型号或颜色格式错误');
    if (req.body?.sku !== undefined || req.body?.market !== undefined || req.body?.model !== undefined || req.body?.color !== undefined) {
      reviews.updateTargetDetails(asin, { sku: req.body.sku, market: req.body.market, model: req.body.model, color: req.body.color });
      if (req.body?.sku !== undefined || req.body?.market !== undefined) images.enqueue([asin]);
    }
    if (req.body?.active !== undefined) reviews.updateTarget(asin, req.body.active);
    if (req.body?.daily !== undefined) { if (typeof req.body.daily !== 'boolean') throw new Error('采集频率格式错误'); reviews.setTargetDaily(asin, req.body.daily); }
    if ([req.body?.active, req.body?.daily, req.body?.sku, req.body?.market, req.body?.model, req.body?.color].every(v => v === undefined)) throw new Error('请指定要修改的关注信息');
    res.json({ ok: true });
  });
  app.post('/api/reviews/targets/:asin/image', (req, res) => {
    const asin = String(req.params.asin);
    if (!reviews.targets().some(t => t.asin === asin)) throw new Error('评论关注商品不存在');
    images.enqueue([asin]); res.json({ queued: true });
  });
  app.post('/api/reviews/runs', (req, res) => res.json(queue.start(String(req.body?.asin || ''))));
  app.post('/api/reviews/runs/all', (req, res) => {
    const market = req.body?.market;
    if (market !== undefined && !isReviewMarket(market)) throw new Error('站点不正确');
    res.json(queue.startAll(market));
  });
  app.post('/api/reviews/runs/resume', (_req, res) => { queue.resume(); res.json({ ok: true }); });
  app.post('/api/reviews/runs/cancel', async (_req, res) => { await queue.cancel(); res.json({ ok: true }); });
  app.post('/api/reviews/browser/open', async (req, res) => { await queue.openBrowser(String(req.body?.asin || '')); res.json({ ok: true }); });
  app.get('/api/reviews/history/:asin/:reviewId', (req, res) => res.json(reviews.captures(String(req.params.asin), String(req.params.reviewId))));
  app.get('/api/reviews/image', (req, res) => {
    const file = typeof req.query.file === 'string' ? req.query.file : '';
    const exists = safeReviewImage(file) && (store.db.prepare("SELECT 1 FROM review_captures WHERE json_extract(payload,'$.image')=? LIMIT 1").get(file) || store.db.prepare("SELECT 1 FROM review_snapshots WHERE json_extract(payload,'$.image')=? LIMIT 1").get(file));
    if (!exists) { res.status(404).json({ error: '这次评论记录没有截图' }); return; }
    res.sendFile(path.join(directory, 'review-screenshots', file), { cacheControl: false });
  });
}
