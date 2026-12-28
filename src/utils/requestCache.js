// src/utils/requestCache.js
/* ==========================================================================
   requestCache — tiny in-memory cache + in-flight de-duplication for GET
   style data, used to prevent duplicate API requests across the CMS.

   What it provides:
   • TTL cache keyed by an arbitrary string (e.g. "orders:2026-01-01:2026-02-01").
   • In-flight sharing: two callers asking for the same key while a request
     is running receive the SAME promise — only one network request is made.
   • invalidate(prefix) so mutations (status updates, product edits) can
     mark related cached results stale.
   • A size cap so long sessions can't grow memory unbounded.

   No dependencies, no persistence — clearing on page reload is intentional.
   ========================================================================== */

const DEFAULT_TTL_MS = 60 * 1000; // 1 minute — fresh enough for admin data
const MAX_ENTRIES = 100;

const cache = new Map(); // key -> { value, expiresAt, storedAt }
const inflight = new Map(); // key -> Promise
let cacheEpoch = 0; // bumped on invalidation so stale in-flight results never repopulate the cache

const now = () => Date.now();

const trim = () => {
  if (cache.size <= MAX_ENTRIES) return;
  // Evict oldest entries first (Map preserves insertion order).
  const excess = cache.size - MAX_ENTRIES;
  let i = 0;
  for (const key of cache.keys()) {
    if (i++ >= excess) break;
    cache.delete(key);
  }
};

/** Read a cached value (returns undefined when missing/expired). */
export const getCached = (key) => {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt && entry.expiresAt < now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
};

/** Store a value with an optional TTL (ms). */
export const setCached = (key, value, ttlMs = DEFAULT_TTL_MS) => {
  cache.delete(key);
  cache.set(key, {
    value,
    storedAt: now(),
    expiresAt: ttlMs > 0 ? now() + ttlMs : 0,
  });
  trim();
};

/** True when a fresh cached value exists for the key. */
export const hasFresh = (key) => getCached(key) !== undefined;

/**
 * Fetch through the cache:
 *  - returns cached data immediately when fresh;
 *  - shares one in-flight request between concurrent callers;
 *  - stores successful results for `ttlMs`.
 *
 * `forceRefresh` bypasses the cache but still de-duplicates concurrent calls.
 */
export const cachedFetch = async (key, fetcher, { ttlMs = DEFAULT_TTL_MS, forceRefresh = false } = {}) => {
  if (!forceRefresh) {
    const cached = getCached(key);
    if (cached !== undefined) return cached;
  }

  const pending = inflight.get(key);
  if (pending) return pending;

  const startEpoch = cacheEpoch;
  const promise = (async () => {
    try {
      const value = await fetcher();
      if (startEpoch === cacheEpoch) {
        setCached(key, value, ttlMs);
      }
      return value;
    } finally {
      if (inflight.get(key) === promise) inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
};

/** Drop cached entries whose key starts with `prefix` (or everything). */
export const invalidateCache = (prefix = "") => {
  cacheEpoch += 1;
  if (!prefix) {
    cache.clear();
    inflight.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
  for (const key of inflight.keys()) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
};

/** Drop one exact key. */
export const invalidateKey = (key) => {
  cacheEpoch += 1;
  cache.delete(key);
  inflight.delete(key);
};

export const cacheKeys = {
  ordersByDate: (from, to) => `ordersByDate:${from}:${to}`,
  salesOrder: (idOrCode) => `salesOrder:${idOrCode}`,
  deliveryAddress: (orderCode) => `deliveryAddress:${orderCode}`,
  ordersLifeCycle: () => `ordersLifeCycle`,
  // Catalog / master data — shared across Products, Dashboard and forms.
  allProducts: () => `catalog:allProducts`,
  brands: () => `catalog:brands`,
  showrooms: () => `catalog:showrooms`,
  categories: () => `catalog:categories`,
  customers: () => `catalog:customers`,
  users: () => `catalog:users`,
  allVariants: () => `catalog:allCtp002Variants`,
  productsWithoutVariants: () => `catalog:productsWithoutVariants`,
};

export { DEFAULT_TTL_MS };
