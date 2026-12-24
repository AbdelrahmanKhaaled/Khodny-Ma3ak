/**
 * Rate-limit counter stores. Both implement hit(key, windowMs) -> { count, ttlMs }.
 * The Valkey store is atomic (one Lua script) and shared by every API instance.
 */
const SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local t = redis.call('PTTL', KEYS[1])
if t < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); t = tonumber(ARGV[1]) end
return { c, t }
`;

/** getClient may return the client or a promise of it (use valkey.ready('cache') so first use waits for the connection). */
export function createValkeyRateLimitStore(getClient) {
  return {
    kind: 'valkey',
    async hit(key, windowMs) {
      const reply = await (await getClient()).eval(SCRIPT, 1, key, String(windowMs));
      return { count: Number(reply[0]), ttlMs: Number(reply[1]) };
    },
  };
}

/** Development/test only. Not shared between processes; rejected in production by env validation. */
export function createMemoryRateLimitStore() {
  const buckets = new Map();
  return {
    kind: 'memory',
    async hit(key, windowMs) {
      const now = Date.now();
      let b = buckets.get(key);
      if (!b || b.resetAt <= now) {
        b = { count: 0, resetAt: now + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
      }
      return { count: b.count, ttlMs: b.resetAt - now };
    },
  };
}
