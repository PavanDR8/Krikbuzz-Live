/** In-memory sliding-window limiter: `limit` hits per `windowMs` per key. (Use Redis when running >1 instance.) */
export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return {
    /** @returns {{allowed:boolean, retryAfterMs:number}} */
    take(key) {
      const t = now();
      const recent = (hits.get(key) || []).filter((ts) => t - ts < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { allowed: false, retryAfterMs: windowMs - (t - recent[0]) };
      }
      recent.push(t);
      hits.set(key, recent);
      return { allowed: true, retryAfterMs: 0 };
    },
    sweep() { const t = now(); for (const [k, v] of hits) { const r = v.filter((ts) => t - ts < windowMs); r.length ? hits.set(k, r) : hits.delete(k); } },
  };
}
