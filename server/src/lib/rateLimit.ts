/**
 * Small in-memory rate limiter (one server instance is enough for a single shop).
 * hit("order:ip:1.2.3.4", 10, 10 * 60_000) -> false once there were 10 hits in the last 10 minutes.
 */
const hits = new Map<string, number[]>();

export function hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}

export const resetRateLimits = () => hits.clear();
