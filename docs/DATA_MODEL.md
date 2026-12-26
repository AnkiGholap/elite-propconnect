# Data model

Source of truth: `prisma/schema.prisma` (migrations in `prisma/migrations`). This file is the map.

## Domains
| Domain | Tables |
|---|---|
| Identity | users, sessions, accounts, verifications, two_factors, organizations, user_memberships |
| Partners | partner_profiles, partner_kyc_documents, partner_agreements |
| Builders | builder_profiles, builder_contacts |
| Projects | projects (draft JSON + status), project_versions (immutable snapshots), project_locations, property_configurations, amenities, project_amenities, project_media, project_documents, project_assignments, slug_redirects |
| Inventory | towers, floors, units (optimistic `version`), inventory_events, price_history |
| CRM | leads (`contactKey` dedupe), lead_project_interests, consent_records, lead_assignments, lead_status_history, lead_activities, lead_disputes, tasks, referral_links |
| Visits / bookings | site_visits, visit_events, bookings, booking_events, booking_documents |
| Finance | incentive_rules, commission_rules, commission_rule_versions, commission_claims, commission_events (append-only ledger), invoice_records, payout_records |
| CMS / SEO | cms_pages, posts, faqs, localities, media_assets |
| Marketing | creatives, social_connections, social_posts, social_post_channels, campaigns, ad_sets, ads, campaign_changes, campaign_metrics, marketing_attribution, provider_webhook_events, integration_connections, integration_sync_runs |
| Platform | notifications, notification_preferences, deletion_requests, support_tickets, support_replies, audit_logs, idempotency_keys, outbox_events, rate_limits, app_settings |

## Conventions
- Money: `BigInt` paise + ISO `currency`. Never floats.
- Timestamps UTC. `deletedAt` soft-delete on projects and leads only.
- Roles are a code-level catalogue (`src/server/permissions/catalogue.ts`) plus `user_memberships.role`; roles/permissions tables are intentionally not modelled until custom roles are required (DECISIONS D14).
- Constraints that Prisma cannot express are in `prisma/migrations/*_active_booking_guard`: one active booking per unit (partial unique index), non-negative amounts.
- Concurrency: units use an integer `version` compare-and-set; lead dedupe uses `contactKey` inside a transaction; commission claims are unique per (booking, rule version, partner); rule versions are immutable and claims store a calculation snapshot.

## Key relationships (ERD summary)
Organization 1—N UserMembership N—1 User · Organization(BUILDER) 1—1 BuilderProfile 1—N Project · Project 1—N ProjectVersion (current/published pointers) · Project 1—1 ProjectLocation · Project 1—N Configuration/Media/Document/Unit · Lead N—1 PartnerProfile (owner) · Lead 1—N SiteVisit/Booking · Booking N—1 Unit · Booking 1—N CommissionClaim N—1 CommissionRuleVersion.
