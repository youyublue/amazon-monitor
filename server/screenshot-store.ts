import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Old captures: <day>/<ASIN>-<ms>-<uuid8>.png. New ones: <day>/<ASIN>-<content hash>.jpg.
export const evidenceImagePattern = /^\d{4}-\d{2}-\d{2}\/[A-Z0-9]{10}-(?:\d+-[a-f0-9]{8}\.png|[a-f0-9]{16}\.jpg)$/;

// Named by content: the same page captured again on the same day points to the same file.
export function evidenceName(day: string, asin: string, png: Buffer) {
  return `${day}/${asin}-${createHash('sha256').update(png).digest('hex').slice(0, 16)}.jpg`;
}

// JPEG quality 60 keeps prices and badges legible at about half the PNG size.
// Returns false when an identical image was already stored.
export async function storeJpeg(png: string, target: string): Promise<boolean> {
  if (existsSync(target)) return false;
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await exec('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', png, '--out', temp], { timeout: 30000 });
    await rename(temp, target);
    return true;
  } finally { await rm(temp, { force: true }); }
}
