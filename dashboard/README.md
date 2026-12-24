# خدني معاك — لوحة الإدارة (Khodny Maak Admin Dashboard)

> **Monorepo note:** this app now lives in dashboard/. Shared docs are in [../docs](../docs), the backend in [../backend](../backend). Run commands from this folder.


An Arabic-first (RTL), responsive admin console for Khodny Maak, a platform that connects customers with travellers ("captains") for **local shipping, international shipping and passenger rides**. It is a complete frontend running on realistic, interconnected **dummy data**. Its service layer is ready to be swapped for a real backend.

> ⚠️ **Demo build.**
> - Authentication is simulated in the browser and is not production security.
> - All people, documents, locations and prices are fictional.
> - There is no backend, database, GPS, payment, OTP or real notification integration.

## Quick start
```bash
npm install
npm run dev
# open http://localhost:5173/login
```
Demo credentials: **admin@khodnymaak.com** / **Demo@12345**. There is also a "استخدام بيانات الدخول التجريبية" button on the login page.

## Scripts
| Script | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check + production build (`dist/`) |
| `npm run preview` | Serve the production build |
| `npm run typecheck` / `npm run lint` | Strict TS / ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Functional end-to-end tests (Playwright) |
| `npm run test:screens` | Verification screenshots at 1920×1080, 1440×900, 1280×800, 768×1024 and 390×844 → `docs/screenshots/` |

First Playwright run: `npx playwright install chromium`.

## What's inside
- **Animated login:** the original logo, the approved road illustration, an infinite location-pin and curved-road animation (reduced-motion aware), remember me, a simulated forgot-password flow, validation, error and loading states, and a branded preloader.
- **App shell:**
  - Collapsible RTL sidebar with grouped navigation and a shipping submenu.
  - Topbar with global search, a command palette (Ctrl/⌘ K), notification center, light/dark theme and an account menu (role preview, error simulation, demo reset, logout).
  - Breadcrumbs, a mobile drawer and page transitions.
- **Overview:** data-derived KPIs, analytics, service mix, growth, subscriptions, completion rates, an illustrative tracking snapshot, queues, activity and quick actions.
- **20 modules:**
  - Customers, Captains, Identity Verification, Trips.
  - Local and International Shipping, Passenger Rides, Requests and Negotiations.
  - Customer Packages, Captain Subscriptions, Tracking Center, Delivery Verification Issues.
  - Reports and Complaints, Ratings, Notifications, Support and Conversations.
  - Master Data, Analytics (CSV export), Administrators and RBAC, Settings.
  - Details are in [`docs/ADMIN_MODULES.md`](../docs/ADMIN_MODULES.md).

## Connecting a backend
Set `VITE_API_MODE=api` and `VITE_API_BASE_URL` (see `.env.example`), then implement the endpoints used by `src/services/api`, which mirror the contracts in `src/services/contracts`. Permissions shown in the UI must be enforced on the server. See [`docs/FRONTEND_ARCHITECTURE.md`](../docs/FRONTEND_ARCHITECTURE.md).

## Documentation
| Doc | Content |
|---|---|
| [PROJECT_ANALYSIS](../docs/PROJECT_ANALYSIS.md) | Sources inspected, extracted assets, domain summary |
| [BUSINESS_DECISIONS](../docs/BUSINESS_DECISIONS.md) | Confirmed rules, proposed capabilities, pending SRS decisions |
| [REQUIREMENTS_TRACEABILITY](../docs/REQUIREMENTS_TRACEABILITY.md) | SRS → implementation → verification |
| [ADMIN_MODULES](../docs/ADMIN_MODULES.md) | Modules, routes, permissions, demo roles |
| [DESIGN_SYSTEM](../docs/DESIGN_SYSTEM.md) | Tokens, chart palette, components, motion, a11y |
| [FRONTEND_ARCHITECTURE](../docs/FRONTEND_ARCHITECTURE.md) | Folder structure, data flow, integration |
| [QA_CHECKLIST](../docs/QA_CHECKLIST.md) | What was tested and how |
| [FINAL_IMPLEMENTATION_REPORT](../docs/FINAL_IMPLEMENTATION_REPORT.md) | Results, limitations, backend requirements |

## Confidential references
`references/` (SRS, Figma exports, designs, original logo) is git-ignored, blocked from the dev server and never bundled. Only the unchanged logo and approved images extracted from the exports live in `src/assets/`.
