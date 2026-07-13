// ---------------------------------------------------------------------------
// Distributed sliding-window rate limiter.
//
// Serverless functions share no memory across instances, so real limits need
// shared state: Upstash Redis over REST (UPSTASH_REDIS_REST_URL/_TOKEN). The
// window is a sorted set of request timestamps per key — evict entries older
// than the window, count what's left, admit if under the limit. All four
// commands go in one pipelined round trip.
//
// Without Upstash configured this falls back to an in-memory window: correct
// per-instance, which is fine for local dev and better than nothing in prod
// (each warm instance enforces the limit independently). The fallback logs
// once in production so a misconfigured deploy is visible.
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

interface RateLimitArgs {
  key: string; // e.g. "run:{userId}"
  limit: number; // max requests per window
  windowMs: number;
}

// --- Upstash REST backend ----------------------------------------------------

async function upstashCheck(
  { key, limit, windowMs }: RateLimitArgs,
  url: string,
  token: string
): Promise<RateLimitResult> {
  const now = Date.now();
  const member = `${now}:${Math.random().toString(36).slice(2, 10)}`;
  const redisKey = `rl:${key}`;
  // Optimistically record, then count: under concurrency this can only
  // over-count (fail closed), never admit past the limit.
  const commands = [
    ["ZREMRANGEBYSCORE", redisKey, "0", String(now - windowMs)],
    ["ZADD", redisKey, String(now), member],
    ["ZCARD", redisKey],
    ["PEXPIRE", redisKey, String(windowMs)],
  ];
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Upstash ${res.status}`);
  const results = (await res.json()) as { result: unknown }[];
  const count = Number(results[2]?.result ?? 0);

  if (count > limit) {
    // Roll back our own entry so a rejected request doesn't consume quota.
    await fetch(`${url}/zrem/${encodeURIComponent(redisKey)}/${encodeURIComponent(member)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(windowMs / 1000) };
  }
  return { allowed: true, remaining: limit - count, retryAfterSec: 0 };
}

// --- In-memory fallback -------------------------------------------------------

const memoryWindows = new Map<string, number[]>();
let warnedFallback = false;

function memoryCheck({ key, limit, windowMs }: RateLimitArgs): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const prev = (memoryWindows.get(key) ?? []).filter((t) => t > cutoff);
  if (prev.length >= limit) {
    memoryWindows.set(key, prev);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.ceil((prev[0] + windowMs - now) / 1000),
    };
  }
  prev.push(now);
  memoryWindows.set(key, prev);
  // Opportunistic GC so abandoned keys don't accumulate forever.
  if (memoryWindows.size > 10_000) {
    for (const [k, v] of memoryWindows) if (v.every((t) => t <= cutoff)) memoryWindows.delete(k);
  }
  return { allowed: true, remaining: limit - prev.length, retryAfterSec: 0 };
}

// --- Public API ----------------------------------------------------------------

export async function checkRateLimit(args: RateLimitArgs): Promise<RateLimitResult> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    try {
      return await upstashCheck(args, url, token);
    } catch {
      // Redis down: fail open to the per-instance window rather than
      // hard-failing every user action on a rate-limiter outage.
      return memoryCheck(args);
    }
  }
  if (process.env.NODE_ENV === "production" && !warnedFallback) {
    warnedFallback = true;
    console.warn("[rate-limit] UPSTASH_REDIS_REST_URL not set — falling back to per-instance limits");
  }
  return memoryCheck(args);
}
