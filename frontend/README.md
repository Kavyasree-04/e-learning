# DataQuest LMS

Private, single-company learning portal. The Next.js application serves student and mentor interfaces and authenticated API routes; PostgreSQL stores accounts, learning data, and tenant records. The portal includes course lessons, progress and verified XP, server-graded quizzes, project submissions and mentor reviews, reports, messaging, and mentor scheduling.

## Prerequisites

- Node.js (current supported LTS) and pnpm.
- PostgreSQL for local or deployed use.
- Upstash Redis for distributed, fail-closed authentication rate limiting.
- Optional: Resend email service for password-reset delivery.

## Install and run locally

1. From `frontend/`, create `.env.local` using the variable names in the Configuration section. Keep it local; no `.env*` files are included in the handover archive.
2. Install dependencies with `pnpm install`.
3. Initialize a new database with `db/schema.sql`, **or** upgrade an existing database by applying each unapplied migration in `db/migrations/` exactly once, in numeric order from `001` through `020`. Do not run the schema snapshot and migration series against the same database.
4. Start the development server with `pnpm dev` and open `http://localhost:3000`.

## Configuration

Set values in the local environment or deployment secret manager. This list names variables only; do not put secret values in source or handover documents.

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | Server-only PostgreSQL connection string. |
| `KV_REST_API_URL` | Upstash Redis REST endpoint for distributed rate limits. |
| `KV_REST_API_TOKEN` | Server-only Upstash Redis credential. |
| `RATE_LIMIT_HMAC_SECRET` | Server-only random secret of at least 32 bytes for rate-limit identity fingerprints. |
| `CSRF_ALLOWED_ORIGINS` | Comma-separated trusted HTTPS origins for state-changing requests on custom domains. |
| `RESEND_API_KEY` | Optional Resend credential for reset email. |
| `MAIL_FROM` | Optional sender address verified with Resend. |
| `NEXT_PUBLIC_APP_URL` | Optional deployed origin used to construct reset links. |

Rate-limited authentication routes fail closed when required rate-limit configuration is unavailable. Configure deployment values in the hosting provider, never in committed files. The handover archive contains variable names only, not environment files or values.

## Checks

Run from `frontend/`:

```powershell
node --test tests/*.test.mjs
pnpm exec tsc --noEmit
pnpm build
```

The tests include static and helper-level security checks. They do not replace PostgreSQL integration or deployed-browser testing. `pnpm start` runs a previously built production app.

## Database and deployment handover

- Sir is responsible for production database setup, reviewing and applying migrations, configuring deployment secrets, and deploying the app.
- For an existing database, inspect its applied migration history and apply only missing migrations `001`–`020` in order. Do not run migrations during ordinary app startup.
- For a new database, use `db/schema.sql` once instead of separately replaying migrations. Confirm the schema snapshot corresponds to the intended migration state before production use.
- The production hosting project should use `frontend/` as its application root. Keep `DATABASE_URL` and all service credentials server-only.
- Back up the database before migration and verify migrations and application behavior in a staging environment first. No database migration or deployment is performed by this source handover.

## Account and organization provisioning

- Students may submit a registration request at `/student/request-access`. New accounts remain pending and cannot sign in until an active Platform Administrator approves them.
- Approval is available at `/admin` only to an account with an active database grant from migration 019. Approval activates that student in the single approved company organization in the same transaction. No administrator grant is created by registration or approval code.
- Email verification is stored separately from administrator approval. Email verification delivery and confirmation are not implemented; approval does not require a verified email.
- Organization registration can create pending registration records, but organization approval, domain-ownership verification endpoints, and general membership management are not implemented. Only the student registration approval path can activate the approved learner in the single approved company organization. Existing accounts and data are not automatically attached to an organization.
- Password reset uses the provided email and a matching stored phone number, then sends a single-use, 30-minute link if Resend configuration is present. It does not verify phone ownership by SMS.

## Source layout

- `src/app/`: Next.js pages and API routes.
- `src/components/`: student/mentor dashboard panels and feature interfaces.
- `src/lib/`: authentication, request security, database scope, reporting, quiz, project, and scheduling helpers.
- `src/data/course.json`: course-day content.
- `db/schema.sql`: fresh-database schema snapshot.
- `db/migrations/`: numbered additive migrations `001`–`020`.
- `tests/`: focused Stage 8–11 security and behavior checks.

The course PDFs in this folder are source/reference materials. Do not include local environment files, credentials, database exports, `node_modules`, `.next`, build output, or local server logs in the handover archive.
