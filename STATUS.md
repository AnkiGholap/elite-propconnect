# Status

Last updated: 2026-12-27 — all six phases implemented; preview and production deployed on Vercel (personal account), behind Vercel login.

## Verified (commands run on the integrated tree)
- `pnpm build` succeeds · `pnpm typecheck` clean · `pnpm lint` 0 problems · `pnpm audit --prod --audit-level=high` clean.
- `pnpm test`: 39 files, 404 tests passing (unit + integration against local Postgres).
- Role crawl against the dev server: every static admin, partner and builder page returns 200 for the matching seeded login.
- Browser check of the home page and the admin lead queue with seeded data.
- A scan confirms no server page imports non-component values from client modules (the class of bug that crashed `/admin/leads` and was fixed).

## Deployment (verified)
- Vercel project `elite-propconnect-v2` (personal scope), Singapore functions region, linked to the personal GitHub repo; code lives on branch `rebuild` (`main` still holds the previous implementation).
- Preview: built from GitHub, migrates the preview Neon database on each build, demo data loaded. Production: Neon `production` branch, deployed from a clean upload (no `.env` files, checked), staff MFA temporarily OFF on production (REQUIRE_STAFF_MFA=false, set at the owner's request on 2026-12-27; MUST be removed before public launch or real data), non-production banner absent.
- Both environments are protected by Vercel Authentication (not public). Production currently contains copied demo data and demo staff accounts; remove them and set a real admin before making the site public.
- Image storage: Cloudinary (public + authenticated). Demo illustrations are static files in `public/demo-media`.
- Deployments from this folder must not include `.env` files (`.vercelignore` blocks them); prefer Git-based deploys.

## Implemented
Public site (home, search with map fallback, detail, builders, localities, compare, blog, guides, pages, enquiry and visit forms, privacy requests) · auth with MFA · admin (projects wizard + workflow + versions, builders, inventory, CRM, partners, disputes, support, visits, bookings, finance, reports, builder requests, CMS, SEO, privacy, marketing studio, audit, settings, jobs) · partner workspace (onboarding, KYC, leads, tasks, referrals, visits, bookings, commissions, support) · builder workspace (scoped projects, inventory requests, booking confirmation, milestones, visits, masked leads) · background job runner with cron endpoint.

## Known gaps / honest limits
- Browser e2e has only the public-journey spec; admin/partner/builder flows are covered by service/route integration tests, not browser tests. No screenshot review yet at 1440/1280/768/390/360.
- Map shows a list-only fallback until `NEXT_PUBLIC_MAP_STYLE_URL` is provided.
- Imagery is generated "illustrative — development only" artwork; seed projects are `noindex`.
- Partner approval requires a VERIFIED KYC document, which requires a malware scanner; with none configured KYC stays PENDING_SCAN and approval is blocked unless `AppSetting partner.kycRequired=false`.
- Marketing/Meta/WhatsApp/Google Ads code paths have never run against a real provider; pinned API versions (Meta v24.0, Google Ads v21) and the Meta housing-ad rule were written from memory and must be verified.
- Homepage does not yet read CMS hero copy/featured projects; SEO redirects are not applied on not-found pages; referral cookie is not yet used by enquiries when the `ref` parameter is absent.
- Builder media uploads are not offered (upload purposes are staff-only).
- Cron is daily (Hobby limit); hold expiry and reminders want a 5-minute cadence on a paid plan or an external scheduler.
- CI actions are pinned to major tags, not commit SHAs.
- Legal/consent/agreement text is draft and needs legal review.
- Local dev sign-in is rate limited to 5 per minute per IP.

## Blocked / needs owner (nothing below is faked)
| Item | Needed |
|---|---|
| Map tiles | Licensed tile/style provider key |
| Real imagery, project data, builders | Rights-cleared photography, confirmed records, RERA details |
| Email delivery | Resend (or other) account; dev logs emails to the server console |
| Google sign-in | OAuth client ID/secret |
| Meta / WhatsApp / Google Ads / GA4 / Search Console | Owned business assets, API permissions, app review |
| Malware scanner | clamd or equivalent service |
| Production storage / database | Vercel Blob or S3; managed Postgres (preview + prod) |
| Vercel/GitHub | Authorization before any push or deploy (nothing pushed yet) |
| Business rules | Commission triggers/tax, lead lock window, legal disclosure text, launch cities |
