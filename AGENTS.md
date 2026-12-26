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
