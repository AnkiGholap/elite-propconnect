# Architecture

Modular monolith: one Next.js (App Router, TypeScript strict) app deployed to Vercel. No separate API server.

```
src/app/(public) (auth) (partner)/partner (builder)/builder (admin)/admin   UI, server components
src/app/api/...                                                              route handlers (thin)
src/features/<domain>/                                                       schemas (zod), queries, actions, components
src/server/{auth,db,permissions,services,integrations,jobs,audit,security,storage}
src/lib/{validation,formatting,utils}
prisma/  schema.prisma, migrations, seed.ts
```

## Layering rules
1. Route handlers / server actions only parse input (zod), resolve the session, call a **service**.
2. Services call `authorize(actor, permission, resource)` then use Prisma. Every query for partner/builder data is scoped by actor in the service, never in the UI.
3. Provider code lives only in `src/server/integrations/<provider>` behind an adapter interface with `status()` returning one of `not_configured | configured | connected | permission_limited | action_required | failed`. Disabled adapters return honest errors, never fake success.
4. Domain events are written to `outbox_events` in the same transaction as the state change; a job drainer delivers at-least-once with idempotency keys.

## Key technology choices (rationale in DECISIONS.md)
- DB: PostgreSQL 17, Prisma 7 (driver adapter `@prisma/adapter-pg`), pooled runtime URL + direct migration URL. Local: Docker Compose (`epc-db`, port 5433).
- Auth: Better Auth (self-hosted tables in our Postgres) — email+password with verified email, Google OAuth, TOTP MFA (enforced for staff), DB-backed revocable sessions, secure cookies. Single identity stack.
- Authorization: static permission catalogue + role→permission map in code (default deny), resource scopes (organization, ownership, assignment) enforced in services. Roles/permissions tables seeded for admin UI and custom roles.
- Storage: `StorageAdapter` (public bucket vs private bucket). Dev: local disk outside `public/`. Prod: Vercel Blob / S3-compatible via presigned/server upload (blocked until credentials). Private files only served through an authorized route handler.
- Jobs: Vercel Cron → `/api/internal/jobs/*` (signed bearer) → DB-backed job table with locking, retry/backoff, DLQ. Can move to a durable provider later without changing handlers.
- Maps: MapLibre GL with a licensed tile provider via env; list fallback when unconfigured.
- Money: `BigInt` minor units (paise) + ISO currency. Time: UTC storage, Asia/Kolkata display.
- Validation: zod at every boundary. Output: React escaping; CSV export formula-escaped.
- Observability: request ID middleware, structured JSON logs with redaction, `/api/health`, Sentry adapter (optional).

## Concurrency-critical paths
Lead dedupe/ownership (unique normalized key + transaction), inventory holds & bookings (`SELECT … FOR UPDATE` on unit, partial unique index on active holds), commission snapshots (immutable version rows).

## Environments
`local` (Docker DB, synthetic seed), `preview` (isolated DB, synthetic seed, protected), `production` (no seed, migrations via controlled release step). Non-prod shows an environment banner.
