# Tasks

Legend: [x] done and verified · [~] in progress · [ ] not started · [!] blocked (see STATUS.md)

## Phase 0 — Planning
- [x] PRD, ARCHITECTURE, DATA_MODEL, API_CONTRACTS, DESIGN_SYSTEM, SECURITY, IMPLEMENTATION_PLAN, DEPLOYMENT, INTEGRATIONS, RELEASE_CHECKLIST, DECISIONS

## Phase 1 — Foundation
- [x] pnpm project, pinned deps, audit clean, Docker Postgres
- [x] Prisma schema (all domains) + migrations
- [x] Auth (Better Auth: email/password, MFA, Google adapter), session helpers, permission catalogue, audit, storage, rate limit, API wrapper
- [x] Design tokens, UI primitives
- [x] Auth pages, MFA enrolment, bootstrap-admin script, dev seed
- [x] Health endpoint, security headers/CSP, CI workflow
- [ ] CI actions pinned to commit SHAs (before release)

## Phase 2 — CMS and public discovery
- [x] Builders CRUD, project wizard, workflow, versions, publish/revalidate, slug redirects
- [x] Media + document upload, inventory (towers/floors/units, CSV import/export)
- [x] Public home, search (list + map), detail, builders, localities, compare, sitemap, robots, JSON-LD
- [x] Enquiry + site-visit request intake with consent, dedupe, rate limits
- [x] Acceptance #1 covered by integration tests; public-journey e2e spec written
- [ ] Map tiles verified (needs provider key)

## Phase 3 — Partners and CRM
- [x] Partner registration/KYC/agreement/review services, partner workspace UI
- [x] Lead dedupe/ownership/dispute/assignment services; isolation tests
- [x] Admin screens: partner review, CRM queues, lead detail, disputes, assignment, support
- [x] `/r/[token]` referral click route
- [x] Job runner (outbox, reminders, hold expiry) + cron
- [~] Global search page done; header search box and bell not mounted

## Phase 4 — Visits, bookings, commissions
- [x] Visits, bookings with holds, commission rule versions/claims/approvals, finance reports

## Phase 5 — Marketing and SEO
- [x] Studio, composer exports, calendar/jobs, WhatsApp manual, webhooks, campaigns draft, attribution (provider calls untested: no credentials)
- [x] CMS pages/blog/FAQ admin, SEO console, privacy requests admin

## Phase 6 — Builder workspace and release
- [x] Builder workspace
- [ ] Browser e2e for admin/partner/builder flows, a11y/perf pass, screenshots at 5 widths
- [ ] Homepage uses CMS site content; SEO redirects on not-found; referral cookie used by enquiries
- [!] Vercel preview/production (needs owner authorization and accounts)
