import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Hashed build assets can be reused. Protected captures and images revalidate with the current account.
export function cachePolicy(urlPath: string) {
  if (urlPath.startsWith('/assets/')) return 'private, max-age=31536000, immutable';
  if (/^\/api\/evidence\/\d+\/image$|^\/api\/reviews\/image$|^\/(?:thumb|product-images|review-product-images)\//.test(urlPath)) return 'private, no-cache';
  return 'no-store';
}

const thumbFolders = new Set(['product-images', 'review-product-images']);
export { thumbUrl } from '../shared/thumb.ts';

// Makes (once) and returns the thumbnail file for an image inside an allowed folder, or null.
export async function thumbnailFile(dataDir: string, folder: string, file: string): Promise<string | null> {
  if (!thumbFolders.has(folder) || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:png|jpe?g|webp)$/i.test(file)) return null;
  const source = path.join(dataDir, folder, file);
  if (!existsSync(source)) return null;
  const target = path.join(dataDir, 'thumbs', folder, `${file}.jpg`);
  if (existsSync(target) && statSync(target).mtimeMs >= statSync(source).mtimeMs) return target;
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await exec('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', '-Z', '200', source, '--out', temp], { timeout: 30000 });
    await rename(temp, target);
    return target;
  } catch { return null; } finally { await rm(temp, { force: true }); }
}
