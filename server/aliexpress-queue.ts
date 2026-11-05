import type { AliPage, AliRunState, AliSite } from '../shared/aliexpress.ts';
import { AliStore } from './aliexpress-store.ts';
import { VisitGate } from './visit-gate.ts';
import { priceScheduleSlot } from './domain.ts';
import type { Settings } from '../shared/types.ts';

export interface AliClient {
  visit(site: AliSite, itemId: string): Promise<{ page: AliPage; shot: string | null }>;
  // Shows the blocked product's slider page in the space and gives the space to the user.
  handOff(site: AliSite, itemId: string): Promise<unknown>;
  // True while the user still holds the space.
  held?(): Promise<boolean>;
  close(): Promise<void>;
}
export const aliIntervals = [2, 6, 12, 24] as const;
const defaultInterval = 6;
// Slow on purpose: AliExpress shows its slider sooner to fast visitors.
const randomPause = () => 25000 + Math.random() * 20000;

export class AliQueue {
  store: AliStore; client: AliClient; gate: VisitGate;
  processing: Promise<void> | null = null;
  state: AliRunState = { status: 'idle', message: '', done: 0, total: 0, startedAt: null, finishedAt: null };
  // Product ids of the run in progress, and where it stands.
  private ids: number[] = []; private index = 0;
  private pauseMs: () => number; otherBusy: () => boolean;
  private timer: ReturnType<typeof setInterval> | null = null; private stopping = false;
  constructor(store: AliStore, client: AliClient, gate: VisitGate, options: { pauseMs?: () => number; otherBusy?: () => boolean } = {}) {
    this.store = store; this.client = client; this.gate = gate;
    this.pauseMs = options.pauseMs ?? randomPause; this.otherBusy = options.otherBusy ?? (() => false);
    const last = store.meta('lastRun'); if (last) this.state = { ...JSON.parse(last), status: 'idle' };
  }
  interval(): number { const value = Number(this.store.meta('intervalHours')); return (aliIntervals as readonly number[]).includes(value) ? value : defaultInterval; }
  setInterval(hours: number) { if (!(aliIntervals as readonly number[]).includes(hours)) throw new Error('采集间隔只能是 2、6、12 或 24 小时'); this.store.setMeta('intervalHours', String(hours)); }
  busy() { return Boolean(this.processing) || this.state.status !== 'idle'; }
  start(ids?: number[]) {
    if (this.busy()) throw new Error(this.state.status === 'verification' ? '速卖通采集在等待滑块验证，请先处理' : '速卖通正在采集');
    const active = this.store.products().filter(p => p.active).map(p => p.id);
    this.ids = ids ? active.filter(id => ids.includes(id)) : active; this.index = 0;
    if (!this.ids.length) throw new Error('没有监控中的速卖通商品');
    this.state = { status: 'running', message: '准备采集', done: 0, total: this.ids.length, startedAt: new Date().toISOString(), finishedAt: null };
    this.launch(); return this.state;
  }
  resume() {
    if (this.state.status !== 'verification') throw new Error('当前没有等待验证的速卖通采集');
    this.state = { ...this.state, status: 'running', message: '验证已处理，继续采集' };
    this.launch();
  }
  cancel() {
    if (this.state.status === 'idle') return;
    this.ids = this.ids.slice(0, this.index);
    // A paused run has no visit in progress: end it now and close the slider page left for the user.
    if (!this.processing) { this.finish('已取消本轮'); void this.gate.run(() => this.client.close()).catch(() => {}); }
  }
  // The blocked product of a paused run.
  blocked(): { site: AliSite; itemId: string } | null {
    if (this.state.status !== 'verification') return null;
    const product = this.store.products().find(p => p.id === this.ids[this.index]);
    return product ? { site: product.site, itemId: product.itemId } : null;
  }
  private finish(message: string) {
    this.state = { ...this.state, status: 'idle', message, finishedAt: new Date().toISOString() };
    this.store.setMeta('lastRun', JSON.stringify(this.state));
  }
  private launch() {
    this.processing = this.gate.run(async () => {
      try { await this.process(); } catch (error) { this.finish(`采集出错：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`); }
      // A slider page stays open for the user; otherwise the space is ended so it uses no resources.
      if (this.state.status !== 'verification') await this.client.close();
    }).finally(() => { this.processing = null; });
  }
  private async process() {
    while (this.index < this.ids.length) {
      if (this.stopping) { this.finish('程序已停止'); return; }
      const product = this.store.products().find(p => p.id === this.ids[this.index]);
      if (!product?.active) { this.index++; continue; }
      if (this.state.done > 0) await new Promise(resolve => setTimeout(resolve, this.pauseMs()));
      this.state = { ...this.state, message: `正在采集 ${product.model || product.itemId}（${this.index + 1}/${this.ids.length}）` };
      let result: { page: AliPage; shot: string | null };
      try { result = await this.client.visit(product.site, product.itemId); }
      catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        this.store.save(product.id, { status: 'unavailable', title: '', image: '', currency: '', price: null, lowest30: null, coupons: [], coupon: null, finalPrice: null }, `采集失败：${message}`, null);
        this.index++; this.state = { ...this.state, done: this.state.done + 1 }; continue;
      }
      if (result.page.status === 'verification') {
        this.state = { ...this.state, status: 'verification', message: `速卖通要求滑块验证（${product.model || product.itemId}）。点「打开验证」，在 ego 里拖动滑块后点「交还给 Agent」，再点「继续采集」` };
        return;
      }
      this.store.save(product.id, result.page, result.page.status === 'unavailable' ? '页面没有显示价格（可能无货或已下架）' : '', result.shot);
      this.index++; this.state = { ...this.state, done: this.state.done + 1 };
    }
    this.finish(`本轮完成，共 ${this.state.done} 个`);
  }
  // Runs once per schedule slot, only when no Amazon collection is busy, so it follows the Amazon runs.
  tick(now = new Date()): boolean {
    const slot = priceScheduleSlot(now, '00:00', this.interval() as Settings['priceIntervalHours']);
    if (!slot || this.store.meta('lastSlot') === slot || this.busy() || this.otherBusy()) return false;
    if (!this.store.products().some(p => p.active)) return false;
    this.store.setMeta('lastSlot', slot);
    this.start(); return true;
  }
  startScheduler() { this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error('速卖通定时检查失败', e); } }, 60000); this.timer.unref(); }
  async stop() { if (this.timer) clearInterval(this.timer); this.stopping = true; await this.processing; }
}
