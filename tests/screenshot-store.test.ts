import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { evidenceImagePattern, evidenceName, storeJpeg } from '../server/screenshot-store.ts';

// A tiny valid PNG (solid colour) so the test does not depend on fixtures.
function png(width: number, height: number, rgb: [number, number, number]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: width }, () => Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

test('evidence images are named by day, ASIN and content, so identical pages share one file', () => {
  const a = png(4, 4, [255, 0, 0]); const b = png(4, 4, [0, 0, 255]);
  assert.equal(evidenceName('2026-10-17', 'B0HB8ZSCD2', a), evidenceName('2026-10-17', 'B0HB8ZSCD2', Buffer.from(a)));
  assert.notEqual(evidenceName('2026-10-17', 'B0HB8ZSCD2', a), evidenceName('2026-10-17', 'B0HB8ZSCD2', b));
  assert.match(evidenceName('2026-10-17', 'B0HB8ZSCD2', a), /^2026-10-17\/B0HB8ZSCD2-[a-f0-9]{16}\.jpg$/);
  for (const ok of ['2026-10-17/B0HB8ZSCD2-0123456789abcdef.jpg', '2026-09-24/B0HB8ZSCD2-1791250888378-a0f362e2.png']) assert.match(ok, evidenceImagePattern);
  for (const bad of ['../monitor.sqlite', '2026-10-17/B0HB8ZSCD2-0123456789abcdef.png', '2026-10-17/x/../B0HB8ZSCD2-0123456789abcdef.jpg']) assert.doesNotMatch(bad, evidenceImagePattern);
});

test('screenshots are stored as JPEG once; a second identical capture reuses the file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shots-'));
  try {
    const source = path.join(dir, 'capture.png'); writeFileSync(source, png(64, 64, [200, 120, 40]));
    const target = path.join(dir, '2026-10-17', 'B0HB8ZSCD2-0123456789abcdef.jpg');
    assert.equal(await storeJpeg(source, target), true);
    const jpeg = readFileSync(target); assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8]);
    assert.equal(await storeJpeg(source, target), false);
    assert.ok(existsSync(source));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
