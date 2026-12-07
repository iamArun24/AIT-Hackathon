# Database

Run all files in `supabase/migrations` in lexical order on a fresh Supabase project:

1. `202610150001_core.sql`: 20 related tables, role enum, integrity constraints, indexes, scoped authorization helpers, policy resolution, approvals and gate state machines.
2. `202610150002_operations_security.sql`: extension workflow, administration, settings, notifications, reminders, RLS and explicit grants.
3. `202610150003_reports.sql`: filtered database analytics.
4. `202610150004_gate_limiter.sql`: public rate-limited confirmation wrapper and revocation of direct transition execution from authenticated users.

All migrations were executed in embedded PostgreSQL during development. Hosted Supabase application was not attempted without project credentials. Auth schema/users and the Supabase `anon`, `authenticated`, `service_role` roles must exist (Supabase supplies them). SHA-256 uses PostgreSQL's built-in `sha256(bytea)` and UUIDs use `gen_random_uuid()`, so no pgcrypto extension is needed.

## Entities

Profiles reference Auth users. Department/hostel/room IDs are normalized. `user_roles` records explicit role/scope assignments. `approver_assignments` has exactly one student, hostel or department scope. `workflow_policies` versions conditions/stages; requests preserve snapshots. Steps store assignments, while immutable decision rows retain actor/time/remarks. Requests have a per-student idempotency UUID and human-readable generated reference.

Passes reference requests one-to-one; movement is stored separately from pass authorization. QR hashes are private and inaccessible through table RLS. Events reference the consumed token, gate, guard and student. Unique pass/direction and token indexes enforce a single outing and return. A partial unique outside-student index is the last line of defense against simultaneous outings.

Extensions reference a request and final approver, with one pending extension per request. Notifications are recipient-isolated and support dedupe keys. Audit rows are select-only to institution admins. Rate counters are inaccessible through ordinary RLS. All authority timestamps are `timestamptz` generated in the database.

## Permissions

Authenticated roles receive SELECT subject to RLS, and a narrow set of RPC execute grants. They have no direct INSERT, UPDATE or DELETE grants, including administrators. Service-role provisioning is explicitly privileged and must remain off the browser. Internal helper/transition functions have PUBLIC/anon execution revoked. All SECURITY DEFINER functions use a fixed search path and verify actor/role/scope directly or are internal-only helpers.

Students see their requests. Faculty see requests with their valid assigned steps. Wardens see valid assigned requests and their hostel-scoped students. Guards see authorized gate events and call minimal verification RPCs, with no access to raw request reasons. Admin access requires an active institution-scoped ADMIN role.

## Concurrency

Submission locks the student to serialize overlaps and duplicates. Decisions lock request then step. Gate operations lock student then pass then token. Extensions lock student, request, extension and pass in that order. Policy version and role administration use advisory transaction locks. Index/foreign-key/check constraints supplement procedural checks.

Embedded tests run statements on one connection and establish SQL/RLS/state behavior. Validate real simultaneous connections on hosted/local full PostgreSQL before institutional operation; the embedded test is not proof of production concurrency behavior.

## Maintenance

Use database backups and point-in-time recovery where available. Adopt an institution-approved retention policy before deployment. Prune old unused QR tokens and rate counters with a privileged maintenance job; retain token rows referenced by gate events until the corresponding institutional retention period permits their removal. No automatic deletion of audit or movement records is configured.
