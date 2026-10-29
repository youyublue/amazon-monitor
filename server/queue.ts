import { Store } from './store.ts';
import type { Run, Settings, Observation, Market } from '../shared/types.ts';
import { dayInShanghai, failedObservation, priceScheduleSlot } from './domain.ts';
import { VisitGate } from './visit-gate.ts';
import { zipFor } from './settings.ts';
import { marketConfig } from '../shared/markets.ts';

export interface CaptureClient { capture(asin: string, settings: Settings, market: Market): Promise<Observation>; captureMainImage?(): Promise<Uint8Array>; open(market?: Market, visible?: boolean): Promise<void>; close(): Promise<void>; shutdown?(): Promise<void> }
export class Queue {
  store: Store; collector: CaptureClient; processing: Promise<void> | null = null;
  saveImage?: (asin: string, screenshot: Uint8Array) => Promise<string>;
  visitGate: VisitGate;
  otherBusy: () => boolean = () => false;
  // Newly added ASINs waiting for the run in progress to finish.
  waiting = new Set<string>();
  timer: ReturnType<typeof setInterval> | null = null;
  constructor(store: Store, collector: CaptureClient, saveImage?: (asin: string, screenshot: Uint8Array) => Promise<string>, visitGate = new VisitGate()) { this.store = store; this.collector = collector; this.saveImage = saveImage; this.visitGate = visitGate; }
  start(kind: Run['kind'], asins?: string[], scheduled?: { day: string; slot: string }) {
    if (this.otherBusy()) throw new Error('评论采集正在运行或暂停，请结束后再采集价格');
    if (this.processing) throw new Error('上一次采集正在收尾，请稍后再试');
    const enabled = this.store.products().filter(p => p.active).map(p => p.asin);
    const selected = asins ? asins.filter(a => enabled.includes(a)) : enabled;
    const run = this.store.createRun(kind, selected, scheduled?.day, scheduled?.slot);
    this.launch(); return run;
  }
  // A product just added gets its first price at once; if another run is busy, right after it.
  collectNew(asins: string[]) {
    const active = new Set(this.store.products().filter(p => p.active).map(p => p.asin));
    for (const asin of asins) if (active.has(asin)) this.waiting.add(asin);
    return { started: this.startWaiting() };
  }
  startWaiting() {
    if (!this.waiting.size || this.processing || this.store.activeRun() || this.otherBusy()) return false;
    const asins = [...this.waiting]; this.waiting.clear();
    try { this.start('manual', asins); return true; } catch { asins.forEach(a => this.waiting.add(a)); return false; }
  }
  retryFailed(runId: number) {
    if (!Number.isSafeInteger(runId) || runId < 1) throw new Error('采集任务编号不正确');
    if (this.processing || this.store.activeRun()) throw new Error('请先完成或结束当前采集任务，再重采失败 ASIN');
    const source = this.store.run(runId);
    if (!source) throw new Error('原采集任务不存在');
    if (this.store.lastRun()?.id !== runId) throw new Error('采集任务已更新，请刷新后再重采失败 ASIN');
    const asins = this.store.failedAsins(runId);
    if (!asins.length) throw new Error('没有可重采的失败 ASIN；已成功、部分取得或暂停移除的商品不会重复采集');
    return this.start('manual', asins);
  }
  launch() {
    // The browser is closed inside the gate, so no other visit can be on it when it closes.
    this.processing = this.visitGate.run(async () => {
      try { await this.process(); } catch (error) {
        const run = this.store.activeRun();
        if (run) this.store.updateRun({ ...run, status: 'paused', pauseReason: 'verification', message: `采集已暂停：${error instanceof Error ? error.message.split('\n')[0] : String(error)}` });
      }
      const run = this.store.activeRun();
      if (run?.status !== 'paused' || run.pauseReason === 'interrupted') await this.collector.close();
    }).finally(() => {
      this.processing = null;
      this.startWaiting();
    });
  }
  async process() {
    while (true) {
      let run = this.store.activeRun();
      if (!run || run.status !== 'running') return;
      if (run.day !== dayInShanghai(new Date())) { this.store.updateRun({ ...run, status: 'cancelled', finishedAt: new Date().toISOString(), message: '已跨日，结束旧任务并保留已采集记录' }); return; }
      if (run.nextIndex >= run.asins.length) { this.store.updateRun({ ...run, status: 'completed', finishedAt: new Date().toISOString(), message: '本轮采集完成' }); return; }
      const asin = run.asins[run.nextIndex];
      const product = this.store.products().find(p => p.asin === asin);
      if (!product?.active) { this.store.updateRun({ ...run, nextIndex: run.nextIndex + 1, message: `${asin} 已暂停或移除，跳过` }); continue; }
      this.store.updateRun({ ...run, message: `正在采集 ${asin}（${run.nextIndex + 1}/${run.asins.length}）` });
      let observation: Observation | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { observation = await this.collector.capture(asin, run.settings, product.market); break; }
        catch (error) {
          if (this.store.activeRun()?.status !== 'running') return;
          const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
          observation = failedObservation(asin, zipFor(run.settings, product.market), message, 'failed', new Date().toISOString(), product.market);
          const transient = /timeout|timed out|ERR_(CONNECTION|NETWORK|INTERNET|PROXY|TIMED|NAME_NOT)|HTTP 5\d\d/i.test(message);
          if (!transient || attempt === 2) break;
          this.store.saveObservation(observation, run.id);
          this.store.updateRun({ ...run, message: `${asin} 临时访问失败，准备第 ${attempt + 1}/2 次重试` });
        }
      }
      run = this.store.activeRun();
      if (!run || run.status !== 'running' || !observation) return;
      if (['blocked', 'failed', 'mismatch'].includes(observation.status) && !run.deferredAsins?.includes(asin)) {
        const asins = [...run.asins];
        asins.splice(run.nextIndex, 1);
        asins.push(asin);
        this.store.db.exec('BEGIN');
        try {
          this.store.saveObservation(observation, run.id);
          this.store.updateRun({ ...run, asins, deferredAsins: [...(run.deferredAsins || []), asin], message: `${asin} 本次${observation.status === 'blocked' ? '遇到访问验证' : '采集未成功'}，已排到本轮末尾再试一次` });
          this.store.db.exec('COMMIT');
        } catch (e) { this.store.db.exec('ROLLBACK'); throw e; }
        continue;
      }
      if ((marketConfig[product.market].requiresVisible || run.settings.egoMarkets?.includes(product.market)) && observation.status === 'blocked' && !run.verificationMarkets?.includes(product.market)) {
        this.store.db.exec('BEGIN');
        try {
          this.store.saveObservation(observation, run.id);
          this.store.updateRun({ ...run, status: 'paused', pauseReason: 'verification',
            verificationMarkets: [...(run.verificationMarkets || []), product.market],
            message: run.settings.egoMarkets?.includes(product.market)
              ? `${asin} ${marketConfig[product.market].label}再次出现访问验证。请点“在服务 Mac 打开验证页”，到 ego 浏览器「星图采集-${run.settings.egoProfile || '采集专用'}」空间处理验证后点「交还给 Agent」，再继续本轮采集`
              : `${asin} ${marketConfig[product.market].label}再次出现访问验证。请在服务 Mac 打开采集浏览器，处理后检查目标商品页，再继续本轮采集` });
          this.store.db.exec('COMMIT');
        } catch (e) { this.store.db.exec('ROLLBACK'); throw e; }
        return;
      }
      let image: string | undefined;
      if (!product.image && observation.raw?.image && ['complete', 'partial'].includes(observation.status) && this.saveImage && this.collector.captureMainImage) {
        try { image = await this.saveImage(asin, await this.collector.captureMainImage()); }
        catch (error) { console.warn(`${asin} 主图缓存失败：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`); }
      }
      this.store.db.exec('BEGIN');
      try {
        this.store.saveObservation(observation, run.id);
        if (['complete', 'partial'].includes(observation.status)) {
          this.store.updateProduct(asin, { ...(observation.raw?.title ? { title: observation.raw.title } : {}), ...(image ? { image } : {}) });
          this.store.fillBrand(asin, observation.raw?.bylineText || '', observation.raw?.title || '');
        }
        this.store.updateRun({ ...run, nextIndex: run.nextIndex + 1,
          successes: run.successes + Number(observation.status === 'complete'), partials: run.partials + Number(observation.status === 'partial'),
          failures: run.failures + Number(!['complete', 'partial'].includes(observation.status)), message: ['complete', 'partial'].includes(observation.status) ? `${asin} 已记录` : `${asin} 末尾重试仍未成功，已保留失败记录` });
        this.store.db.exec('COMMIT');
      } catch (e) { this.store.db.exec('ROLLBACK'); throw e; }
    }
  }
  resume() {
    if (this.otherBusy()) throw new Error('请先结束评论采集任务');
    if (this.processing) throw new Error('任务正在运行，请稍候');
    const run = this.store.activeRun();
    if (!run || run.status !== 'paused') throw new Error('没有已暂停的任务');
    if (run.day !== dayInShanghai(new Date())) { this.store.recover(); throw new Error('旧任务已跨日结束，请开始今天的采集'); }
    this.store.updateRun({ ...run, status: 'running', pauseReason: null, message: '继续采集' }); this.launch();
  }
  async cancel() {
    const run = this.store.activeRun();
    if (run) this.store.updateRun({ ...run, status: 'cancelled', finishedAt: new Date().toISOString(), message: '任务已取消，已有记录保留' });
    await this.collector.close();
  }
  tick(now = new Date()) {
    const active = this.store.activeRun();
    if (active && active.day !== dayInShanghai(now) && !this.processing) this.store.recover();
    if (this.processing || this.store.activeRun() || this.otherBusy()) return;
    if (this.startWaiting()) return;
    const settings = this.store.settings();
    if (!settings.enabled || !this.store.products().some(p => p.active)) return;
    const slot = priceScheduleSlot(now, settings.time, settings.priceIntervalHours);
    if (slot && !this.store.hasScheduledSlot(slot)) {
      this.start('scheduled', undefined, { day: dayInShanghai(now), slot });
    }
  }
  startScheduler() { this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error('定时检查失败', e); } }, 30000); this.timer.unref(); }
  async stop() { if (this.timer) clearInterval(this.timer); const run = this.store.activeRun(); if (run?.status === 'running') this.store.updateRun({ ...run, status: 'paused', pauseReason: 'interrupted', message: '程序已停止，启动后自动继续' }); await (this.collector.shutdown?.() ?? this.collector.close()); await this.processing; }
}
