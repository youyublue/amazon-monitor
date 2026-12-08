import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type express from 'express';

export interface CachedPayload {
  raw: Buffer;
  gzip: Buffer | null;
  etag: string;
  bytes: number;
}

export class ResponseCache {
  private readonly entries = new Map<string, CachedPayload>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private totalBytes = 0;

  constructor(maxEntries = 48, maxBytes = 24 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
  }

  get(key: string): CachedPayload | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // Refresh LRU order.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, value: unknown): CachedPayload {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.entries.delete(key);
    }
    const raw = Buffer.from(JSON.stringify(value));
    const compressed = raw.length >= 1024 ? gzipSync(raw, { level: 6 }) : null;
    const gzip = compressed && compressed.length < raw.length ? compressed : null;
    const hash = createHash('sha256').update(raw).digest('base64url').slice(0, 22);
    const entry: CachedPayload = {
      raw,
      gzip,
      etag: `"${raw.length.toString(16)}-${hash}"`,
      bytes: raw.length + (gzip?.length ?? 0),
    };
    this.entries.set(key, entry);
    this.totalBytes += entry.bytes;
    while (this.entries.size > this.maxEntries || (this.totalBytes > this.maxBytes && this.entries.size > 1)) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      const removed = this.entries.get(oldest)!;
      this.totalBytes -= removed.bytes;
      this.entries.delete(oldest);
    }
    return entry;
  }

  clear() {
    this.entries.clear();
    this.totalBytes = 0;
  }

  get size() {
    return this.entries.size;
  }
}

export function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  if (ifNoneMatch.trim() === '*') return true;
  const clean = (tag: string) => tag.trim().replace(/^W\//, '');
  const target = clean(etag);
  return ifNoneMatch.split(',').some(candidate => clean(candidate) === target);
}

// Serves pre-serialized & pre-gzipped JSON with strong ETag / 304 support while preserving middleware Cache-Control.
export function sendCachedJson(
  req: express.Request,
  res: express.Response,
  cache: ResponseCache,
  key: string,
  compute: () => unknown,
) {
  let entry = cache.get(key);
  if (!entry) entry = cache.set(key, compute());
  res.setHeader('ETag', entry.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  if (etagMatches(req.headers['if-none-match'], entry.etag)) {
    res.status(304).end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (entry.gzip && req.acceptsEncodings('gzip') === 'gzip') {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(entry.gzip.length));
    res.end(entry.gzip);
    return;
  }
  res.setHeader('Content-Length', String(entry.raw.length));
  res.end(entry.raw);
}
