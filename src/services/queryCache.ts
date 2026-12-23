interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
let cacheVersion = 0;

export function stableQueryKey(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableQueryKey).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableQueryKey(record[key])}`).join(',')}}`;
}

export async function cachedQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 30_000
): Promise<T> {
  const now = Date.now();
  const cached = cache.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const version = cacheVersion;
  const promise = fetcher()
    .then((value) => {
      if (version === cacheVersion) {
        cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      }
      if (inflight.get(key) === promise) inflight.delete(key);
      return value;
    })
    .catch((err) => {
      if (inflight.get(key) === promise) inflight.delete(key);
      throw err;
    });
  inflight.set(key, promise);
  return promise;
}

export function invalidateQueryCache(prefix?: string): void {
  cacheVersion += 1;
  if (!prefix) {
    cache.clear();
    inflight.clear();
    return;
  }
  for (const key of Array.from(cache.keys())) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
  for (const key of Array.from(inflight.keys())) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
}
