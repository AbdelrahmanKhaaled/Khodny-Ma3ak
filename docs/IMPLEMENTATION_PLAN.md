# Implementation Plan

Status keys: ✅ done · 🔄 in progress · ⏳ todo

| # | Phase | Tasks | Status |
|---|---|---|---|
| 1 | Analysis | Read SRS, render Figma PDFs, extract tokens/assets, document decisions | ✅ |
| 2 | Foundations | Vite + TS strict + MUI RTL + Tailwind v4 + tokens + i18n + utils | ✅ |
| 3 | Mock domain | Types, seeded interconnected datasets, persistent mock DB, service contracts, mock services, API adapters | ✅ |
| 4 | Auth & shell | Animated login, forgot-password demo, preloader, protected routes, sidebar, topbar, breadcrumbs, command palette, notifications, mobile nav | ✅ |
| 5 | Overview | KPIs, charts, schematic tracking map, queues, activity, quick actions | ✅ |
| 6 | Modules | 20 admin modules (see ADMIN_MODULES.md) | ✅ |
| 7 | Quality | Responsive, dark mode, a11y, reduced motion | ✅ |
| 8 | QA | typecheck, lint, unit tests, Playwright e2e + screenshots at 5 viewports | ✅ |
| 9 | Docs | All docs + final report | ✅ |

## Key technical decisions
- Single mock DB (`src/mocks/db.ts`) seeded deterministically (mulberry32) and persisted to `localStorage` (`khodny-admin-db-v3`). "Demo reset" re-seeds it.
- Every page reads through `services/index.ts` → contract interfaces. `VITE_API_MODE=api` swaps in HTTP adapters.
- Statistics are always derived from the DB; there are no hard-coded KPI numbers.
- RBAC uses permission keys. A demo role switcher in the admin menu lets reviewers preview restricted roles.
- Dialog mutation errors are rendered inline as well as in a toast. MUI hides everything outside an open modal from assistive tech.
