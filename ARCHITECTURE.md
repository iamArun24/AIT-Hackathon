# Architecture

The browser calls same-origin Next.js endpoints. Endpoints validate input with Zod, verify the Supabase user server-side and use a cookie-scoped Supabase client. Service credentials never participate in ordinary user workflows. PostgreSQL RPCs verify identities and scopes again and own all critical transitions.

## Independent lifecycles

Requests: `PENDING → APPROVED | REJECTED | WITHDRAWN`. Cancellation is reserved by the schema; the UI uses explicitly audited pass revocation instead of silently changing historical decisions.

Approval steps: stage 1 starts `PENDING`; later stages start `WAITING`. Every member of a parallel group must approve before the next group is activated. One rejection cancels the remaining steps and rejects the request. A completed decision is immutable. Repeated identical decisions are idempotent.

Passes: final approval inserts one `ISSUED` pass with `NOT_EXITED`. Confirmed exit changes to `ACTIVE / OUTSIDE`. Confirmed return changes to `COMPLETED / RETURNED`. Revocation can coexist with `OUTSIDE`; it never deletes a physical exit and does not block return. Overdue is derived from `OUTSIDE` and `valid_until < database now()`, never converted into a return automatically.

## Policies and assignments

Safe JSON conditions support type, residency, hostel, department, min/max duration and emergency classification. Lowest numerical priority wins, followed by highest version and deterministic ID. The admin builder validates contiguous stage numbers, supported roles and duplicate role/group combinations. Existing submissions retain policy JSON and generated steps. No arbitrary code/expression execution exists.

Approver resolution checks active assignments and role scopes. Individual student assignments outrank hostel assignments, which outrank department assignments. Zero or multiple distinct eligible approvers at the winning precedence blocks submission. Missing approvers never produce implicit approval. Parallel grouping supports faculty + warden in one numbered stage; all-of semantics only. Chief/duty warden distinctions beyond ordinary role/scope assignments are not separate roles.

Emergency requests are prioritized and notify the assigned first-stage approver. They still need the configured mandatory stages. Timetable source is a reference for human review; no timetable conflicts are invented or automatically inferred.

## QR and gate transactions

`issue_qr` generates two random UUIDv4 values concatenated without separators (244 random bits), stores a SHA-256 hash and returns the opaque credential once. A refresh expires prior outstanding credentials. The default lifetime is 90 seconds (configurable 30–300). No identity or leave reason is encoded.

`guard_verify_limited` validates the credential and returns minimal identity/authorization data, with no mutation of movement. The guard checks a physical ID and explicitly confirms a direction and operating gate. `guard_confirm_limited` applies a persisted rate budget then calls the transactional gate function inside an exception subtransaction. Failed attempts keep their rate counter while failed workflow writes roll back.

Gate confirmation locks the student, pass and token, revalidates, consumes the token and inserts an event atomically. Unique pass/direction and token constraints prevent replay; a partial unique index prevents a student from being outside on two passes. A guard command UUID allows retrying a committed confirmation after a lost response. Reusing that UUID with changed gate/token/direction fails. A fresh credential permits an overdue outside student to return even if the pass was revoked.

The scanner offers camera selection, permission errors, manual entry, expiry countdown, identity confirmation and offline error states. Browser/device time only drives UI countdowns; SQL timestamps authorize and record transitions.

## Data refresh and reporting

RLS-protected Realtime events are refresh hints; they never grant authority or directly set UI statuses. Student/assignee/notification subscriptions have identity filters. Warden/admin pass changes use RLS; visible tabs also poll every 30 seconds and refresh on focus. Stale/out-of-order fetch results are discarded. API failures show an error, not fabricated zero counts.

Administrative analytics aggregate in PostgreSQL with date, department, hostel, type, status and authority filters. CSV is server-generated with formula/quote escaping and bounded record count. Counts are exact scoped queries; finite operational lists display their bounds.

Extensions have separate request/decision history. Each extension is matched against the policy for the proposed **total** duration, stores its own policy snapshot and opens its own staged `extension_steps`, so a longer absence picks up every approver that duration requires; the original request keeps its submission snapshot. After the last stage approves, the database rechecks overlaps, restrictions, state and maximum duration under locks, then updates the authorized deadline and invalidates outstanding QR credentials.

Operational lists are served by `/api/list/[kind]` with server-side search and pagination under the caller's RLS; the workspace payload carries only the current request page, counters (`workspace_metrics`) and reference data. Lists and reports refetch when the `revision` marker in those counters moves.

## Deployment boundaries

Next.js runs on Vercel's Node runtime; Supabase owns Auth, PostgreSQL and Realtime. A protected scheduled endpoint emits deduplicated in-app return reminders and warden overdue escalation. SMTP for Auth recovery is configured in Supabase. No queue, external mail service, object uploads or microservices are required for the core.
