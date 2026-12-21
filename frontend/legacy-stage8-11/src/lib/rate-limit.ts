import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

type RateLimitWindow = `${number} ${"s" | "m" | "h" | "d"}` | `${number}${"s" | "m" | "h" | "d"}`;

export type RateLimitRule = {
  name: string;
  requests: number;
  window: RateLimitWindow;
  identityParts?: readonly string[];
  identityOnly?: boolean;
};

export type RateLimitResult =
  | { status: "allowed" }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "unavailable" };

let redisClient: Redis | undefined;
const limiters = new Map<string, Ratelimit>();
type LocalBucket = { timestamps: number[]; duration: number };
const localBuckets = new Map<string, LocalBucket>();
const MAX_LOCAL_BUCKETS = 10_000;
// This key exists only for this development process. It prevents raw identity
// values (such as email addresses) from being retained as local bucket keys.
const localFingerprintKey = randomBytes(32);

function isLocalDevelopment(): boolean {
  return process.env.NODE_ENV === "development" && process.env.VERCEL !== "1";
}

function trustedClientIp(request: Request): string | null {
  if (process.env.NODE_ENV === "development" && process.env.VERCEL !== "1") {
    return "local-development";
  }
  if (process.env.VERCEL !== "1") return null;

  const candidate = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (!candidate || candidate.includes(",") || isIP(candidate) === 0) return null;
  if (isIP(candidate) === 4) return candidate;

  try {
    return new URL(`http://[${candidate}]/`).hostname;
  } catch {
    return null;
  }
}

function getRedis(): Redis | null {
  if (!process.env.KV_REST_API_URL?.trim() || !process.env.KV_REST_API_TOKEN?.trim()) return null;
  redisClient ??= Redis.fromEnv();
  return redisClient;
}

function fingerprint(value: string, key: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

function windowMilliseconds(window: RateLimitWindow): number {
  const match = /^(\d+)\s*([smhd])$/.exec(window);
  if (!match) throw new Error("Invalid rate-limit window.");
  const amount = Number(match[1]);
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as "s" | "m" | "h" | "d"];
  const duration = amount * unit;
  if (!Number.isSafeInteger(amount) || amount < 1 || !Number.isSafeInteger(duration)) {
    throw new Error("Invalid rate-limit window.");
  }
  return duration;
}

function checkLocalRateLimits(rules: readonly RateLimitRule[]): RateLimitResult {
  const now = Date.now();
  let retryAfterSeconds = 0;

  for (const [key, bucket] of localBuckets) {
    bucket.timestamps = bucket.timestamps.filter((timestamp) => timestamp > now - bucket.duration);
    if (bucket.timestamps.length === 0) localBuckets.delete(key);
  }

  for (const rule of rules) {
    if (!rule.name || !Number.isInteger(rule.requests) || rule.requests < 1) {
      throw new Error("Invalid rate-limit rule.");
    }
    if (rule.identityOnly && !rule.identityParts?.length) throw new Error("Identity-only limits need an identity.");

    const duration = windowMilliseconds(rule.window);
    const identityFingerprint = rule.identityParts?.length
      ? fingerprint(JSON.stringify(rule.identityParts), localFingerprintKey.toString("hex"))
      : null;
    const identifier = rule.identityOnly && identityFingerprint
      ? `identity:${identityFingerprint}`
      : identityFingerprint
        ? `ip:local-development:identity:${identityFingerprint}`
        : "ip:local-development";
    const key = `${rule.name}:${rule.requests}:${rule.window}:${identifier}`;
    let bucket = localBuckets.get(key);
    if (!bucket) {
      if (localBuckets.size >= MAX_LOCAL_BUCKETS) return { status: "unavailable" };
      bucket = { timestamps: [], duration };
    }

    if (bucket.timestamps.length >= rule.requests) {
      const resetAt = bucket.timestamps[0] + duration;
      retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((resetAt - now) / 1_000));
    } else {
      bucket.timestamps.push(now);
    }
    localBuckets.set(key, bucket);
  }

  return retryAfterSeconds > 0
    ? { status: "rate_limited", retryAfterSeconds }
    : { status: "allowed" };
}

function getLimiter(redis: Redis, rule: RateLimitRule): Ratelimit {
  const cacheKey = `${rule.name}:${rule.requests}:${rule.window}`;
  let limiter = limiters.get(cacheKey);
  if (!limiter) {
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(rule.requests, rule.window),
      prefix: `lms-auth:${cacheKey}`,
      analytics: false,
      ephemeralCache: false,
    });
    limiters.set(cacheKey, limiter);
  }
  return limiter;
}

export async function checkRateLimits(request: Request, rules: readonly RateLimitRule[]): Promise<RateLimitResult> {
  try {
    if (rules.length === 0) return { status: "unavailable" };

    if (isLocalDevelopment()) return checkLocalRateLimits(rules);

    const redis = getRedis();
    const ip = trustedClientIp(request);
    const hmacKey = process.env.RATE_LIMIT_HMAC_SECRET?.trim();
    if (!redis || !ip || !hmacKey || Buffer.byteLength(hmacKey, "utf8") < 32) {
      return { status: "unavailable" };
    }

    const results = await Promise.all(rules.map(async (rule) => {
      if (!rule.name || !Number.isInteger(rule.requests) || rule.requests < 1 || !rule.window) {
        throw new Error("Invalid rate-limit rule.");
      }
      if (rule.identityOnly && !rule.identityParts?.length) throw new Error("Identity-only limits need an identity.");

      const ipFingerprint = fingerprint(ip, hmacKey);
      const identityFingerprint = rule.identityParts?.length
        ? fingerprint(JSON.stringify(rule.identityParts), hmacKey)
        : null;
      const identifier = rule.identityOnly && identityFingerprint
        ? `identity:${identityFingerprint}`
        : identityFingerprint
        ? `ip:${ipFingerprint}:identity:${identityFingerprint}`
        : `ip:${ipFingerprint}`;

      return getLimiter(redis, rule).limit(identifier);
    }));

    const blocked = results.filter((result) => !result.success);
    if (blocked.length === 0) return { status: "allowed" };

    const resetAt = Math.max(...blocked.map((result) => result.reset));
    return {
      status: "rate_limited",
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    };
  } catch {
    return { status: "unavailable" };
  }
}
