# CLAUDE.md — Khodny Maak (خدني معاك) Admin Dashboard

Frontend-only admin console (Arabic-first, RTL) running on interconnected mock data. No backend, database, GPS, payment, OTP or real notifications.

## Commands
```bash
npm install
npm run dev            # Vite dev server
npm run typecheck      # tsc -b (strict)
npm run lint           # eslint
npm test               # vitest unit tests (src/**/*.test.ts)
npm run build          # typecheck + production build → dist/
npm run test:e2e       # Playwright functional tests (starts/reuses dev server on :5179)
npm run test:screens   # Playwright screenshots at 5 viewports → docs/screenshots/
```
Demo login: `admin@khodnymaak.com` / `Demo@12345`. This is simulated auth, not production security.

## Sources of truth
- Business: `references/requirements/Khodny_Maak_SRS_Arabic.pdf` (summarised in `docs/PROJECT_ANALYSIS.md`, `docs/BUSINESS_DECISIONS.md`).
- Visual: Figma PDF exports in `references/figma/`. Tokens live in `src/theme/tokens.ts`.
- `references/` is confidential. Never import from it, copy it to `public/`, or commit it (it is git-ignored and denied to the dev server).

## Non-negotiable product rules
- Exactly three services: local shipping, international shipping, passenger rides. Trips are independent entities, not a service.
- Trip status is independent of booking/shipment status. Price agreement and final confirmation are separate steps.
- Revenue comes only from captain subscriptions: no commissions and no in-app transport payment. Customer packages are admin-activated, never purchased, and never cover transport.
- Rides have no receiver and no delivery code. Rides require a registered vehicle; public transport is shipping only.
- Tracking is per shipment, free and consented, and ends after delivery. No continuous captain tracking, no passenger tracking, no simulated movement. Maps are labelled illustrative/MOCK.
- Never display or store delivery codes/OTPs. There is no admin "mark delivered" bypass.
- Conversations: metadata only. Content only when report-linked, with `support.conversations`, and audited.
- Do not resolve pending SRS decisions (DEC-xx) in the UI. Show them disabled with `PendingDecisionBadge`, and mark proposed admin features with `ProposedBadge`.

## Code conventions
- Data access only through `services` (contracts in `src/services/contracts`). Mutations go through `useAction` (toast + invalidate). Derive every statistic from the mock DB.
- List pages: `useListQuery` (URL state) + `usePaged` + `DataTable` + `FilterBar` + `ExportButton list/params`.
- Gate UI with `useCan()` / `Can` / route `RequirePerm`, using the same permission keys as `Permission` in `src/types/domain.ts`.
- Strings live in `src/i18n/ar.ts` (shared vocab) or inline Arabic for page-specific copy. Wrap IDs, emails and phones in `Ltr`/`IdText` (`<bdi dir="ltr">`).
- Styling:
  - MUI components are styled through the theme or `sx`, because emotion styles beat Tailwind layers.
  - Layout uses Tailwind logical utilities (`ms/me/ps/pe/start/end`), never `left/right`.
  - Colours come from tokens only (`bg-card`, `text-ink-2`, `border-line`…).
- MUI 9 RTL quirks:
  - Drawer `anchor="right"` renders on the physical left (end side).
  - Use `slotProps` (not `InputProps`).
- Charts: `components/charts/Charts.tsx`. One axis per chart, fixed series order, legend for 2+ series, table toggle.
- Dialog mutations pass `error={mutation.error}` so failures are announced inside the modal.
- Respect reduced motion (`MotionConfig reducedMotion="user"`, `useReducedMotion`).

## Mock layer
- DB: `src/mocks/seed.ts` (deterministic) → `src/mocks/db.ts`, persisted in `localStorage["khodny-admin-db-v3"]`. Bump the key when the seed shape changes.
- Error simulation: `localStorage["khodny-simulate-errors"]="1"` (also available in the account menu and Settings → Demo).
- Reused SRS IDs: TR-2041, TR-2057, KM-10245, KM-10252, RD-3104, RD-3109 (plus CU-5001, CP-1001…).

## Do not
- Deploy, commit or push without explicit approval.
- Add real integrations (GPS, payment, OTP/SMS, push), customs or airline features, or paid advertising.
- Claim tests passed without running them. Screenshots must be produced by `npm run test:screens`.
