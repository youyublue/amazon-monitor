import { brandFromByline, ownBrandFromTitle } from '../shared/catalog.ts';
import type { ReviewMarket } from '../shared/reviews.ts';
import { Store } from './store.ts';
import { ReviewStore } from './review-store.ts';
import { VisitGate } from './visit-gate.ts';
import type { ImageLookupClient } from './product-images.ts';

export class ReviewImageWorker {
  private pending = new Set<string>();
  private task: Promise<void> | null = null;
  private stopping = false;
  private store: Store;
  private reviews: ReviewStore;
  private collector: ImageLookupClient;
  private saveImage: (asin: string, market: ReviewMarket, screenshot: Uint8Array) => Promise<string>;
  private visitGate: VisitGate;
  constructor(
    store: Store,
    reviews: ReviewStore,
    collector: ImageLookupClient,
    saveImage: (asin: string, market: ReviewMarket, screenshot: Uint8Array) => Promise<string>,
    visitGate = new VisitGate(),
  ) { this.store = store; this.reviews = reviews; this.collector = collector; this.saveImage = saveImage; this.visitGate = visitGate; }
  enqueue(asins: string[]) {
    if (this.stopping) return null;
    for (const asin of asins) if (this.reviews.targets().some(t => t.asin === asin && !t.image)) this.pending.add(asin);
    this.start();
    return this.task;
  }
  private start() {
    if (this.task || !this.pending.size || this.stopping) return;
    this.task = this.drain().finally(() => { this.task = null; this.start(); });
  }
  private async drain() {
    try {
      while (this.pending.size && !this.stopping) {
        const asin = this.pending.values().next().value!;
        this.pending.delete(asin);
        const target = this.reviews.targets().find(t => t.asin === asin);
        if (!target || target.image) continue;
        try {
          const existing = this.store.products(true).find(p => p.asin === asin && p.market === target.market && p.image);
          if (existing?.image) {
            try { this.reviews.updateTargetImage(asin, target.market, existing.image, existing.title); if (existing.brand) this.reviews.setTargetBrand(asin, existing.brand); continue; }
            catch { console.warn(`${target.market} ${asin} 已有主图路径无法复用，尝试重新获取`); }
          }
          const result = await this.visitGate.run(() => this.stopping ? Promise.resolve(null) : this.collector.lookupImage(asin, target.market));
          if (!result || this.stopping) continue;
          const image = await this.saveImage(asin, target.market, result.image);
          if (!this.stopping) {
            this.reviews.updateTargetImage(asin, target.market, image, result.title);
            const brand = brandFromByline(result.bylineText || '') || ownBrandFromTitle(result.title || '');
            if (brand) this.reviews.setTargetBrand(asin, brand);
          }
        } catch (error) {
          console.warn(`${target.market} ${asin} 评论商品主图获取失败：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
        }
      }
    } finally { await this.visitGate.run(() => this.collector.close()); }
  }
  async stop() {
    this.stopping = true;
    this.pending.clear();
    await this.collector.close();
    await this.task;
  }
}
