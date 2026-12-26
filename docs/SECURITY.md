# Security

## Controls
- **AuthN**: Better Auth; password hashing (scrypt default), verified email, Google OAuth, TOTP MFA mandatory for staff roles (access to /admin gated on MFA-enrolled session), session revocation, login rate limits, secure/HttpOnly/SameSite cookies. No public sign-up as staff; Super Admin created only via `pnpm admin:bootstrap` (one-time, prompts for password; no default credentials).
- **AuthZ**: default deny; `authorize()` in every service; object-level scoping (partner owns lead, builder org owns project); no reliance on hidden UI. Negative cross-tenant tests required in CI.
- **Input/Output**: zod on every boundary; Prisma parameterised queries; mass-assignment prevented by explicit field allow-lists; CSV exports escape leading `= + - @`; SSRF guard for URL fetches (allow-list, block private ranges); open-redirect guard on `next` params.
- **Uploads**: MIME + magic-byte + size checks; public vs private buckets; private docs via authorized streaming route; malware-scan hook (adapter; blocked until a scanner is configured → uploads of KYC held "pending scan").
- **Transport/headers**: CSP (header-based, no nonce so pages stay statically renderable; `unsafe-inline` for styles/scripts is a known trade-off to revisit), HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, frame-ancestors none.
- **Secrets**: env only, never `NEXT_PUBLIC_` except non-sensitive IDs; OAuth tokens for social/ad providers AES-256-GCM encrypted at rest with key-ring versioning.
- **Webhooks**: signature + timestamp verification, replay protection via `provider_webhook_events` unique event IDs, unknown events rejected, idempotent processing.
- **Privacy**: minimum lead data, consent records with text version/timestamp/source, opt-out, deletion requests, retention settings. No production PII in dev.
- **Audit**: `audit_logs` for privileged actions, exports, impersonation (consented only), permission changes.
- **Supply chain**: exact pins + lockfile, `pnpm audit --prod --audit-level=high` in CI (fails build), build scripts allow-listed, overrides for patched transitive deps with justification (DECISIONS.md).
- **Rate limiting**: DB-backed fixed-window limiter (Redis optional later) on auth, enquiries, OTP, exports.

## Residual risks / owner actions
Legal review of RERA disclosures and DPDP Act obligations; malware scanner; WAF rules on Vercel; backup/restore drill; pen test before go-live.
