# Deployment (Vercel)

Status: **not deployed** — requires owner authorization (GitHub repo, Vercel team, managed Postgres, storage, email).

## Steps
1. Push to GitHub; protect `main`; PRs get Vercel preview deployments.
2. Create a managed Postgres (Neon/Supabase) for production and a separate one for preview. Set `DATABASE_URL` (pooled) and `DIRECT_URL` (migrations).
3. Vercel project: Framework Next.js, Node 22+, pnpm, build `pnpm build`. Set env vars from `.env.example` per environment. Preview deployments are Vercel-Authentication protected.
4. Release step (manual, with backup + authorization): `pnpm db:deploy` against the target DB. Seed only in local/preview, never production.
5. Bootstrap the first Super Admin: `pnpm admin:bootstrap` with the production `DATABASE_URL` (one-time).
6. Cron (vercel.json): `/api/internal/jobs/tick` every minute-class schedule allowed by plan; secured by `JOB_SECRET`.
7. Set webhook/callback URLs for Meta/WhatsApp/Google only after provider apps exist. Verify domain, DNS, HTTPS, robots, sitemap, email DKIM/SPF.
8. Smoke tests on the live URL; record the deployment ID in STATUS.md.

See `docs/RELEASE_CHECKLIST.md`.
