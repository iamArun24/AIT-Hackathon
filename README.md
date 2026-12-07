# CampusFlow

**One Campus. Every Permission. Completely Connected.**

A connected college leave and academic outpass platform built with Next.js App Router, React, strict TypeScript, Tailwind CSS, Radix accessible dialogs, Lucide, React Hook Form, Zod, Recharts and Supabase Auth/PostgreSQL. The UI never invents requests, approvals or movement counts. Without backend credentials it displays an explicit setup workspace.

## What is implemented

- Five authenticated role workspaces, multiple authorized roles and explicit role switching.
- Password sign-in/recovery/reset, cookie sessions, verified profiles and disabled-account checks.
- Hostel leave and academic outpass forms; transactional policy matching, overlap checks, restricted dates, duration limits, verified approver resolution and idempotency.
- Versioned structured policies with sequential and parallel approval groups. All required decisions must succeed before exactly one pass is issued.
- Student timelines, pending withdrawal, notifications and scoped request search/pagination.
- Extensions re-evaluated against the policy for the new total duration, with their own staged approvals and snapshot.
- Private supporting documents (PDF/PNG/JPEG, content-sniffed, signed-URL downloads) on pending requests.
- Timetable import with class-conflict display for approvers.
- Short-lived single-use opaque QR credentials, SHA-256 hash storage, server verification, camera scanning/manual entry, identity confirmation and gate-scoped exit/return transactions.
- Verified outside/overdue lists, late returns even after revocation, replay/duplicate prevention and authoritative database timestamps.
- Admin web invitations, profile/role/scope/assignment management, reassignment of open approval/extension steps, campus directory, policy builder, settings, configuration health check, aggregate charts, CSV export and append-only audit viewer.
- Server-side search and pagination for every operational list (people, assignments, audit, gate events, outside/overdue, extensions, notifications, passes).
- Guard identity lookup by roll number or name (informational; movement still needs a fresh QR).
- Optional workflow email through Resend, delivered by the protected scheduler.
- Realtime refresh hints plus 30-second visible-tab polling, install metadata and responsive navigation.
- Development-only fictional Auth users and persisted workflow fixtures; unit, embedded PostgreSQL and browser test suites.

## Local setup

Use Node.js 22.19+ (or a compatible supported LTS), npm and a Supabase project. A local Supabase stack additionally requires its CLI and Docker.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_APP_URL`. The first two are public project configuration; neither is an administrative credential. Never use a service-role key as the publishable key.

Apply **all SQL migrations in filename order** from `supabase/migrations` using Supabase SQL Editor, or:

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

For a Docker-backed local Supabase project, use `supabase start` then `supabase db reset`. The local auth config disables public sign-up. Disable sign-up in a hosted project's Auth settings too. Configure the site URL and `/auth/callback` redirect allowlist. See [DEPLOYMENT.md](DEPLOYMENT.md).

```powershell
npm run dev
```

Open [CampusFlow locally](http://localhost:3000). The build/dev scripts explicitly use Webpack because Turbopack compiler subprocesses failed on the development Windows host. `.npmrc` sets `legacy-peer-deps=true` to avoid an npm 10 peer resolver crash; the lockfile records the installed versions. All chart peers used at runtime are declared.

## Provisioning demo accounts

Use an isolated development Supabase project. In `.env.local`, set a server-only `SUPABASE_SERVICE_ROLE_KEY`, `ALLOW_DEMO_SEED=true` and a **password of your own choosing with at least 12 characters** in `DEMO_PASSWORD`. Do not commit this file. The script refuses `NODE_ENV=production` and requires explicit demo opt-in.

```powershell
npm run seed
```

| Email at `demo.campusflow.test` | Role / persisted fixture                                             |
| ------------------------------- | -------------------------------------------------------------------- |
| `aarav@demo.campusflow.test`    | Hostel student; pending faculty                                      |
| `isha@demo.campusflow.test`     | Day scholar; faculty-only route                                      |
| `neha@demo.campusflow.test`     | Pending warden                                                       |
| `rohan@demo.campusflow.test`    | Approved, issued pass, not exited                                    |
| `meera@demo.campusflow.test`    | Guard-confirmed outside                                              |
| `dev@demo.campusflow.test`      | Guard-confirmed exit and return                                      |
| `anaya@demo.campusflow.test`    | Guard-confirmed outside, explicitly audited historical demo deadline |
| `kabir@demo.campusflow.test`    | Rejected at second stage                                             |
| `zoya@demo.campusflow.test`     | Emergency awaiting assigned warden                                   |
| `vihaan@demo.campusflow.test`   | Outside, pending extension                                           |
| `faculty@demo.campusflow.test`  | Assigned faculty                                                     |
| `warden@demo.campusflow.test`   | Hostel-scoped warden                                                 |
| `guard@demo.campusflow.test`    | Gate-scoped guard                                                    |
| `admin@demo.campusflow.test`    | Institution administrator                                            |

All accounts use the password **you supplied**. The script does not print passwords. Reruns retain prior requests and update demo account passwords; treat this as privileged development tooling. Fictional email addresses do not receive recovery mail. Supply a real controlled email for email-delivery testing.

For real account provisioning, create/invite the user in Supabase Auth, then create the verified `profiles` record and `user_roles` assignment using a trusted administrator/server process. Bootstrap one institution-scoped admin this way. After that, invite everyone else from Admin → Campus people → Invite person (requires `SUPABASE_SERVICE_ROLE_KEY` on the server and the Auth email templates described in [DEPLOYMENT.md](DEPLOYMENT.md)).

## Test and build

```powershell
npm run typecheck
npm test
npm run test:db
npm run build
npm run test:e2e
```

See [TESTING.md](TESTING.md) for exact verification results and live-test configuration. The embedded database test applies the same SQL files to PostgreSQL through PGlite, creating a minimal Supabase-compatible Auth identity shim. It does not replace the application's Supabase backend.

## Demonstration

Sign in as Aarav and create an academic outpass in a non-overlapping time window. Approve the assigned stage as Faculty, then as Warden. Open the student's Digital gatepasses and generate a QR. As Guard, select North Gate, scan or enter the credential, verify the physical campus ID, and confirm exit. The warden's outside list reflects that event. Generate a **fresh** student QR for return and confirm it as Guard. Review the timeline and Admin audit trail. Reusing either token must fail.

The seed already includes an issued pass for Rohan if a request with an immediately valid exit window is needed during judging. Seed durations are relative to provisioning time. After six hours, issue a new valid request for exit; outside students can still return late.

## Configuration and limits

Supabase credentials, hosted migrations, Auth provisioning, Realtime settings and SMTP must be configured by the project owner. No external credentials were supplied during implementation. No hosted deployment has been created.

The SQL and UI implement the core workflow, but live Supabase Auth/Realtime, real multi-session operation, concurrent PostgreSQL connections and physical phone cameras need deployment validation. See [PROGRESS.md](PROGRESS.md) and [SECURITY.md](SECURITY.md).

Not implemented: PDF reports, SMS/push notifications, background offline caching, arbitrary historical corrections and department-scoped administrators. CSV export is bounded to 1,000 records. All lists are server-paginated.

Before institutional use, the live checks in [TESTING.md](TESTING.md) must pass against your own Supabase project: they cover the PostgREST query shapes, Auth, Realtime, Storage and email delivery that the local suites cannot exercise.

The SSR integration follows [Supabase's cookie client guidance](https://supabase.com/docs/guides/auth/server-side/creating-a-client) and [Next.js Proxy conventions](https://nextjs.org/docs/app/api-reference/file-conventions/proxy).

## Project map

`app/`: role pages, Auth pages, callback and authenticated route handlers. `components/`: workspace shell, forms, approval timeline, pass, scanner and administration. `lib/`: identity, Supabase clients, schemas, scoped queries and domain helpers. `supabase/migrations/`: normalized data, RLS and transactional workflows. `scripts/`: development provisioning and database checks. `tests/`: unit/browser suites.

Further reading: [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md), [DEPLOYMENT.md](DEPLOYMENT.md), [SECURITY.md](SECURITY.md), [TESTING.md](TESTING.md).
