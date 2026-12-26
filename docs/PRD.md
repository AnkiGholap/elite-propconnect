# ElitePropConnect — Product Requirements

## 1. Purpose
A real-estate channel-partner platform for India (INR, Asia/Kolkata, English first): public project discovery, an authenticated channel-partner workspace, an invitation-only builder workspace, an internal admin CMS/CRM, and a digital marketing studio. All project data originates in one project CMS and flows to the public site, partner access and marketing content.

## 2. Users and roles
| Role | Scope |
|---|---|
| Visitor | Published content only; no login |
| Super Admin | Everything; bootstrap-only creation; MFA required |
| Operations Admin | Partners, builders, bookings, settings (no finance approval) |
| Project Editor | Draft/edit projects, inventory, media |
| Sales Manager | All leads, assignment, visits, bookings, team |
| Sales Executive | Assigned leads, tasks, visits |
| Marketing Manager | Marketing studio, approve posts/campaigns, SEO |
| Marketing Editor | Draft creatives/posts/content, cannot approve |
| Finance Approver | Commission claims/payouts approval |
| Channel Partner | Own profile, own leads, own commissions, approved projects |
| Builder User | Own organization's projects, referred leads/visits/bookings, no partner list |

Separation of duties: the submitter of a project, commission claim, payout, post or paid campaign cannot approve it.

## 3. Modules (all in scope; see IMPLEMENTATION_PLAN.md for order)
1. Public website: home, search (list+map), project detail, builders, localities/cities, CMS pages, blog, FAQ, legal, partner onboarding, campaign landing pages, lead forms, compare (≤3), wishlist (local).
2. Partner workspace: registration, KYC, approval, dashboard, project explorer, lead registration with dedupe/ownership, pipeline, tasks, visits, booking requests, commissions, referral links, marketing packs, notifications, support.
3. Admin: builders, project wizard (Draft→In Review→Approved→Published→Archived, versions), inventory (towers/floors/units, holds, price history), partners, CRM, approvals, bookings & finance ledger, CMS, settings, audit, global search, imports/exports.
4. Builder workspace: scoped project updates, inventory change requests, referred leads/visits/bookings, milestone confirmations.
5. Marketing studio: content from approved project versions, asset composer (1080×1080/1350/1920), calendar, Instagram/Facebook publishing, WhatsApp manual packs + official API adapter, campaign builder (Meta/Google, draft/paused only), webhook lead capture, attribution, reports.
6. SEO control centre: metadata, sitemap, redirects, structured data, audits, GSC/GA4 adapters.
7. Cross-cutting: notifications, privacy/consent/deletion, support tickets, outbox events, jobs, audit logs, health.

## 4. Provisional business defaults (reversible; see DECISIONS.md)
Single brokerage organization with scoped partners · admin-controlled publishing · manual builder booking confirmation · commission rules disabled until approved · no online buyer payments · no automatic payouts · no paid-campaign activation · no unauthorized publication · lead ownership with a configurable lock window (default 90 days) per project.

## 5. Blockers needing the owner (not guessed)
RERA/legal disclosure text, launch cities, commission triggers & tax, brand assets/fonts licensing, map/tile provider key, email/SMS provider accounts, Meta/Google/WhatsApp business assets, production domain, Vercel/GitHub authorization. See STATUS.md.

## 6. Acceptance
Defined in the master brief §"Acceptance tests"; each is mapped to an automated test in IMPLEMENTATION_PLAN.md and tracked in STATUS.md. Definition of done: all modules verified, tenant/ownership isolation proven by negative tests, honest integration status, production deploy only after explicit authorization.
