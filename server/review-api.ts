import type { Express } from 'express';
import path from 'node:path';
import { ReviewStore } from './review-store.ts';
import { ReviewQueue } from './review-queue.ts';
import { ReviewImageWorker } from './review-images.ts';
import { Store } from './store.ts';
import { dayInShanghai } from './domain.ts';
import { safeReviewImage } from './review-domain.ts';

export function reviewApi(app: Express, store: Store, reviews: ReviewStore, queue: ReviewQueue, images: ReviewImageWorker, directory: string) {
  app.get('/api/reviews/dashboard', (req, res) => {
    const asin = typeof req.query.asin === 'string' ? req.query.asin : reviews.targets()[0]?.asin || '';
    if (!reviews.targets().some(t => t.asin === asin)) throw new Error('请选择已关注的评论 ASIN');
    const settings = store.settings();
    res.json({ targets: reviews.targets(), overview: reviews.overview(), entries: reviews.entries(asin), snapshots: reviews.snapshots(asin), days: reviews.days(asin), run: reviews.activeRun(), lastRun: reviews.lastRun(asin), mainBusy: queue.mainBusy(), schedule: { times: settings.reviewTimes, enabled: settings.enabled }, today: dayInShanghai(new Date()) });
  });
  app.post('/api/reviews/targets', (req, res) => {
    const asin = typeof req.body?.asin === 'string' ? req.body.asin.trim().toUpperCase() : '';
    const market = req.body?.market;
    const sku = req.body?.sku === undefined ? '' : req.body.sku;
    if (market !== undefined && typeof market !== 'string' || typeof sku !== 'string') throw new Error('站点或 SKU 格式错误');
    reviews.addTarget(asin, market as 'US' | 'DE' | undefined, sku); images.enqueue([asin]); res.json({ asin });
  });
  app.patch('/api/reviews/targets/:asin', (req, res) => {
    const asin = String(req.params.asin);
    if (req.body?.active !== undefined && typeof req.body.active !== 'boolean') throw new Error('启用状态格式错误');
    if (req.body?.sku !== undefined && typeof req.body.sku !== 'string' || req.body?.market !== undefined && typeof req.body.market !== 'string') throw new Error('站点或 SKU 格式错误');
    if (req.body?.sku !== undefined || req.body?.market !== undefined) {
      reviews.updateTargetDetails(asin, { sku: req.body.sku, market: req.body.market }); images.enqueue([asin]);
    }
    if (req.body?.active !== undefined) reviews.updateTarget(asin, req.body.active);
    if (req.body?.active === undefined && req.body?.sku === undefined && req.body?.market === undefined) throw new Error('请指定要修改的关注信息');
    res.json({ ok: true });
  });
  app.post('/api/reviews/targets/:asin/image', (req, res) => {
    const asin = String(req.params.asin);
    if (!reviews.targets().some(t => t.asin === asin)) throw new Error('评论关注商品不存在');
    images.enqueue([asin]); res.json({ queued: true });
  });
  app.post('/api/reviews/runs', (req, res) => res.json(queue.start(String(req.body?.asin || ''))));
  app.post('/api/reviews/runs/resume', (_req, res) => { queue.resume(); res.json({ ok: true }); });
  app.post('/api/reviews/runs/cancel', async (_req, res) => { await queue.cancel(); res.json({ ok: true }); });
  app.post('/api/reviews/browser/open', async (req, res) => { await queue.openBrowser(String(req.body?.asin || '')); res.json({ ok: true }); });
  app.get('/api/reviews/history/:asin/:reviewId', (req, res) => res.json(reviews.captures(String(req.params.asin), String(req.params.reviewId))));
  app.get('/api/reviews/image', (req, res) => {
    const file = typeof req.query.file === 'string' ? req.query.file : '';
    const exists = safeReviewImage(file) && (store.db.prepare("SELECT 1 FROM review_captures WHERE json_extract(payload,'$.image')=? LIMIT 1").get(file) || store.db.prepare("SELECT 1 FROM review_snapshots WHERE json_extract(payload,'$.image')=? LIMIT 1").get(file));
    if (!exists) { res.status(404).json({ error: '这次评论记录没有截图' }); return; }
    res.sendFile(path.join(directory, 'review-screenshots', file));
  });
}
