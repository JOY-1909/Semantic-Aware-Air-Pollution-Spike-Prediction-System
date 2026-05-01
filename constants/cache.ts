import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Tiny offline cache wrapper. Every successful response is stored under a key
 * (typically the URL) with a timestamp; if a later network call fails, the UI
 * can pull the most recent cached value and show "last updated X min ago".
 */

const PREFIX = 'aq_cache_v1::';
const MAX_AGE_HOURS = 24;

export type CachedEntry<T> = {
  data: T;
  ts: number; // epoch ms
};

export async function cacheSet<T>(key: string, data: T): Promise<void> {
  try {
    const entry: CachedEntry<T> = { data, ts: Date.now() };
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(entry));
  } catch {
    // best-effort
  }
}

export async function cacheGet<T>(key: string): Promise<CachedEntry<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const entry: CachedEntry<T> = JSON.parse(raw);
    const ageHours = (Date.now() - entry.ts) / (1000 * 60 * 60);
    if (ageHours > MAX_AGE_HOURS) return null;
    return entry;
  } catch {
    return null;
  }
}

/**
 * Fetch with cache fallback. Returns:
 *   - { data, fromCache: false, ts } on success (also writes cache)
 *   - { data, fromCache: true, ts }  on failure if a cached value exists
 *   - null if both network and cache failed
 */
export async function cachedFetch<T>(
  url: string,
  options?: RequestInit & { cacheKey?: string },
): Promise<{ data: T; fromCache: boolean; ts: number } | null> {
  const key = options?.cacheKey || url;
  try {
    const r = await fetch(url, options);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = (await r.json()) as T;
    const ts = Date.now();
    await cacheSet(key, data);
    return { data, fromCache: false, ts };
  } catch {
    const cached = await cacheGet<T>(key);
    if (!cached) return null;
    return { data: cached.data, fromCache: true, ts: cached.ts };
  }
}

export function freshnessLabel(ts: number): string {
  const ms = Date.now() - ts;
  const min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min === 1) return '1 min ago';
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  return hr === 1 ? '1 hr ago' : `${hr} hr ago`;
}
