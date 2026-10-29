import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Market } from '../shared/types.ts';
import { isReviewMarket, type ReviewMarket } from '../shared/reviews.ts';
import { Store } from './store.ts';
import { VisitGate } from './visit-gate.ts';

const maxBytes = 5 * 1024 * 1024;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function cachePng(dataDir: string, folder: string, filename: string, screenshot: Uint8Array): Promise<string> {
  if (screenshot.byteLength < pngSignature.length || screenshot.byteLength > maxBytes || !Buffer.from(screenshot.subarray(0, pngSignature.length)).equals(pngSignature)) throw new Error('主图截图不是有效的 PNG');
  const directory = path.join(dataDir, folder);
  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `${filename}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, screenshot);
    await rename(temporary, path.join(directory, filename));
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
  return `/${folder}/${filename}?v=${Date.now()}`;
}
export async function cacheProductImage(dataDir: string, asin: string, screenshot: Uint8Array): Promise<string> {
  if (!/^[A-Z0-9]{10}$/.test(asin)) throw new Error('ASIN 格式错误');
  return cachePng(dataDir, 'product-images', `${asin}.png`, screenshot);
}
export async function cacheReviewProductImage(dataDir: string, asin: string, market: ReviewMarket, screenshot: Uint8Array): Promise<string> {
  if (!/^[A-Z0-9]{10}$/.test(asin) || !isReviewMarket(market)) throw new Error('ASIN 或站点格式错误');
  return cachePng(dataDir, 'review-product-images', `${market}-${asin}.png`, screenshot);
}

export interface ImageLookupClient {
  lookupImage(asin: string, market: Market): Promise<{ image: Uint8Array; title: string; bylineText?: string } | null>;
  close(): Promise<void>;
}

export class ProductImageWorker {
  private pending = new Set<string>();
  private task: Promise<void> | null = null;
  private stopping = false;
  private store: Store;
  private collector: ImageLookupClient;
  private saveImage: (asin: string, screenshot: Uint8Array) => Promise<string>;
  private visitGate: VisitGate;
  constructor(store: Store, collector: ImageLookupClient, saveImage: (asin: string, screenshot: Uint8Array) => Promise<string>, visitGate = new VisitGate()) {
    this.store = store; this.collector = collector; this.saveImage = saveImage; this.visitGate = visitGate;
  }
  enqueue(asins: string[]) {
    if (this.stopping) return null;
    for (const asin of asins) {
      const product = this.store.products().find(p => p.asin === asin);
      if (product && !product.image) this.pending.add(asin);
    }
    this.start();
    return this.task;
  }
  private start() {
    if (this.task || !this.pending.size || this.stopping) return;
    this.task = this.drain().finally(() => {
      this.task = null;
      this.start();
    });
  }
  private async drain() {
    try {
      while (this.pending.size && !this.stopping) {
        const asin = this.pending.values().next().value!;
        this.pending.delete(asin);
        const product = this.store.products().find(p => p.asin === asin);
        if (!product || product.image) continue;
        try {
          const result = await this.visitGate.run(() => this.stopping ? Promise.resolve(null) : this.collector.lookupImage(asin, product.market));
          if (!result || this.stopping) continue;
          const image = await this.saveImage(asin, result.image);
          if (!this.stopping && this.store.products().some(p => p.asin === asin)) {
            this.store.updateProduct(asin, { image, ...(result.title ? { title: result.title } : {}) });
            this.store.fillBrand(asin, result.bylineText || '', result.title || '');
          }
        } catch (error) {
          console.warn(`${asin} 自动获取主图失败：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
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
