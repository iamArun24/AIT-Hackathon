# Security and institutional review

The core uses verified server-side identity, active-account checks, explicit roles and scopes, RLS on every public table, no direct authenticated mutations, and transactional functions that check their own authority. The service-role key is limited to development provisioning and the secret-protected return-reminder scheduler. No role, actor, final status, event timestamp or token validity supplied by the browser is trusted.

Mutating HTTP endpoints require an Origin matching the request host or configured application origin. JSON bodies are limited to 16 KB and validated with Zod. Unknown user-input fields are stripped or rejected. SQL uses RPC arguments, not executable string conditions. React escapes displayed reasons. CSV formula cells are prefixed and quote-escaped. Error responses avoid returning raw database/internal details outside known domain errors.

Supabase Auth provides sign-in rate limiting and credential storage. Gate verification and confirmation share a database-backed 60-attempt/minute/actor budget. The wrappers catch invalid transitions after incrementing the counter; direct table and internal transition access is denied. A failed operation never becomes an offline approval. Configure platform network/WAF limits for additional deployment-level abuse protection.

Opaque QR secrets contain no PII. Only SHA-256 hashes are persisted; they cannot be selected by normal users. Credentials expire, rotate and are consumed only on successful confirmation. Refreshing a QR invalidates outstanding ones. Do not log request bodies on token endpoints, store screenshots of production credentials, or transmit tokens in URL query strings.

Authorization is distinct from movement. Revoking an outside pass does not make the student disappear. A late or revoked outside pass still supports a new authenticated return token and confirmed late entry. A disabled student's account cannot issue a fresh token; institutional staff must have a documented supervised manual safety process for that exceptional physical return. Such an override is intentionally not silently invented in the application.

The guard UI requires identity confirmation, but a browser checkbox cannot prove that a physical ID was checked. Secure operational training, gate staffing, device access and ID verification remain institutional responsibilities. No biometrics or GPS tracking is used.

Audit rows cannot be changed through ordinary roles. Database owners/service credentials remain capable of modifying rows; this is application-level tamper resistance, not externally witnessed immutable storage. Privileged role, policy, settings, profile, revocation and decision operations create audit events. Historical policy migration, emergency override and arbitrary record correction tools are not implemented.

Reasons are visible only to students, valid assigned faculty, scoped wardens and administrators. Guards receive identity/category/validity/movement only. Minimize sensitive text in reasons. Reference directories are visible to active accounts; review that visibility with the institution. Attachments are not implemented, so no public/private document storage shortcuts exist. Profile-photo URLs must be provisioned only from institution-controlled HTTPS sources; photo upload is not available.

Use HTTPS, private no-store responses, allowlisted Auth redirects, secure domain ownership, backups, access review and verified institutional policies. Public sign-up must remain disabled. Student self-service edits are limited to name/phone; verified academic/residential attributes require admin. Never seed predictable credentials or run demo seeding on production. Remove development demo opt-in and secrets from production configuration.

Set retention periods for profiles, leave reasons, contacts, QR hashes, movement and audit data with institutional/legal reviewers. Restrict backups and exports, document deletion/appeal processes, review staff scopes regularly and set appropriate offboarding procedures. No jurisdictional legal compliance is claimed.

Live Supabase Auth/Realtime, parallel connection races, real HTTPS cameras, role revocation during active sessions, SMTP recovery delivery, accessibility audit and institutional policy approval remain deployment verification tasks.
