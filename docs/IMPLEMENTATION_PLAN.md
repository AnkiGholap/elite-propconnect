# Implementation Plan

Order follows the master brief. Each phase ends with: lint, typecheck, unit/integration tests, build, e2e where applicable, TASKS.md/STATUS.md update.

| Phase | Scope | Exit evidence |
|---|---|---|
| 0 | Planning docs, tokens, decisions | docs/ complete |
| 1 | Scaffold, Prisma schema + migration, auth (+MFA), RBAC, design system, public shell, CI, seed | login works, protected routes, CI green |
| 2 | Builders, project CMS wizard, versions, media, inventory, publish/revalidate, public search/detail/map, SEO + sitemap, redirects | Acceptance #1 |
| 3 | Partner onboarding/KYC/approval, dashboard, referral links, CRM, lead dedupe/ownership/assignment, tasks, notifications | Acceptance #2 + negative isolation tests |
| 4 | Visits, bookings, inventory holds, commissions, approvals, finance ledger, reports | Acceptance #3 (double-booking, snapshots) |
| 5 | Marketing studio, composer exports, calendar/publishing jobs, WhatsApp manual packs, webhooks, campaign drafts, attribution, SEO console | Acceptance #4, #5 |
| 6 | Builder workspace, hardening, a11y/perf/security regression, e2e, deployment | Acceptance #6, Vercel preview |

## Parallelisation
Foundation (schema, auth, permissions, tokens, UI kit) is authored first by one owner. Afterwards independent feature folders (`src/features/*`) are built by parallel workers, each owning its own files, with schema changes serialised through the owner.
