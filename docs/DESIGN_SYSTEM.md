# Design System — B "The Address Club" identity + D "Atlas of Living" discovery

Approved direction only. Reference boards are concepts; no fictitious prices, claims, logos or ® marks are reused.

## Palette (tokens in `src/app/globals.css`)
| Token | Value | Use |
|---|---|---|
| burgundy | #410D1C | hero, headers, partner nav |
| oxblood | #2B0812 | deepest surfaces, admin nav alt |
| champagne | #D4AF77 | accent: CTA on dark, rules, focus on dark |
| ivory | #F5EFE6 | reading canvas, public sections |
| charcoal | #1C1718 | text, admin nav |
| rose-bronze | #AA8070 | secondary accents, hairlines |
Workspaces use ivory/white canvases with burgundy/charcoal chrome; burgundy is not used as a full-page background on dense screens.
Champagne on ivory fails contrast for small text → on light surfaces use burgundy text and a darker bronze (#7A5A22) for small gold-toned text. Status colours (success #1F6B46, warning #8A5A00, error #A12626, info #1F4E79) are separate from the accent and checked ≥ 4.5:1.

## Type
Display: **Cormorant Garamond** (SIL OFL, self-hosted via `next/font`). UI/data: **Instrument Sans** (SIL OFL). Tabular numerals for prices/tables. Scale: 12/14/16/18/22/30/44/64/88 with tight display leading.

## Layout & components
Asymmetric editorial grid, full-bleed hero, one offset inset photo with hairline frame, flat surfaces + 1px hairlines, small radius (2–4px), no glass/gradient blobs. Components: Button, Field/Input/Select, Badge(status), Table, Drawer, Dialog, Tabs, Toast, EmptyState, ErrorState, Skeleton, Pagination, FilterChips, PropertyCard, MapPanel, Wizard.
Motion: 150–250ms ease-out, respects `prefers-reduced-motion`.

## Surfaces
- Public home: burgundy hero + panoramic image + inset image + slim finder (location, type, budget, BHK).
- Search (D): sticky filter panel + results list + map with clustered pins, bidirectional selection; mobile list default + map toggle + filter sheet; URL-synced state.
- Partner: slim collapsible burgundy rail, ivory reading area, next-action first.
- Admin: charcoal rail, compact tables, drawers, breadcrumbs, global search.
- Marketing: editorial creative workspace with per-channel preview.
- Auth: split composition.

## Imagery
No stock imagery is shipped. Dev placeholders are generated neutral SVG/gradient plates labelled "Illustrative — development only"; real, rights-cleared photography is an owner dependency. Each media item carries `kind: PHOTO | RENDER | ILLUSTRATION`.

## Accessibility
WCAG 2.2 AA target, visible focus ring (champagne on dark / burgundy on light), 44px touch targets, labelled forms, live-region status messages, keyboard-operable map alternatives (list).
