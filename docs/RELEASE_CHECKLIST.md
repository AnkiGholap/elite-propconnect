# Release checklist

## Before any production release
- [ ] Legal review of RERA/disclosure text, privacy notice, terms, grievance process, DPDP obligations, partner agreement
- [ ] Owner-authorised imagery, brand assets, font licences confirmed (Cormorant Garamond / Instrument Sans are OFL)
- [ ] Commission rules, tax treatment and lead-lock policy confirmed in writing
- [ ] Production Postgres + backup schedule + restore drill completed
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm audit` green
- [ ] E2E suite green on preview; screenshots reviewed at 1440/1280/768/390/360
- [ ] Accessibility pass (keyboard, focus, contrast) and Lighthouse budget met
- [ ] Staff MFA enforced (`REQUIRE_STAFF_MFA` unset or true); bootstrap admin created via script; no seed in production
- [ ] Secrets set per environment; no NEXT_PUBLIC_ secrets; webhook secrets set
- [ ] `JOB_SECRET` set and cron configured
- [ ] Domain, DNS, HTTPS, canonical host redirect, robots, sitemap verified
- [ ] Email SPF/DKIM/DMARC
- [ ] Monitoring and alerts; rollback plan; smoke tests on live URL

## Explicit authorisation needed (never done automatically)
Production deploy · running migrations on production · connecting provider accounts · sending marketing messages · activating paid campaigns · payout movements.
