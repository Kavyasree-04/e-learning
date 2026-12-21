# E-Learning Platform

Full-stack e-learning portal built as one Next.js application. The student and mentor interfaces, server-side API routes, and database access are in this project, so Vercel hosts the frontend and backend together. PostgreSQL is provided by Neon.

## Run locally

1. Install Node.js and pnpm.
2. Copy `.env.example` to `.env.local` and fill in the values.
3. Run [`db/schema.sql`](db/schema.sql) in the Neon SQL Editor.
4. Run `pnpm install` and `pnpm dev`, then open `http://localhost:3000`.

## Deploy to Vercel with Neon

1. Push the repository to a Git provider and import it in Vercel. In the Vercel project settings, set **Root Directory** to `frontend`. That folder contains `package.json` and `pnpm-lock.yaml`; Vercel detects Next.js automatically. The build command is `pnpm build`.
2. Create a Neon project and copy its pooled PostgreSQL connection string. In Vercel, open **Project Settings → Environment Variables** and add `DATABASE_URL`. Select each environment where you deploy (Production, Preview, and Development as needed). Keep it server-only; never name it `NEXT_PUBLIC_DATABASE_URL`.
3. Open Neon’s SQL Editor and run [`db/schema.sql`](db/schema.sql) once against the database used by the app.
4. Add the email variables below if you want password reset links to be delivered. Redeploy after changing environment variables.
5. Open the deployed site at `/mentor/login` to create the first mentor account. Enter the mentor email, phone number, and a strong password (at least 12 characters). The first mentor is created only while the database has no mentor account. The display name is derived from the part of the email before `@`.
6. Students use `/student/login`. New students submit their details at `/student/request-access`; the mentor approves requests in the mentor portal.

### Vercel environment variables

| Key | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon PostgreSQL connection string (pooled URL recommended) |
| `RESEND_API_KEY` | For password reset email | Resend API key |
| `MAIL_FROM` | For password reset email | Sender address on a domain verified with Resend |
| `NEXT_PUBLIC_APP_URL` | For password reset email | Deployed site origin, such as `https://your-domain.com` |

Do not commit `.env.local` or paste database credentials into source files. `.gitignore` excludes local environment files, and `.vercelignore` excludes them from CLI uploads.

## Authentication and data

- Login uses separate student and mentor roles, password hashes, and secure HTTP-only sessions.
- Only the first mentor can bootstrap an account through `/mentor/login`; later mentor accounts require an existing account.
- Student access requests are stored as pending until a mentor approves them.
- Password reset requires the supplied phone number to match the account and sends a single-use, 30-minute link to its email address. The current phone check is a database match; it does not send an SMS code.
- Progress and mentor endpoints require an authenticated session and enforce the user's role.

The course content is in [`src/data/course.json`](src/data/course.json), based on the supplied course playbook. Database schema changes belong in `db/schema.sql` and should be applied in Neon before deploying code that depends on them.
