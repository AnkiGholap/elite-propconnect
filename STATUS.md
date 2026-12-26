# Status

Last updated: 2026-12-26 (Phase 1 in progress)

## Verified
- Dependencies installed, `pnpm audit --prod --audit-level=high` clean (two transitive overrides, DECISIONS D8).
- Local Postgres 17 (`epc-db`, port 5433) running; migrations `init` and `active_booking_guard` applied.
- `pnpm typecheck` passes on the foundation code.

## In progress
- Auth pages, bootstrap script, seed, public shell, project CMS, public discovery.

## Blocked / needs owner (nothing below is faked)
| Item | Needed |
|---|---|
| Map tiles | Licensed tile/style provider key (`NEXT_PUBLIC_MAP_STYLE_URL`); list view is the fallback |
| Real imagery and project data | Rights-cleared photography, confirmed project records, RERA details |
| Email delivery | Resend (or other) account; dev logs emails to the server console |
| Google sign-in | OAuth client ID/secret |
| Meta / WhatsApp / Google Ads / GA4 / Search Console | Owned business assets, API permissions, app review |
| Storage in production | Vercel Blob or S3 credentials |
| Production database | Managed Postgres (preview + prod) |
| Vercel/GitHub | Account authorization; repo is currently only local plus the existing origin |
| Business rules | Commission triggers/tax, lead lock window confirmation, legal disclosure text, launch cities |
