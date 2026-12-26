# Tasks

Legend: [x] done and verified · [~] in progress · [ ] not started · [!] blocked (see STATUS.md)

## Phase 0 — Planning
- [x] PRD, ARCHITECTURE, DESIGN_SYSTEM, SECURITY, API_CONTRACTS, IMPLEMENTATION_PLAN, DEPLOYMENT, DECISIONS
- [ ] DATA_MODEL.md (ERD summary), INTEGRATIONS.md, RELEASE_CHECKLIST.md

## Phase 1 — Foundation
- [x] pnpm project, pinned deps, audit clean, Docker Postgres
- [x] Prisma schema (all domains) + init migration + booking guard migration
- [x] Auth config (Better Auth), session helpers, permission catalogue, audit, storage, rate limit, API wrapper
- [x] Design tokens, UI primitives
- [ ] Auth pages (login, register, MFA enrol/verify, forgot password), bootstrap-admin script
- [ ] Dev seed (synthetic, local/preview only)
- [ ] Public shell (header/footer), health endpoint, security headers, CSP
- [ ] CI workflow (lint, typecheck, test, build, audit)

## Phase 2 — CMS and public discovery
- [ ] Builders CRUD, project wizard, workflow, versions, publish/revalidate, slug redirects
- [ ] Media + document upload, inventory
- [ ] Public home, search (list + map), detail, builders, sitemap, robots, structured data
- [ ] Acceptance #1 test

## Phase 3 — Partners and CRM
- [ ] Partner registration/KYC/approval, dashboard, referral links
- [ ] Lead intake, dedupe/ownership, assignment, tasks, notifications, disputes
- [ ] Negative isolation tests

## Phase 4 — Visits, bookings, commissions
- [ ] Visits, bookings with holds, commission rule versions/claims/approvals, finance reports

## Phase 5 — Marketing and SEO
- [ ] Studio, composer exports, calendar/jobs, WhatsApp manual, webhooks, campaigns draft, attribution, SEO console

## Phase 6 — Builder workspace and release
- [ ] Builder workspace, a11y/perf/security regression, e2e, screenshots, Vercel preview (authorization needed)
