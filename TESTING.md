# Verification

## Executed locally

The development host is Windows with Node 22.19.0. Project dependencies were installed from npm and are locked. Run from the repository root:

```powershell
npm run typecheck
npm test
npm run test:db
npm run build
npm run test:e2e
```

| Check                                                      | Result                                              |
| ---------------------------------------------------------- | --------------------------------------------------- |
| Strict TypeScript                                          | Passed                                              |
| Vitest domain/input/operations suites                      | 53 passed                                           |
| Embedded PostgreSQL migrations and security/workflow suite | All six migrations applied; 35 checks passed        |
| Next.js production build using Webpack                     | Passed                                              |
| Playwright local browser suite                             | Six passed (desktop and 390px mobile)               |
| Credential-gated live Supabase scenarios                   | Six skipped; credentials and explicit opt-in absent |

The SQL suite exercises real PostgreSQL through PGlite using the **same migration files**. The harness supplies only the Auth users/roles schema and `auth.uid()` shim that Supabase normally provides. Production application code never uses PGlite and never substitutes this test database for Supabase.

SQL checks include request persistence, policy snapshots, idempotency conflicts, overlap/time rejection, missing approvers, student isolation, unrelated faculty and hostel scope denial, premature/duplicate decisions, final-only pass issuance, guard reason/token isolation, QR refresh/expiration, gate scope/direction validation, consumed-token rejection, committed-command retry, outside monitoring, approved/rejected extensions, late return after revocation, completed-pass rejection, second-stage rejection, withdrawal, parallel all-of stages, persisted failed-attempt rate counting, immutable audit rows, real analytics, disabled accounts and missing identity.

Unit checks cover PostgREST one-to-one/one-to-many relation normalization (null, object and array pass payloads), pass state and extension eligibility mirroring `issue_qr`/`request_extension`, timetable import parsing, attachment content sniffing, invitation input rules, safe condition matching, duration/residency/scope/priority mismatch, parallel stage progression, timezone-equivalent interval overlap, half-open endpoints, movement-dependent overdue calculations, permitted movement transitions, request/policy/decision/token schemas, forged status stripping and CSV injection escaping.

Browser setup checks cover honest empty metrics, setup dialogs, navigation, help disclosures, login/recovery setup behavior, a 390-pixel mobile layout, no horizontal document overflow, cross-origin rejection and noindex not-found UI. Next.js can stream a not-found response with status 200 after the loading boundary; the test allows that documented behavior and verifies the rendered not-found UI and noindex metadata. Screenshots are written to `.local/campusflow-desktop.png` and `.local/campusflow-mobile.png`. Browser testing defaults to installed Microsoft Edge (`E2E_BROWSER_CHANNEL=msedge`); set that variable to `chrome` if installed, or provision a Playwright browser and adapt the channel for your environment.

## Live Supabase browser/API scenarios

Use a disposable development Supabase project with all migrations and demo seed applied. Set `.env.local` as in README and:

```powershell
$env:RUN_LIVE_E2E='true'
npm run test:e2e
```

`E2E_BASE_URL` can point to a running development deployment; keep `NEXT_PUBLIC_APP_URL` and the Origin configuration consistent. Leave `COLLEGE_EMAIL_DOMAIN` unset or compatible with the fictional demo domain during these tests. `DEMO_PASSWORD`, service-role credentials and seeded faculty/warden/guard accounts are required. These tests create fresh fictional students and an unassigned faculty account; they disable test accounts after completion and retain audit/history instead of deleting records.

The live suite covers:

1. Browser student submission, faculty approval, warden approval and secure QR display.
2. Separate guard context verification/exit, warden outside visibility, fresh token and return.
3. Browser overlap feedback.
4. Unassigned faculty read/approval denial.
5. Rejected request cannot issue a pass.
6. Expired and consumed credential rejection.
7. A late return remains recordable and is marked late.

The main workflow and one security scenario cover multiple flows; six live tests implement these seven journeys. Late-return test deadlines are explicitly labeled, audited development fixtures; no production clock override exists. These tests have **not** been run successfully against a configured Supabase project during this build.

## Failures corrected during development

- Missing compiler delimiter and strict seed response types: corrected; TypeScript/build passed afterward.
- Missing Recharts `react-is` peer: explicitly installed and locked.
- npm 10 peer resolver crash: `.npmrc` uses legacy peer resolution; runtime peers required by the app are explicit dependencies.
- Windows sandbox blocked Vitest temporary-file rename: reran with approved process access; 32 passed.
- Turbopack compiler subprocess failed even with approved process access: use Webpack for dev/build. Webpack succeeded.
- Database fixture expected five requests after creating four: assertion corrected; extended suite now creates five and checks that exact count.
- A CASE expression added to the retry comparison needed parentheses in PL/pgSQL: fixed, all migrations and 27 checks passed again.
- Streamed not-found HTTP status and duplicate noindex metadata made the original browser assertion too strict: align with installed Next.js documentation and check the not-found UI plus the first noindex meta tag.

## Not yet verified

The `/api/list/[kind]` queries (empty inner embeds used as role filters, the `journey_complete` computed field inside `or`, embedded-column filters), Storage uploads and signed downloads, invitation emails and Resend delivery. The embedded suite runs the SQL behind them but not PostgREST itself. Hosted migration application, live Auth and SMTP recovery delivery, Realtime publication behavior with production RLS, all six credential-gated tests, physical Android/iOS cameras, real simultaneous PostgreSQL connections, deployment on Vercel and an institutional accessibility/security review. Embedded statements run on one connection; their retry checks do not establish independent-connection race safety. Before real campus use, stress concurrent submissions, approvals, exits, extensions and lost-response retries against full PostgreSQL.
