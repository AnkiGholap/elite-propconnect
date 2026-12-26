# Decision log

| # | Decision | Rationale | Reversible? |
|---|---|---|---|
| D1 | Rebuild from scratch; old Express/Mongo code kept outside the repo and on local branch `legacy-mongo-snapshot` | Owner instruction | yes |
| D2 | Next.js 16 + TS strict + Tailwind 4, pnpm, single modular monolith | Brief default; Vercel-native | — |
| D3 | Prisma 7.10.1 (CLI 8.x is two days old; client/adapter are 7.10.1) with `@prisma/adapter-pg` | Matching, proven versions | yes |
| D4 | Better Auth instead of Supabase Auth | No Supabase account; keeps one identity stack in our own Postgres; supports TOTP MFA, OAuth, DB sessions. Brief permits "repository's equivalent" | moderate |
| D5 | Local DB via Docker Compose (`epc-db`, :5433) | Reproducible; avoids touching other local Postgres instances | yes |
| D6 | Storage via adapter; dev local disk, prod Vercel Blob/S3 pending credentials | No cloud account yet | yes |
| D7 | Jobs: DB-backed queue drained by Vercel Cron-triggered route | No third-party provider account needed; handlers portable to Inngest/QStash | yes |
| D8 | pnpm overrides `effect>=3.22.1`, `mysql2>=3.24.7` | High advisories GHSA-7589-6fvf-x4pw, GHSA-f763-mv98-7rv9 reached only through the Prisma CLI tree (we use Postgres; mysql2 unused at runtime) — patched anyway | yes |
| D9 | pnpm `minimumReleaseAgeExclude` retained for freshly published Radix packages | Reputable maintainer; revisit when versions age | yes |
| D10 | Repo agent-guidance file is `AGENTS.md`, brief/design boards git-ignored | Owner global rule: no tool-named files or attribution in the repo | yes |
| D11 | Defaults from brief §"Where a decision is not yet confirmed" apply (single brokerage, admin publishing, manual booking confirmation, commission rules disabled, no payments, no ad activation) | Brief | yes |
| D12 | Lead lock window default 90 days per project | Provisional | yes (setting) |
| D14 | No roles/permissions DB tables yet; roles are an enum on memberships with a code permission catalogue | Brief says not to model unneeded tables; custom roles can be added later without breaking callers of `can()/authorize()` | yes |
| D13 | Node 25 runs locally but Prisma warns it is unsupported; target Node 22 LTS on Vercel | Stability | — |
