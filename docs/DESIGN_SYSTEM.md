# Design System

Source of truth for values: `src/theme/tokens.ts` (exposed as CSS variables `--kh-*`, Tailwind colour utilities and the MUI theme). Never hard-code a colour in a component.

## Brand
- **Logo:** `src/assets/brand/logo.svg`, byte-identical to `references/branding/Application Logo.svg`. Not redrawn, recoloured or cropped. The wordmark is dark navy, so it is always placed on a white plate (`<Logo plate />`) on dark surfaces such as the sidebar and the login visual.
- **Imagery:** only approved assets extracted from the Figma exports: road landscape (login) and discovery banners (overview hero, master data). Synthetic identity documents are drawn in-app and watermarked "SAMPLE · DEMO".
- **Font:** Almarai 300/400/700/800 (`@fontsource/almarai`), Latin digits for identifiers and numbers (`fmtNumber` uses `ar-EG-u-nu-latn`).

## Colour tokens
| Token | Light | Dark | Tailwind |
|---|---|---|---|
| Brand primary | `#12304A` | `#CFE3F2` | `brand` |
| Brand deep | `#091F33` | `#050F1A` | `brand-deep` |
| Action primary | `#1769AA` | `#4C9BD6` | `action` |
| Brand sky | `#65A9D4` | `#65A9D4` | `sky` |
| Canvas | `#F7FAFC` | `#08131E` | `canvas` |
| Card | `#FFFFFF` | `#0E1D2B` | `card` |
| Highlight | `#EAF4FA` | `#132B40` | `highlight` |
| Border | `#DFE8EF` | `#1E3346` | `line` |
| Text primary | `#152A3B` | `#E6EEF5` | `ink` |
| Text secondary | `#687B8C` | `#93A6B7` | `ink-2` |
| Text secondary strong | `#5A6D7E` | `#AFC0CF` | `ink-2s` |
| Success / bg | `#16856E` / `#E8F3F1` | `#3DB394` / `#10302A` | `success`, `success-bg`, `success-text` |
| Warning / bg | `#C58425` / `#F9F3E9` | `#E0A445` / `#33270F` | `warning`, `warning-bg`, `warning-text` |
| Error / bg | `#D84D57` / `#FBEDEE` | `#EC6F78` / `#3A1A1E` | `error`, `error-bg`, `error-text` |

Status colours carry a label and a dot or icon. They never rely on colour alone, and are never reused as chart series colours.

Dark mode uses its own selected steps rather than an automatic inversion. Text on status backgrounds uses the `*-text` tokens, which meet WCAG AA.

## Service & chart palette (validated)
The three services and categorical chart slots share one fixed order, never cycled:

| Slot | Service | Light | Dark |
|---|---|---|---|
| 1 | Local shipping | `#1769AA` | `#3B86CC` |
| 2 | International shipping | `#0E9384` | `#34B08A` |
| 3 | Passenger rides | `#7A5AF8` | `#9B86F5` |

Validated with the dataviz palette validator against the card surfaces (`#FFFFFF` and `#0E1D2B`) for lightness band, chroma, CVD separation and contrast. Chart rules:
- Only one Y axis per chart. Money and counts are never mixed; subscription revenue gets its own chart.
- 2px lines, 4px rounded bar ends, 2px gaps between bars.
- Hover tooltip on every chart.
- A legend whenever there are two or more series, plus a "عرض كجدول" table view toggle on every chart.
- Sparse small integer series switch from areas to columns.

## Shape, elevation, spacing
- Radius: cards 16px (`.kh-card`), controls 12px, pills full. Elevation is a 1px border plus a very soft shadow only on overlays. No gradients on surfaces, no glassmorphism.
- Spacing scale: Tailwind 4px grid. Page padding is 12px on mobile, 20px on small screens and 32px on desktop (`lg`); card padding is 20px.

## Components (selected)
| Component | Notes |
|---|---|
| `PageHeader` | Breadcrumbs, icon chip, title, description, badges (Proposed / Pending DEC), actions |
| `DataTable` | Sortable headers with `aria-sort`, URL-synced paging, row tone, and a mobile card layout below `md` |
| `FilterBar` | Search, filter selects, export button in one row above the table |
| `StatusBadge` | Typed maps for every domain status (request, shipment, ride, trip, verification, tracking, package, subscription, report, delivery issue) |
| `ProposedBadge` / `PendingDecisionBadge` | Separate proposed admin capabilities from confirmed SRS rules and mark open SRS decisions (DEC-xx) |
| `ConfirmDialog` / `FormDialog` | Mutation errors also shown inline (`role="alert"`), because MUI hides content outside an open modal from assistive tech |
| `DetailDrawer` | Opens from the end side (left in RTL) |
| `SchematicMap` | Illustrative SVG map, labelled "خريطة توضيحية · بيانات تجريبية MOCK". Static last-known points only, no simulated movement |

## Motion
- Motion for React: page entrance (fade + 8px rise), the sidebar active indicator (`layoutId`), toasts and counters.
- Login visual: an infinite dashed route, location pins with pulse rings and SMIL travellers along the curved road. It animates only transform, opacity and stroke-dashoffset.
- `prefers-reduced-motion` turns off travellers, parallax, the counter animation (`MotionConfig reducedMotion="user"`) and CSS keyframes.

## Accessibility
- Skip link and landmarks (`nav` for the main menu and breadcrumbs).
- Every icon button has an `aria-label`, plus visible focus rings.
- Live-region toasts; tables have captions.
- Arabic labels on all form controls; contrast meets AA for text tokens.
