import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const login = readFileSync(new URL("../src/app/api/auth/login/route.ts", import.meta.url), "utf8");
const session = readFileSync(new URL("../src/app/api/auth/session/route.ts", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
const projectScope = readFileSync(new URL("../src/lib/project-scope.ts", import.meta.url), "utf8");
const quizScope = readFileSync(new URL("../src/lib/quiz-scope.ts", import.meta.url), "utf8");
const memberships = readFileSync(new URL("../src/app/api/auth/memberships/route.ts", import.meta.url), "utf8");
const gate = readFileSync(new URL("../src/components/PortalGate.tsx", import.meta.url), "utf8");
const loginPage = readFileSync(new URL("../src/app/login/page.tsx", import.meta.url), "utf8");
const logout = readFileSync(new URL("../src/app/api/auth/logout/route.ts", import.meta.url), "utf8");

test("login selects exactly one active membership in an approved organization under row locks", () => {
  assert.match(login, /WHERE m\.learner_id=\$1 AND m\.status='active' AND o\.status='approved'[\s\S]*FOR SHARE OF m,o/);
  assert.match(login, /memberships\.rows\.length === 1 \? memberships\.rows\[0\] : null/);
  assert.match(login, /active_membership_id\) VALUES\(\$1,\$2,now\(\)\+interval '7 days',\$3\)/);
});

test("zero memberships preserve legacy behavior and multiple memberships require explicit selection", () => {
  assert.match(login, /memberships\.rows\.length === 0 && user\.role !== requestedRole/);
  assert.match(login, /membershipSelectionRequired: memberships\.rows\.length > 1/);
  assert.match(session, /membershipSelectionRequired: !activeMembership && \(membershipInvalid \|\| memberships\.length > 0\)/);
  assert.match(gate, /state === "selecting"/);
  assert.match(gate, /membershipId: selectedId/);
});

test("pending, revoked and suspended memberships are excluded from login and choices", () => {
  assert.match(login, /m\.status='active' AND o\.status='approved'/);
  assert.match(session, /m\.status='active' AND o\.status='approved'/);
  assert.match(memberships, /m\.status = 'active' AND o\.status = 'approved'/);
});

test("session and PortalGate use the active membership role consistently", () => {
  assert.match(session, /role: activeMembership\?\.role \?\? row\.account_role/);
  assert.match(session, /selected_org\.status='approved'/);
  assert.match(gate, /data\.activeMembership\?\.role \?\? data\.user\?\.role/);
  assert.match(gate, /effectiveRole !== role/);
  assert.match(loginPage, /const effectiveRole=data\.user\?\.role/);
  assert.match(loginPage, /effectiveRole==="mentor"\?"\/mentor":"\/"/);
});

test("unknown sessions are resolved before tenant tables and PortalGate redirects unauthenticated users", () => {
  assert.match(session, /BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(session, /FROM dataquest\.dq_auth_sessions s[\s\S]*WHERE s\.token_hash=\$1 AND s\.expires_at>now\(\) AND l\.account_status='active'/);
  assert.ok(session.indexOf("if (!session.rowCount)") < session.indexOf("LEFT JOIN dataquest.dq_organization_memberships selected"));
  assert.match(session, /if \(!session\.rowCount\) \{[\s\S]*user: null, activeMembership: null, memberships: \[\]/);
  assert.match(gate, /if \(response\.ok && !data\.user\)[\s\S]*window\.location\.replace\(loginPath\(role\)\)/);
  assert.match(session, /process\.env\.NODE_ENV === "development"[\s\S]*safeErrorCode\(error\)/);
  assert.doesNotMatch(session, /console\.error\([^\n]*(?:message|connectionString|DATABASE_URL)/i);
});

test("revoked or suspended active context fails closed instead of falling back to legacy scope", () => {
  assert.match(auth, /m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(projectScope, /if \(!context \|\| context\.id !== user\.id \|\| context\.membershipId !== session\.active_membership_id\) return null/);
  assert.match(quizScope, /if \(!context \|\| context\.id !== user\.id \|\| context\.membershipId !== row\.active_membership_id\) return null/);
  assert.match(session, /membershipInvalid = Boolean\(row\.selected_membership_id\) && !activeMembership/);
  assert.match(gate, /Your organization access is no longer active/);
});

test("membership switching remains authenticated, CSRF-protected, session-scoped and status-checked", () => {
  const post = memberships.slice(memberships.indexOf("export async function POST"));
  assert.ok(post.indexOf("isTrustedOrigin") < post.indexOf("readJsonObject"));
  assert.match(post, /FOR UPDATE OF s/);
  assert.match(post, /m\.id = \$1 AND m\.learner_id = \$2/);
  assert.match(post, /m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(post, /SET active_membership_id = \$1[\s\S]*WHERE token_hash = \$2 AND learner_id = \$3/);
});

test("legacy accounts with no membership keep their global role; logout revokes the database session", () => {
  assert.match(session, /role: activeMembership\?\.role \?\? row\.account_role/);
  assert.match(login, /const effectiveRole = selectedMembership\?\.role \?\? user\.role/);
  assert.match(logout, /DELETE FROM dataquest\.dq_auth_sessions WHERE token_hash=\$1/);
  assert.match(auth, /s\.expires_at>now\(\)/);
});

test("login Origin, rate limits and bounded body checks remain ahead of credential processing", () => {
  assert.ok(login.indexOf("isTrustedOrigin") < login.indexOf("checkRateLimits"));
  assert.match(login, /readJsonObject\(req, 4 \* 1024\)/);
  assert.match(login, /login-ip/);
  assert.match(login, /login-email-ip/);
  assert.match(login, /httpOnly: true[\s\S]*sameSite: "lax"[\s\S]*maxAge: 60 \* 60 \* 24 \* 7/);
});
