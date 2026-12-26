# Status

Last updated: 2026-12-26 — Phases 1–3 (services + partner/public/admin-CMS UI) integrated.

## Verified (commands run on the integrated tree)
- `pnpm typecheck` clean · `pnpm lint` 0 errors · `pnpm test` 153 tests passing (unit + integration against local Postgres) · `pnpm build` succeeds · `pnpm audit --prod --audit-level=high` clean.
- Sign-in with a seeded account returns a session; anonymous access to protected pages redirects.
- Dev server (`pnpm dev`) serves home, search, admin, partner, auth routes locally.

## Known gaps / honest limits
- No browser e2e run yet (spec written; Playwright browsers not installed on CI/local).
- Map shows a list-only fallback until `NEXT_PUBLIC_MAP_STYLE_URL` is provided.
- Project imagery is a generated "illustrative — development only" plate; no real photography exists.
- Partner approval requires a VERIFIED KYC document, which requires a malware scanner. With none configured, KYC stays PENDING_SCAN and approval is blocked unless `AppSetting partner.kycRequired=false` is set (documented trade-off).
- Seed projects are `noindex`; sitemap lists no projects until real ones are published.
- Legal/consent/agreement text is draft and marked for legal review.
- Referral QR codes are not generated (copyable link only).
- Admin has no partner-review / CRM screens yet; referral route `/r/[token]` and job runner are pending (Phase 3 remainder).

## Blocked / needs owner (nothing below is faked)
| Item | Needed |
|---|---|
| Map tiles | Licensed tile/style provider key |
| Real imagery and project data | Rights-cleared photography, confirmed project records, RERA details |
| Email delivery | Resend (or other) account; dev logs emails to the server console |
| Google sign-in | OAuth client ID/secret |
| Meta / WhatsApp / Google Ads / GA4 / Search Console | Owned business assets, API permissions, app review |
| Malware scanner | clamd or equivalent service for uploads |
| Production storage / database | Vercel Blob or S3; managed Postgres (preview + prod) |
| Vercel/GitHub | Account authorization before any deploy or push |
| Business rules | Commission triggers/tax, lead lock window confirmation, legal disclosure text, launch cities |
