import type { ReviewLinkStatus, ReviewPage, ReviewRun } from '../shared/reviews.ts';
import type { ReviewMarket } from '../shared/reviews.ts';
import { marketConfig } from '../shared/markets.ts';
import { Store } from './store.ts';
import { ReviewStore } from './review-store.ts';
import { VisitGate } from './visit-gate.ts';
import { dayInShanghai } from './domain.ts';
import { addBeijingDays, fullReviewLimit, isReviewLimitError, reviewSignature, reviewSlot, reviewSlotJitterMs, reviewSlotOrderKey, reviewSlotStartMs } from './review-domain.ts';
import { reviewTimesFor } from './settings.ts';
import type { ReviewEvents } from './review-events.ts';

export interface ReviewClient {
  openForLogin(asin: string, page: number, market: ReviewMarket): Promise<void>; close(): Promise<void>;
  checkReview?(asin: string, reviewId: string, market: ReviewMarket, silent: boolean): Promise<{ status: ReviewLinkStatus; image: string | null }>;
  // known: review id -> signature of what was saved, so incremental runs stop at known reviews and skip unchanged screenshots.
  capture(asin: string, page: number, silent: boolean, market: ReviewMarket, options?: { known?: Map<string, string> }): Promise<ReviewPage>;
}
// Link checks per run; incremental sampling is capped lower to keep per-day link traffic low.
const maxLinkChecks = 10;
const maxWatchChecks = 2;
const autoPauseDays = 3;
export class ReviewQueue {
  store: Store; reviews: ReviewStore; collector: ReviewClient; visitGate: VisitGate; mainBusy: () => boolean;
  processing: Promise<void> | null = null; timer: ReturnType<typeof setInterval> | null = null;
  events: ReviewEvents | null = null;
  // Products still waiting in a manual "collect all".
  pending: string[] = [];
  // Same-market products drip slowly (default ~20m ±25%); different markets interleave after 2–4m.
  lastFinished = 0; nextGap = 0; nextCrossGap = 0; waitTimer: ReturnType<typeof setTimeout> | null = null;
  lastMarketFinished = new Map<ReviewMarket, number>();
  nextMarketGap = new Map<ReviewMarket, number>();
  now = () => Date.now();
  gapMs = (minutes = this.store.settings().reviewGapMinutes ?? 20) => minutes <= 0 ? 30000 + Math.floor(Math.random() * 30001) : Math.round(minutes * 60000 * (0.75 + Math.random() * 0.5));
  crossGapMs = (minutes = this.store.settings().reviewGapMinutes ?? 20) => minutes <= 0 ? 30000 + Math.floor(Math.random() * 30001) : 120000 + Math.floor(Math.random() * 120001);
  slotJitterMs = (slot: string, market: ReviewMarket, minutes = this.store.settings().reviewGapMinutes ?? 20) => reviewSlotJitterMs(slot, market, minutes);
  linkGapMs = () => this.visitGate.intervalMs > 0 ? 10000 + Math.floor(Math.random() * 15001) : 0;
  constructor(store: Store, reviews: ReviewStore, collector: ReviewClient, visitGate = new VisitGate(), mainBusy = () => Boolean(store.activeRun())) { this.store = store; this.reviews = reviews; this.collector = collector; this.visitGate = visitGate; this.mainBusy = mainBusy; }
  // The last paused Beijing day of a marketplace, while it is still paused on `day`.
  pausedUntil(market: ReviewMarket, day = dayInShanghai(new Date())) { const until = this.store.settings().reviewPausedUntil?.[market]; return until && until >= day ? until : null; }
  start(asin: string, kind: ReviewRun['kind'] = 'manual', slot: string | null = null) {
    if (this.processing) throw new Error('评论采集正在收尾，请稍候');
    const market = this.reviews.targets().find(t => t.asin === asin)?.market;
    const until = market && this.pausedUntil(market, slot ? slot.slice(0, 10) : undefined);
    if (until) throw new Error(until === '2099-12-31' ? `${marketConfig[market].label}评论已暂停（亚马逊限制评论访问），在采集设置里取消暂停后恢复` : `${marketConfig[market].label}评论暂停到 ${until.slice(5)}（亚马逊限制评论访问），到期后自动恢复`);
    if (this.mainBusy()) throw new Error('价格采集正在运行或暂停，请完成后再采集评论');
    const run = this.reviews.createRun(asin, kind, this.store.settings().silent, slot ? slot.slice(0, 10) : undefined, slot); this.launch(); return run;
  }
  // Every active product, or those of one site.
  startAll(market?: ReviewMarket) {
    const asins = this.reviews.targets().filter(t => t.active && (!market || t.market === market)).map(t => t.asin);
    if (!asins.length) throw new Error(`${market ? marketConfig[market].label : ''}没有启用自动记录的评论商品`);
    const run = this.start(asins[0]); this.pending = asins.slice(1);
    return { run, queued: asins.length };
  }
  next() {
    if (!this.pending.length) return;
    const gap = this.gapMs() === 0 ? 0 : this.nextCrossGap;
    const wait = this.lastFinished + gap - this.now();
    if (wait > 0) { this.waitTimer = setTimeout(() => { this.waitTimer = null; this.next(); }, wait); this.waitTimer.unref?.(); return; }
    const asin = this.pending.shift(); if (!asin) return;
    try { this.start(asin); } catch (error) { this.pending = []; console.error('全部采集已停止', error instanceof Error ? error.message : '未知错误'); }
  }
  launch() {
    const asin = this.reviews.activeRun()?.asin;
    this.processing = this.process().catch(error => {
      const run = this.reviews.activeRun();
      if (run?.status === 'running') this.finish(run, 'failed', `评论采集失败：${error instanceof Error ? error.message.split('\n')[0] : '访问失败'}`);
    }).then(() => asin ? this.afterRun(asin) : undefined).catch(error => console.error('评论原链接核对失败', error instanceof Error ? error.message : '未知错误'))
      .finally(async () => { await this.collector.close(); this.processing = null; this.next(); });
  }
  // Open the own link of every review that disappeared from the list, then write the day's summary.
  async afterRun(asin: string) {
    const run = this.reviews.lastRun(asin);
    if (!this.events || !run || (run.status !== 'completed' && run.status !== 'partial')) return;
    const check = this.collector.checkReview?.bind(this.collector);
    // Reviews missing from a complete list, then (incremental products) a small rotating sample of Vine and negative reviews.
    const suspects = this.events.suspects(asin).slice(0, maxLinkChecks).map(id => ({ id, watched: false }));
    const watched = run.mode === 'incremental' ? this.events.watchList(asin, Math.min(maxWatchChecks, maxLinkChecks - suspects.length)).map(id => ({ id, watched: true })) : [];
    const checks = [...suspects, ...watched];
    if (check) for (let i = 0; i < checks.length; i++) {
      const { id: reviewId, watched: isWatched } = checks[i];
      if (this.mainBusy()) break;
      if (i > 0) { const wait = this.linkGapMs(); if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait)); }
      const result = await this.visitGate.run(() => check(asin, reviewId, run.market, run.silent)).catch(() => ({ status: 'unknown' as const, image: null }));
      if (isWatched) this.events.checkWatched(run, reviewId, result); else this.events.confirmLink(run, reviewId, result);
      if (result.status === 'login' || result.status === 'captcha') {
        this.events.addOnce(result.status === 'login' ? 'login_required' : 'verification_required', asin, run.day, { market: run.market }, 24 * 3600000, run.id);
        break;
      }
    }
    this.events.dailySummary(this.reviews.lastRun(asin)!);
  }
  private handleLimitFailure(run: ReviewRun) {
    const { failures, distinctAsins } = this.reviews.consecutiveLimitFailures(run.market);
    const activeCount = this.reviews.targets().filter(t => t.active && t.market === run.market).length;
    if (failures < 2 || (activeCount > 1 && distinctAsins < 2)) return;
    const until = addBeijingDays(run.day, autoPauseDays);
    const settings = this.store.settings();
    const current = settings.reviewPausedUntil?.[run.market] || '';
    const pausedUntil = current && current > until ? current : until;
    if (pausedUntil !== current) {
      this.store.setSettings({ ...settings, reviewPausedUntil: { ...settings.reviewPausedUntil, [run.market]: pausedUntil } });
    }
    const marketsByAsin = new Map(this.reviews.targets().map(t => [t.asin, t.market]));
    this.pending = this.pending.filter(asin => marketsByAsin.get(asin) !== run.market);
    this.events?.addOnce('review_limited', run.asin, run.day, { market: run.market, failures, pausedUntil }, 24 * 3600000, run.id);
  }
  finish(run: ReviewRun, status: 'completed' | 'partial' | 'failed' | 'cancelled', message: string) {
    const incremental = run.mode === 'incremental';
    const now = this.now();
    this.reviews.updateCoverage(run, status === 'completed' ? incremental ? 'incremental' : 'complete' : 'partial');
    this.reviews.updateRun({ ...run, status, pauseReason: null, message, finishedAt: new Date(now).toISOString() });
    const marketGap = this.gapMs();
    const crossGap = Math.min(marketGap, this.crossGapMs());
    if (status !== 'cancelled') {
      this.lastFinished = now; this.nextGap = marketGap; this.nextCrossGap = crossGap;
      this.lastMarketFinished.set(run.market, now); this.nextMarketGap.set(run.market, marketGap);
    }
    if (status === 'failed' && isReviewLimitError(message)) this.handleLimitFailure(run);
    // Only a complete read of the list can show that a review disappeared; incremental runs never are.
    if (this.events && (status === 'completed' || status === 'partial')) this.events.applyRun(this.reviews.lastRun(run.asin)!, status === 'completed' && !incremental);
  }
  async process() {
    while (true) {
      let run = this.reviews.activeRun(); if (!run || run.status !== 'running') return;
      if (run.day !== dayInShanghai(new Date(this.now()))) { this.finish(run, 'partial', '采集已跨日，已取得记录保留'); return; }
      if (run.nextPage > 500) { this.finish(run, 'partial', '已到达安全翻页上限，未标为全部完成'); return; }
      this.reviews.updateRun({ ...run, message: `正在采集 ${run.asin} 第 ${run.nextPage} 页，已记录 ${run.reviewIds.length} 条` });
      let result: ReviewPage | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const known = new Map(this.reviews.entries(run.asin).map(e => [e.reviewId, reviewSignature(e)]));
        try { result = await this.visitGate.run(() => this.collector.capture(run!.asin, run!.nextPage, run!.silent, run!.market, { known })); break; }
        catch (error) {
          if (this.reviews.activeRun()?.status !== 'running') return;
          const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
          run = { ...run, errors: [...run.errors, message] }; this.reviews.updateRun(run);
          if (!/timeout|timed out|ERR_(?:CONNECTION|NETWORK|INTERNET|PROXY|TIMED|NAME_NOT)|HTTP 5\d\d/i.test(message) || attempt === 2) { this.finish(run, run.reviewIds.length ? 'partial' : 'failed', message); return; }
          this.reviews.updateRun({ ...run, message: `临时访问失败，准备第 ${attempt + 1}/2 次重试` });
        }
      }
      run = this.reviews.activeRun(); if (!run || run.status !== 'running' || !result) return;
      if (result.status !== 'ready') {
        // Do not hold the whole queue: record this product as blocked, notify once, and retry next slot.
        const login = result.status === 'login';
        this.pending = [];
        this.finish(run, 'failed', login ? '评论页需要登录：请在服务 Mac 点“打开评论浏览器”登录亚马逊，下一个时段会自动重试' : '评论页要求验证码：请在服务 Mac 点“打开评论浏览器”处理，下一个时段会自动重试');
        this.events?.addOnce(login ? 'login_required' : 'verification_required', run.asin, run.day, { market: run.market }, 24 * 3600000, run.id);
        return;
      }
      if (!result.listLoaded || !result.summary?.filtersVerified) { this.finish(run, 'partial', '评论列表或全部筛选未取得，保留已采集数据'); return; }
      const seenIds = new Set(run.reviewIds);
      const newIds = result.entries.filter(e => !seenIds.has(e.reviewId)).map(e => e.reviewId);
      if (run.nextPage > 1 && result.entries.length && !newIds.length) { this.finish(run, 'partial', '下一页返回重复评论，停止翻页，未标为全部完成'); return; }
      this.store.db.exec('BEGIN');
      try {
        if (run.nextPage === 1) this.reviews.saveSummary(result.summary, run.id, result.title);
        let added = 0;
        for (const entry of result.entries) if (!run.reviewIds.includes(entry.reviewId)) added += Number(this.reviews.saveEntry(entry, run.id));
        run = { ...run, nextPage: run.nextPage + 1, reviewIds: [...new Set([...run.reviewIds, ...newIds])], newReviews: run.newReviews + added, message: `已记录 ${run.reviewIds.length + newIds.length} 条评论` };
        this.reviews.updateRun(run); this.reviews.updateCoverage(run, 'collecting'); this.store.db.exec('COMMIT');
      } catch (e) { this.store.db.exec('ROLLBACK'); throw e; }
      if (!result.hasNext && result.mode === 'incremental') {
        run = { ...run, mode: 'incremental' }; this.reviews.updateRun(run);
        const summary = this.reviews.snapshot(run.id);
        const evidence = Boolean(summary?.image && summary.average != null);
        this.finish(run, evidence ? 'completed' : 'partial', `增量模式（文字评论超过 ${fullReviewLimit} 条）：读取最新 ${run.reviewIds.length} 条，首次发现 ${run.newReviews} 条${evidence ? '' : '；评分或分布截图缺失，请核对'}`); return;
      }
      if (!result.hasNext) {
        const summary = this.reviews.snapshot(run.id);
        const countMatches = summary?.writtenTotal != null && summary.writtenTotal === run.reviewIds.length && result.summary.writtenTotal === summary.writtenTotal && result.summary.ratingsTotal === summary.ratingsTotal;
        const evidenceComplete = Boolean(summary?.image && summary.average != null && Object.values(summary.stars).every(v => v != null)) && this.reviews.evidenceComplete(run.id);
        this.finish(run, countMatches && evidenceComplete ? 'completed' : 'partial', countMatches && evidenceComplete ? `已到达评论列表末页，共留存 ${run.reviewIds.length} 条；首次发现 ${run.newReviews} 条` : `已到达可访问末页，共留存 ${run.reviewIds.length} 条；页面总数、字段或截图有缺项，请核对`); return;
      }
      if (!result.entries.length) { this.finish(run, 'partial', '当前页为空但仍有下一页，停止并保留已有数据'); return; }
    }
  }
  resume() {
    if (this.processing || this.mainBusy()) throw new Error('其他采集任务尚未结束，请稍候');
    const run = this.reviews.activeRun(); if (run?.status !== 'paused') throw new Error('没有已暂停的评论任务');
    if (run.day !== dayInShanghai(new Date(this.now()))) { this.reviews.recover(); throw new Error('旧任务已跨日，请重新采集今天的评论'); }
    this.reviews.updateRun({ ...run, status: 'running', pauseReason: null, message: '继续评论采集' }); this.launch();
  }
  async openBrowser(asin: string) {
    if (this.processing || this.reviews.activeRun()?.status === 'running' || this.mainBusy()) throw new Error('请等待正在运行的采集结束后打开评论浏览器');
    const run = this.reviews.activeRun();
    const target = this.reviews.targets().find(t => t.asin === (run?.asin || asin));
    if (!target) throw new Error('评论关注商品不存在');
    await this.visitGate.run(() => this.collector.openForLogin(run?.asin || asin, run?.nextPage || 1, run?.market || target.market));
  }
  async cancel() { this.pending = []; if (this.waitTimer) clearTimeout(this.waitTimer); const run = this.reviews.activeRun(); if (run) this.finish(run, 'cancelled', '评论任务已取消，已有文字和截图保留'); await this.collector.close(); await this.processing; }
  tick(now = new Date(this.now())) {
    if (this.processing || this.mainBusy()) return;
    if (this.reviews.activeRun()) { this.reviews.recover(); return; }
    const nowMs = now.getTime();
    const settings = this.store.settings();
    if (!settings.enabled) return;
    const gapMinutes = settings.reviewGapMinutes ?? 20;
    const zeroGap = this.gapMs(gapMinutes) === 0;
    if (!zeroGap && this.lastFinished > 0 && nowMs - this.lastFinished < this.nextCrossGap) return;
    const byMarket = new Map<ReviewMarket, ReturnType<ReviewStore['targets']>>();
    for (const t of this.reviews.targets()) {
      if (!t.active) continue;
      const list = byMarket.get(t.market) || [];
      list.push(t);
      byMarket.set(t.market, list);
    }
    let chosen: { target: ReturnType<ReviewStore['targets']>[number]; slot: string; last: number } | null = null;
    for (const [market, targets] of byMarket) {
      const slot = reviewSlot(now, reviewTimesFor(settings, market));
      if (!slot || this.pausedUntil(market, slot.slice(0, 10))) continue;
      if (!zeroGap && nowMs < reviewSlotStartMs(slot) + this.slotJitterMs(slot, market, gapMinutes)) continue;
      const last = this.lastMarketFinished.get(market) ?? this.reviews.lastFinishedAt(market, nowMs);
      if (!zeroGap && last != null) {
        if (!this.nextMarketGap.has(market)) this.nextMarketGap.set(market, this.gapMs(gapMinutes));
        if (nowMs - last < this.nextMarketGap.get(market)!) continue;
      }
      const day = slot.slice(0, 10);
      const ready = targets.filter(t => !(t.daily ? this.reviews.scheduledToday(t.asin, day) : this.reviews.scheduledInSlot(t.asin, slot)));
      if (!ready.length) continue;
      ready.sort((a, b) => reviewSlotOrderKey(slot, a.asin).localeCompare(reviewSlotOrderKey(slot, b.asin)));
      const candidate = { target: ready[0], slot, last: last ?? 0 };
      if (!chosen || candidate.last < chosen.last) chosen = candidate;
    }
    if (chosen) this.start(chosen.target.asin, 'scheduled', chosen.slot);
  }
  startScheduler() { this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error('评论定时检查失败', e instanceof Error ? e.message : '未知错误'); } }, 30000); this.timer.unref(); }
  async stop() { this.pending = []; if (this.waitTimer) clearTimeout(this.waitTimer); if (this.timer) clearInterval(this.timer); const run = this.reviews.activeRun(); if (run?.status === 'running') this.reviews.updateRun({ ...run, status: 'paused', pauseReason: 'interrupted', message: '程序停止，启动后从未完成页恢复' }); await this.collector.close(); await this.processing; }
}
