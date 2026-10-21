import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { cachePolicy, thumbnailFile, thumbUrl } from '../server/http-cache.ts';

test('scripts, images and screenshots may be cached by the browser; data and pages are always fresh', () => {
  assert.equal(cachePolicy('/assets/index-kTTc_5j-.js'), 'private, max-age=31536000, immutable');
  assert.equal(cachePolicy('/api/evidence/3859/image'), 'private, max-age=2592000, immutable');
  assert.equal(cachePolicy('/api/reviews/image'), 'private, max-age=2592000, immutable');
  assert.equal(cachePolicy('/thumb/product-images/B0F4DKGRDN.png'), 'private, max-age=2592000, immutable');
  assert.equal(cachePolicy('/product-images/B0F4DKGRDN.png'), 'private, max-age=604800');
  for (const p of ['/', '/login', '/api/dashboard', '/api/reviews/dashboard', '/api/evidence/1/other']) assert.equal(cachePolicy(p), 'no-store', p);
});

test('thumbnail links point small images at the thumbnail service; other links are left alone', () => {
  assert.equal(thumbUrl('/product-images/B0F4DKGRDN.png?v=1790287504007'), '/thumb/product-images/B0F4DKGRDN.png?v=1790287504007');
  assert.equal(thumbUrl('/review-product-images/US/B0HB8ZSCD2.jpg'), '/thumb/review-product-images/US/B0HB8ZSCD2.jpg');
  assert.equal(thumbUrl('https://m.media-amazon.com/x.jpg'), 'https://m.media-amazon.com/x.jpg');
  assert.equal(thumbUrl(null), null);
});

function png(width: number, height: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 120)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

test('a thumbnail is made once as a small JPEG, only for images inside the allowed folders', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'thumbs-'));
  try {
    writeFileSync(path.join(dir, 'product-images-B0F4DKGRDN.png'), png(800, 600));
    const { mkdirSync } = await import('node:fs'); mkdirSync(path.join(dir, 'product-images')); writeFileSync(path.join(dir, 'product-images', 'B0F4DKGRDN.png'), png(800, 600));
    const out = await thumbnailFile(dir, 'product-images', 'B0F4DKGRDN.png');
    assert.ok(out && existsSync(out)); assert.deepEqual([...readFileSync(out!).subarray(0, 2)], [0xff, 0xd8]);
    assert.equal(await thumbnailFile(dir, 'product-images', 'B0F4DKGRDN.png'), out);              // reused
    assert.equal(await thumbnailFile(dir, 'screenshots', 'x.png'), null);                           // folder not allowed
    assert.equal(await thumbnailFile(dir, 'product-images', '../monitor.sqlite'), null);             // no escaping the folder
    assert.equal(await thumbnailFile(dir, 'product-images', 'missing.png'), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
