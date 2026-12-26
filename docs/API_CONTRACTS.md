# API Contracts

Conventions: JSON; `X-Request-Id` on every response; errors `{ error: { code, message, fields?, requestId } }`; status codes 200/201/204/400/401/403/404/409/422/429/5xx; cursor pagination `?cursor=&limit=` (max 50) returning `{ items, nextCursor }`; all inputs zod-validated; no PII in `/api/public/*`.

## Public (unauthenticated, rate limited)
- GET `/api/public/projects` (q, city, locality, type, bhk, budgetMin, budgetMax, possession, builder, amenities, sort, cursor, bbox) — published only
- GET `/api/public/projects/:slug`
- GET `/api/public/builders`, `/api/public/localities`
- POST `/api/public/enquiries` (consent required, honeypot, rate limit, dedupe)
- POST `/api/public/site-visit-requests`
- GET `/api/public/confirmations/:token` (expiring, no PII beyond first name)

## Auth
`/api/auth/*` handled by Better Auth. POST `/api/partners/register`.

## Partner (`/api/partner/*`, role ChannelPartner, approved)
dashboard · projects · projects/:id · leads (POST with consent; GET own) · leads/:id · leads/:id/status (PATCH) · leads/:id/activities · tasks · visits · bookings · commissions · referral-links · notifications

## Admin (`/api/admin/*`, permission-gated)
builders · projects (+ `/submit-review`, `/approve`, `/publish`, `/archive`, `/versions`) · inventory · partners (+ `/approve`, `/reject`, `/suspend`) · leads (+ `/assign`) · visits · bookings · commission-claims (+ `/approve` finance only) · cms · seo · imports · exports

## Marketing (`/api/marketing/*`)
connections · content · creatives · calendar · posts/:id/(approve|schedule|cancel) · campaigns (+ `/approve`, `/activate` explicit) · metrics

## Webhooks / internal
POST `/api/webhooks/meta` (+ GET verify) · `/api/webhooks/whatsapp` · `/api/internal/jobs/*` (bearer `JOB_SECRET`) · GET `/api/health`

OpenAPI is generated from the zod schemas (`pnpm openapi`, added in Phase 2); this file is the human summary.
