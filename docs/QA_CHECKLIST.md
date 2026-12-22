# QA Checklist

Run on 2026-12-13, Windows 11, Chromium (Playwright 1.66), against the Vite dev server with mock services. ✅ = executed and passed. ➖ = not automated (reason given).

## Static & unit
| Check | Command | Result |
|---|---|---|
| Type check (strict) | `npm run typecheck` | ✅ 0 errors |
| Lint | `npm run lint` | ✅ 0 problems |
| Unit tests (seed integrity, CSV) | `npm test` | ✅ 18/18 |
| Production build | `npm run build` | ✅ code-split chunks; `dist/` contains no PDFs, PNGs or `references` files |

## Functional E2E (`npm run test:e2e`, 29 tests, all ✅ in two consecutive runs)
| Area | Test |
|---|---|
| Auth | Protected route → `/login?next=`; validation error; wrong credentials; demo-credentials button; redirect to `next`; open-redirect ignored; session persists on reload; remember-me off → sessionStorage only; plaintext password not stored; logout and re-protection; forgot-password simulation |
| Security | `/references/**` returns 404 (PDF, logo and an upper-case variant); URL-encoded and `/@fs/` variants were also checked manually with curl |
| Navigation | All 30 routes (including TR-2041, TR-2057, KM-10245, KM-10252, RD-3104, RD-3109 detail pages) render an `h1` with no page or console errors; 404 page; sidebar and shipping submenu; breadcrumbs; command palette Ctrl+K record search → navigation; mobile drawer at 390px with no horizontal overflow |
| Lists | Search syncs to the URL and narrows results; status filter; sort; pagination |
| Package activation | Deep link from customer; required-template validation; success; one-active-package rule (found by test, behaves as designed) |
| Verification workflow | Start review → approve disabled until all 4 checklist items are checked → confirm → verified; synthetic document watermarked |
| Reports | Create a report linked to TR-2041 via deep link → redirected to the new report |
| CSV export | Customers CSV downloads with UTF-8 BOM and rows; analytics section CSV filename |
| Permissions | View as *Reports Viewer* hides "تفعيل باقة" and the verification nav; `/verification` shows access denied; ending the preview restores it |
| Delivery issues | "No bypass" notice; no confirm-delivery action; no code shown |
| Master data | Add a vehicle type; deleting an in-use city is refused with an inline alert in the dialog |
| Settings | Range validation disables save; save persists across reload; DEC-01 controls disabled; demo reset restores the seed value |
| Theme | Dark-mode toggle persists across reload |
| RTL / bidi | `<html dir=rtl lang=ar>`; identifiers rendered inside LTR isolates |
| Reduced motion | `animateMotion` travellers absent under `prefers-reduced-motion: reduce`, present otherwise |
| Resilience | With 35% simulated network errors the requested route is kept and data loads after retries |

## Visual verification (`npm run test:screens`, 7 tests ✅, 121 screenshots)
- `docs/screenshots/{1920x1080,1440x900,1280x800,768x1024,390x844}/`: login plus 21 pages each. Every page is asserted to have **no horizontal overflow** and no runtime errors.
- `docs/screenshots/dark-1440x900/`: login plus 7 key pages in dark theme.
- `docs/screenshots/states/`: collapsed sidebar, command palette, error-simulation run.
- Screenshots were reviewed by eye for the login, overview, verification, shipment detail, tracking, master data, analytics, roles and settings pages across sizes.

## Defects found and fixed during QA
1. Dev server served `/references/**` (the SRS PDF) because `server.fs.deny` does not cover root URLs. Fixed with a blocking middleware (dev + preview) and a regression test.
2. Auth guard redirected to `/login` when role loading failed, losing the deep link. It now retries twice and then shows a retry screen.
3. Errors from dialog mutations (e.g. a master-data delete conflict) were invisible to assistive tech, because MUI marks content outside a modal `aria-hidden`. Errors are now also rendered inline (`role="alert"`) in `ConfirmDialog` and `FormDialog`.
4. Settings overflowed horizontally at 768px and 390px (grid track stretched by the tab strip). Fixed.
5. Verification queue was clipped next to the review panel at 1280–1440px. The queue was made compact, the split view now starts at 1360px, and a row click scrolls to the panel on narrower screens.
6. Role permission count rendered reversed ("36 / 28"). It is now wrapped in an LTR isolate.
7. Analytics time series used a smoothed area for sparse daily counts (implied interpolation). Sparse small-integer series now render as columns, and money is split into its own chart (one-axis rule).
8. Account-menu button had no accessible name on small screens. Added `aria-label`.

## Not automated
- ➖ Screen-reader walkthrough (NVDA/VoiceOver) and full WCAG audit (axe): not run. Landmarks, labels, captions, focus and live regions were implemented and partially covered by role-based selectors.
- ➖ Firefox/WebKit: only Chromium was executed.
- ➖ Performance budgets/Lighthouse: not run. Bundle is code-split; the largest chunk is `charts` (≈134 kB gzip).
