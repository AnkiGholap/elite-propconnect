# Integrations

Every provider sits behind an adapter in `src/server/integrations/<provider>` with an honest status: `NOT_CONFIGURED | CONFIGURED | CONNECTED | PERMISSION_LIMITED | ACTION_REQUIRED | FAILED`. Disconnected providers cannot send, publish or activate anything.

| Provider | Purpose | Status | Needed from owner |
|---|---|---|---|
| Postgres (managed) | data | local only | Neon/Supabase project (prod + preview) |
| Email (Resend) | transactional mail | dev log driver | account, verified domain, API key |
| Google OAuth | sign-in | disabled | OAuth client ID/secret, authorised redirect URIs |
| Map tiles | search map | list fallback | licensed style URL/key (MapTiler/Stadia/etc.) |
| Storage | media/KYC | local disk (dev) | Vercel Blob or S3-compatible bucket(s), public + private |
| Meta (Instagram/Facebook publishing, Ads, lead forms) | marketing | not configured | Business verification, app review, Page + IG professional account, Ads account, webhook verify token |
| WhatsApp | manual packs now; Business API later | manual only | WABA, phone number ID, approved templates, opt-in evidence |
| Google Ads | search campaigns | not configured | developer token, OAuth, MCC/customer ID |
| GA4 / Search Console | analytics/SEO | not configured | measurement ID, property access |
| Malware scanning | uploads | KYC held as PENDING_SCAN | scanner service |
| Error tracking | Sentry | optional | DSN |
