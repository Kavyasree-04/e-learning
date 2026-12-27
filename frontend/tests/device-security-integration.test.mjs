import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const auth = read("src/lib/auth.ts");
const login = read("src/app/api/auth/login/route.ts");
const logout = read("src/app/api/auth/logout/route.ts");
const session = read("src/app/api/auth/session/route.ts");
const devicesApi = read("src/app/api/mentor/devices/route.ts");
const devicesPanel = read("src/components/MentorDevicesPanel.tsx");
const portalGate = read("src/components/PortalGate.tsx");
const mentorApi = read("src/app/api/mentor/route.ts");
const progressApi = read("src/app/api/progress/route.ts");
const quizApi = read("src/app/api/quiz/route.ts");
const homePage = read("src/app/page.tsx");
const dayPage = read("src/app/day/[day]/page.tsx");
const mentorPage = read("src/app/mentor/page.tsx");
const studentDashboard = read("src/components/StudentDashboard.tsx");
const dayWorkspace = read("src/components/DayWorkspace.tsx");
const profileApi = read("src/app/api/profile/route.ts");
const profilePage = read("src/app/profile/page.tsx");
const reportsPanel = read("src/components/ReportsPanel.tsx");
const reportsApi = read("src/app/api/reports/route.ts");
const db = read("src/lib/db.ts");

test("auth.ts separates role cookies, validates active status, preserves NULL devices, and fails closed on ambiguity", () => {
  assert.match(auth, /STUDENT_SESSION_COOKIE = "elearn_student_session"/);
  assert.match(auth, /MENTOR_SESSION_COOKIE = "elearn_mentor_session"/);
  assert.match(auth, /DEVICE_COOKIE = "elearn_device"/);
  assert.match(auth, /export async function currentUser\(\s*expectedRole: "student" \| "mentor"/);
  assert.match(auth, /AND l\.role = \$2/);
  assert.match(auth, /AND l\.account_status = 'active'/);
  assert.match(auth, /LEFT JOIN dataquest\.dq_trusted_devices d/);
  assert.match(auth, /s\.device_id IS NULL\s+OR \(d\.id IS NOT NULL AND d\.revoked_at IS NULL\)/);
  assert.match(auth, /export async function resolveOptionalRoleUser/);
  assert.match(auth, /return student\.id === mentor\.id[\s\S]*status: "ambiguous"/);
});

test("login preserves production hardening, locks student device row, enforces 2-device cap, keeps mentors unrestricted", () => {
  assert.match(login, /const jsonError = \(error: string, status: number\)/);
  assert.match(login, /Cache-Control": "private, no-store"/);
  assert.match(login, /process\.env\.DATABASE_URL\?\.trim\(\)/);
  assert.match(login, /if \(user\.role === "student"\)/);
  assert.match(login, /FROM dataquest\.dq_trusted_devices[\s\S]*revoked_at IS NULL[\s\S]*FOR UPDATE/);
  assert.match(login, /activeDevices\.rowCount >= 2[\s\S]*ROLLBACK[\s\S]*inTransaction = false[\s\S]*403/);
  assert.match(login, /user\.role === "mentor"\s*\?\s*MENTOR_SESSION_COOKIE\s*:\s*STUDENT_SESSION_COOKIE/);
  assert.match(login, /response\.cookies\.set\(DEVICE_COOKIE, newDeviceToken/);
  assert.match(login, /secure: process\.env\.NODE_ENV === "production"/);
  assert.match(login, /httpOnly: true/);
  assert.match(login, /sameSite: "lax"/);
});

test("logout and session require single valid role and preserve DEVICE_COOKIE", () => {
  assert.match(logout, /searchParams\.getAll\("role"\)/);
  assert.match(logout, /AND l\.role = \$2/);
  assert.doesNotMatch(logout, /DEVICE_COOKIE/);
  assert.match(logout, /if \(!roleCookieToken && legacyCookieToken\)/);
  assert.match(session, /searchParams\.getAll\("role"\)/);
  assert.match(session, /await currentUser\(role\)/);
});

test("mentor device revocation enforces role isolation, row locking, scoped session deletion, and unacknowledged audit events", () => {
  assert.match(devicesApi, /currentUser\("mentor"\)/);
  assert.match(devicesApi, /target\.learner_role !== "student"/);
  assert.match(devicesApi, /target\.learner_id === auth\.mentor\.id/);
  assert.match(devicesApi, /FOR UPDATE OF d/);
  assert.match(devicesApi, /DELETE FROM dataquest\.dq_auth_sessions[\s\S]*WHERE device_id = \$1[\s\S]*AND learner_id = \$2/);
  assert.match(devicesApi, /'device_revoked_by_operator', 'warning', \$2, \$3::jsonb, NULL, NULL/);
  assert.match(devicesPanel, /revokingRef = useRef\(false\)/);
  assert.match(devicesPanel, /AbortController/);
  assert.match(devicesPanel, /res\.status === 409/);
});

test("protected routes, PortalGate, SSR pages, and dashboards use explicit role scoping", () => {
  assert.match(portalGate, /\/api\/auth\/session\?role=\$\{role\}/);
  assert.match(portalGate, /response\.status === 503/);
  assert.equal((mentorApi.match(/currentUser\("mentor"\)/g) ?? []).length, 2);
  assert.equal((progressApi.match(/currentUser\("student"\)/g) ?? []).length, 2);
  assert.equal((quizApi.match(/currentUser\("student"\)/g) ?? []).length, 2);
  assert.match(homePage, /export const dynamic = "force-dynamic"/);
  assert.match(homePage, /currentUser\("student"\)/);
  assert.match(homePage, /redirect\("\/student\/login"\)/);
  assert.match(dayPage, /currentUser\("student"\)/);
  assert.match(dayPage, /redirect\("\/student\/login"\)/);
  assert.ok(dayPage.indexOf('currentUser("student")') < dayPage.indexOf("getCourseDay(n)"));
  assert.match(mentorPage, /\/api\/auth\/session\?role=mentor/);
  assert.match(mentorPage, /\/api\/auth\/logout\?role=mentor/);
  assert.match(mentorPage, /href="\/profile\?role=mentor"/);
  assert.match(mentorPage, /<MentorDevicesPanel/);
  assert.match(mentorPage, /<ReportsPanel role="mentor"/);
  assert.match(studentDashboard, /\/api\/auth\/session\?role=student/);
  assert.match(studentDashboard, /\/api\/auth\/logout\?role=student/);
  assert.match(studentDashboard, /href="\/profile\?role=student"/);
  assert.match(studentDashboard, /<ReportsPanel role="student"/);
  assert.match(dayWorkspace, /\/api\/auth\/session\?role=student/);
  assert.match(dayWorkspace, /\/api\/auth\/logout\?role=student/);
});

test("profile and reports preserve CSRF, validation, parseReportRange, and fail closed on 409 ambiguity", () => {
  assert.match(profileApi, /isTrustedOrigin/);
  assert.match(profileApi, /resolveOptionalRoleUser/);
  assert.match(profileApi, /status: 409/);
  assert.match(profilePage, /response\.status === 409/);
  assert.match(profilePage, /href="\/profile\?role=student"/);
  assert.match(profilePage, /href="\/profile\?role=mentor"/);
  assert.match(reportsPanel, /new URLSearchParams\(\{ from: start, to: end, role \}\)/);
  assert.match(reportsApi, /resolveOptionalRoleUser/);
  assert.match(reportsApi, /status: 409/);
  assert.match(reportsApi, /rangeParams\.delete\("role"\)/);
  assert.match(reportsApi, /parseReportRange\(rangeParams\)/);
  assert.match(db, /rejectUnauthorized: true/);
});
