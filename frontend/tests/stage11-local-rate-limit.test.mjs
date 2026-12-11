import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const limiter = readFileSync(new URL("../src/lib/rate-limit.ts", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("the in-memory limiter is guarded to local non-Vercel development only", () => {
  assert.match(limiter, /function isLocalDevelopment\(\): boolean \{\s*return process\.env\.NODE_ENV === "development" && process\.env\.VERCEL !== "1";/);
  assert.match(limiter, /if \(isLocalDevelopment\(\)\) return checkLocalRateLimits\(rules\);/);
  assert.ok(limiter.indexOf("if (isLocalDevelopment())") < limiter.indexOf("const redis = getRedis();"));
  assert.match(limiter, /const redis = getRedis\(\);[\s\S]*if \(!redis \|\| !ip \|\| !hmacKey \|\| Buffer\.byteLength\(hmacKey, "utf8"\) < 32\) \{\s*return \{ status: "unavailable" \};/);
});

test("development limiter preserves each rule's identity and sliding-window limit", () => {
  assert.match(limiter, /identityOnly && identityFingerprint[\s\S]*identity:\$\{identityFingerprint\}/);
  assert.match(limiter, /ip:local-development:identity:\$\{identityFingerprint\}/);
  assert.match(limiter, /bucket\.timestamps = bucket\.timestamps\.filter\(\(timestamp\) => timestamp > now - bucket\.duration\);/);
  assert.match(limiter, /bucket\.timestamps\.length >= rule\.requests/);
  assert.match(limiter, /bucket\.timestamps\.push\(now\)/);
  assert.match(limiter, /randomBytes\(32\)/);
  assert.match(limiter, /const MAX_LOCAL_BUCKETS = 10_000/);
  assert.match(limiter, /if \(localBuckets\.size >= MAX_LOCAL_BUCKETS\) return \{ status: "unavailable" \};/);
});

test("the normal development command binds Next.js to loopback", () => {
  assert.equal(packageJson.scripts.dev, "next dev --hostname 127.0.0.1");
});
