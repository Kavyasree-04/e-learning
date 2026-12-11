import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const api = readFileSync(new URL("../src/app/api/auth/login/route.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/login/page.tsx", import.meta.url), "utf8");

test("database connection acquisition is inside the guarded login try/finally", () => {
  const connect = api.indexOf("client = await pool.connect()");
  const tryStart = api.indexOf("try {", api.indexOf("let client:"));
  assert.ok(tryStart >= 0 && connect > tryStart);
  assert.match(api, /catch \{[\s\S]*if \(client\) await client\.query\("ROLLBACK"\)\.catch\(\(\) => \{\}\);[\s\S]*status: 503/);
  assert.match(api, /finally \{\s*client\?\.release\(\);/);
  assert.match(api, /isTrustedOrigin/);
  assert.match(api, /checkRateLimits/);
  assert.match(api, /await client\.query\("BEGIN"\)/);
  assert.match(api, /await client\.query\("COMMIT"\)/);
});

test("login form handles empty or invalid response bodies and blocks duplicate submits", () => {
  assert.match(page, /await response\.text\(\)/);
  assert.match(page, /JSON\.parse\(text\)/);
  assert.match(page, /Sign-in is temporarily unavailable\. Please try again\./);
  assert.match(page, /catch\{setMessage\("Sign-in is temporarily unavailable/);
  assert.match(page, /if\(submitting\)return/);
  assert.match(page, /finally\{setSubmitting\(false\)\}/);
  assert.match(page, /disabled=\{submitting\}/);
  assert.match(page, /JSON\.stringify\(\{email,password,role\}\)/);
});
