import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const migrationsDir = new URL("../db/migrations/", import.meta.url);
const migrations = readdirSync(migrationsDir).filter((name) => /^\d{3}_.*\.sql$/.test(name)).sort();
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const login = readFileSync(new URL("../src/app/api/auth/login/route.ts", import.meta.url), "utf8");

test("database migrations 001 through 020 are present in order and represented in the schema snapshot", () => {
  assert.deepEqual(migrations.map((name) => Number(name.slice(0, 3))), Array.from({ length: 20 }, (_, index) => index + 1));
  for (const marker of [
    "Stage 10A organization tenancy foundation (migration 009)",
    "Stage 10D organization registration attribution (migration 010)",
    "Stage 10H active membership session foundation (migration 011)",
    "Stage 10I tenant-safe assignments (migration 012)",
    "Stage 10K tenant-aware progress and XP (migration 013)",
    "Stage 10L tenant-aware quiz attempt storage (migration 014)",
    "Stage 10M tenant-aware projects and mentor reviews (migration 015)",
    "Stage 10N tenant-aware mentor dashboard and notes (migration 016)",
    "Stage 10P tenant-aware messaging (migration 017)",
    "Stage 10Q tenant-aware mentor scheduling (migration 018)",
    "Stage 11B Platform Administrator authorization (migration 019).",
    "Stage 11F student registration approval (migration 020).",
  ]) assert.ok(schema.includes(marker), `Missing schema snapshot marker: ${marker}`);
});

test("deployment example documents required database, rate-limit and custom-origin configuration", () => {
  for (const name of ["DATABASE_URL", "KV_REST_API_URL", "KV_REST_API_TOKEN", "RATE_LIMIT_HMAC_SECRET", "CSRF_ALLOWED_ORIGINS"]) {
    assert.match(envExample, new RegExp("^" + name + "=", "m"));
  }
});

test("documentation and login API do not advertise or implement public first-mentor bootstrap", () => {
  assert.doesNotMatch(readme, /first mentor account|first mentor is created|mentor approves requests/i);
  assert.doesNotMatch(login, /INSERT INTO dataquest\.dq_learners|no mentor account|bootstrap/i);
  assert.match(readme, /registration request at `\/student\/request-access`/);
});
