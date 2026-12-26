# Repository guide

Resume-from-cold instructions. Read `STATUS.md`, `TASKS.md`, `DECISIONS.md`, then `docs/`.

## Commands (pnpm only)
`pnpm db:up` (Docker Postgres :5433) · `pnpm db:migrate` · `pnpm db:generate` · `pnpm db:seed` (local/preview only) · `pnpm dev` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm e2e` · `pnpm build` · `pnpm audit`

## Rules
- Architecture: `docs/ARCHITECTURE.md`. Pages/route handlers stay thin; logic in `src/features/*` and `src/server/services/*`; every service starts with `authorize(actor, permission)` and scopes queries by actor.
- Single source of project content: `src/features/projects/schema.ts`. Public code reads only published snapshots and must call `toPublicSnapshot`.
- Money: integer paise (`BigInt` in DB, `number` in JSON). Time: UTC in DB, Asia/Kolkata for display (`src/lib/format.ts`).
- Never fake integration success. Providers sit behind adapters with honest status; unconfigured = disabled with a reason.
- Dependencies: vet, pin exact versions, run `pnpm audit` before adding/upgrading. Overrides need a DECISIONS.md entry.
- Design: `docs/DESIGN_SYSTEM.md` tokens only (no raw hex in components); burgundy/champagne for identity, ivory/white for work surfaces.
- Comments: minimal; only for non-obvious logic, edge cases, security.
- Each phase ends with lint + typecheck + test + build green, then update `TASKS.md` and `STATUS.md`.
- Clean up temporary artefacts (screenshots, dev servers, test DB rows) when done.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
