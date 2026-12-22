# Frontend Architecture

## Stack
React 19 · Vite 8 · TypeScript 6 (strict) · MUI 9 (RTL via emotion + stylis-plugin-rtl) · Tailwind CSS 4 · Motion 15 · React Router 8 · Zustand 5 · TanStack Query 5 · React Hook Form 7 + Zod 4 · Recharts 3 · Lucide React · Vitest · Playwright.

## Layout of `src/`
| Folder | Purpose |
|---|---|
| `app/` | `App.tsx` (router + toaster), `providers.tsx` (RTL emotion cache, MUI theme, QueryClient, MotionConfig `reducedMotion="user"`, `<html>` dir/lang/theme sync) |
| `assets/` | Original logo (`brand/logo.svg`, byte-identical) and approved images extracted from the Figma exports (`images/*.webp`) |
| `components/` | `ui/` (Badge, Layout, Overlays, Text, Logo) · `data/` (DataTable, Filters, ExportButton, PillTabs, RangeToggle) · `charts/` (Charts, StatCard) · `domain/` (SchematicMap, Timeline, CapacityPanel, OfferHistory, RequestStepper) · `feedback/` (Preloader, States, Toaster) |
| `layouts/` | `AppShell`, `Sidebar`, `Topbar`, `CommandPalette`, `NotificationCenter` |
| `features/<module>/` | One folder per admin module (pages + module-local components). Every page is lazy-loaded |
| `routes/` | `router.tsx` (lazy routes + permission guards), `guards.tsx` (`RequireAuth`, `RequirePerm`, `Can`), `nav.ts` (sidebar/command-palette source) |
| `services/contracts/` | Typed service interfaces (`Services`), list params/paging, `ServiceError` |
| `services/mock/` | Async mock implementations (latency, optional error simulation, audit log) |
| `services/api/` | HTTP adapters implementing the same contracts (`VITE_API_MODE=api`) |
| `services/domain/` | Pure business rules shared by services (eligibility, derived statuses) |
| `mocks/` | Seeded, interconnected Arabic dataset (`seed.ts`, deterministic PRNG) and the persistent mock DB (`db.ts`) |
| `store/` | Zustand: `authStore` (demo session, roles, `useCan`, view-as role), `uiStore` (theme, sidebar, palette), `toastStore` |
| `hooks/` | `useListQuery` (URL-synced search/filter/sort/page), `usePaged`, `useAction` (mutation + toast + invalidation), `useMasterData`, `useAdminNames` |
| `theme/` | `tokens.ts` (single source of colour/radius/shadow tokens, light + dark), `muiTheme.ts` |
| `i18n/` | Central Arabic dictionary (`ar.ts`) and `t`/`useT` |
| `utils/` | Formatting (Arabic locale, Latin digits, bidi-safe), masking, CSV |
| `styles/` | Tailwind entry, CSS variables, keyframes, helpers (`.ltr-run`, `.tabular`, `.kh-card`) |
| `types/` | Domain model (`domain.ts`) |

## Data flow
```
Page ─► TanStack Query ─► services (contracts) ─► mock adapter ─► mock DB (localStorage)
                                              └► api adapter (fetch) when VITE_API_MODE=api
Mutation ─► useAction ─► service ─► DB mutate + audit ─► invalidateQueries() ─► every derived view refreshes
```
- **Single source of truth:** all KPIs, badges, counts and charts are derived from the same DB at query time. Nothing is hard-coded.
- **Persistence:** `localStorage["khodny-admin-db-v3"]`. `Demo reset` (account menu or Settings → Demo) re-seeds.
- **Error simulation:** `localStorage["khodny-simulate-errors"]="1"` makes ~35% of calls fail, so loading/error/retry states can be reviewed. Queries retry automatically; the auth guard retries role loading and then offers a retry screen instead of logging the user out.
- **URL state:** list search, filters, sort, page, tab and drawer selection live in the query string, so views can be shared and survive a refresh. Deep links: `/packages?action=activate&customer=CU-…`, `/reports?action=new&link=trip:TR-2041`, `/verification?captain=CP-…`, `/tracking?shipment=KM-…`, `/delivery-issues?issue=…`, `/negotiations/:id`.

## Backend integration
1. Implement the endpoints listed in `services/api/index.ts` (same names/shapes as the contracts).
2. Set `VITE_API_MODE=api` and `VITE_API_BASE_URL` (see `.env.example`).
3. Replace demo auth with real auth (token in httpOnly cookie, server-side RBAC). The UI permission checks (`useCan`) are cosmetic and **must be enforced by the server**.
4. Masked data reveals (receiver phone, customer phone) and report-linked conversation reads must be authorised and audited server-side.

## Routing & permissions
Every route is wrapped by `RequireAuth` (session + roles) and `RequirePerm` (permission key). Sidebar entries, command-palette pages, buttons and actions are hidden or disabled with the same keys. Super Admin can preview any role via *Account menu → معاينة كدور* (UI-only).

## Code splitting
Each page is a lazy chunk; vendor code is split into `react`, `mui`, `charts`, `motion` and `vendor` chunks (`vite.config.ts`). Reference material in `references/` is never imported, is denied to the dev server (`server.fs.deny`) and is git-ignored, so it cannot reach `dist/`.

## RTL & bidi
- `<html dir="rtl" lang="ar">`; MUI `direction: 'rtl'` + RTL emotion cache; Tailwind logical utilities (`ms/me/ps/pe/start/end`).
- Identifiers, emails, phone numbers, codes and mixed Latin runs are wrapped in `<bdi dir="ltr">` (`Ltr`, `IdText`) so they never reorder.
- Charts render inside `dir="ltr"` with a reversed X axis and right-hand Y axis, so time still flows right-to-left visually while Recharts' geometry stays correct.
