import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// What the browser may keep. Everything sits behind a login, so it is "private" (no shared caches).
// Hashed build files, screenshots and thumbnails never change under the same address; product images are
// re-addressed with ?v= when replaced; data, pages and the login stay uncached.
export function cachePolicy(urlPath: string) {
  if (urlPath.startsWith('/assets/')) return 'private, max-age=31536000, immutable';
  if (/^\/api\/evidence\/\d+\/image$/.test(urlPath) || urlPath === '/api/reviews/image' || urlPath.startsWith('/thumb/')) return 'private, max-age=2592000, immutable';
  if (urlPath.startsWith('/product-images/') || urlPath.startsWith('/review-product-images/')) return 'private, max-age=604800';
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
