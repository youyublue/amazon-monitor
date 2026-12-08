interface CacheEntry {
  data: unknown;
  etag: string | null;
  fetchedAt: number;
}

const maxEntries = 80;
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

function touch(url: string, entry: CacheEntry) {
  cache.delete(url);
  cache.set(url, entry);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function getCached<T>(url: string): T | undefined {
  const hit = cache.get(url);
  if (!hit) return undefined;
  touch(url, hit);
  return hit.data as T;
}

export function setCached<T>(url: string, data: T, etag?: string | null) {
  const existing = cache.get(url);
  touch(url, { data, etag: etag === undefined ? (existing?.etag ?? null) : etag, fetchedAt: Date.now() });
}

export function invalidateCache(prefix?: string) {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function clearApiCache() {
  cache.clear();
  inFlight.clear();
}

export interface FetchCachedOptions {
  signal?: AbortSignal;
  fallbackError?: string;
  force?: boolean;
}

export async function fetchCached<T>(url: string, options: FetchCachedOptions = {}): Promise<T> {
  const { signal, fallbackError = '请求失败，请重试', force = false } = options;
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const existingFlight = !force ? inFlight.get(url) : undefined;
  if (existingFlight) {
    if (!signal) return existingFlight as Promise<T>;
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      existingFlight.then(
        value => { signal.removeEventListener('abort', onAbort); resolve(value as T); },
        error => { signal.removeEventListener('abort', onAbort); reject(error); },
      );
    });
  }
  const cached = cache.get(url);
  const headers: Record<string, string> = {};
  if (cached?.etag) headers['If-None-Match'] = cached.etag;
  const run = (async (): Promise<T> => {
    const response = await fetch(url, { headers });
    if (response.status === 304 && cached) {
      touch(url, { ...cached, fetchedAt: Date.now() });
      return cached.data as T;
    }
    const result = await response.json().catch(() => null);
    if (response.status === 401 && result?.login) {
      clearApiCache();
      location.href = '/login';
      throw new Error(result.error || '登录已失效，请重新登录');
    }
    if (!response.ok || result === null) {
      throw new Error(result?.error || fallbackError);
    }
    touch(url, { data: result, etag: response.headers.get('etag'), fetchedAt: Date.now() });
    return result as T;
  })();
  inFlight.set(url, run);
  run.finally(() => {
    if (inFlight.get(url) === run) inFlight.delete(url);
  });
  if (!signal) return run;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    run.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value); },
      error => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

export function prefetchCached(url: string, minAgeMs = 15_000) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.fetchedAt < minAgeMs) return;
  if (inFlight.has(url)) return;
  void fetchCached(url).catch(() => {});
}
