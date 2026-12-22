# Project Analysis — Khodny Maak Admin Dashboard

## Sources inspected

| Reference | Method | Result |
|---|---|---|
| `references/requirements/Khodny_Maak_SRS_Arabic.pdf` (63 pp, v1.0) | Full text extraction (`pdftotext -enc UTF-8`), read end-to-end | Business source of truth. FR/BR/AC/DEC/NFR identifiers extracted. |
| `references/dashboard-designs/dashboard-v1.png`, `dashboard-v2.png` | Visual review | Inspiration only (KPI row, service donut, weekly bars, live activity, verification queue, quick actions, map panel, branded banner). |
| `references/figma/foundations-components/*` (13 PDFs) | Rasterised with pdf.js in Chromium + text extraction | Color/type tokens, nav pills, request/execution/tracking chips, capacity summary, delivery-code entry, discovery banners, transport badges, icon set (line icons ≈ Lucide). |
| `references/figma/customer/*` (17 PDFs) | Rasterised + text extraction | Flows: discovery, offer/booking, orders, chat, packages (admin-activated), international, shipment lifecycle, rides (60/55/50 price paths), live tracking. |
| `references/figma/captain/*` (14 PDFs) | Rasterised + text extraction | Flows: registration + identity, home (verified / under-review / subscription-required states), trip creation (car / public transport / international), requests, negotiation, confirmation, execution, problems, location sharing. |
| `references/branding/Application Logo.svg` | Inspected; it wraps a single embedded PNG (1774×887, transparent) | Used **unchanged** (`src/assets/brand/logo.svg`, byte-identical copy). Dark-navy wordmark → always placed on a light container. |

### Extracted approved assets
Embedded rasters were extracted from the PDFs (pdf.js operator list) and converted to WebP without retouching (only a 2.5% inset crop to drop baked rounded corners):
- `road-landscape.webp` ← *V2 Assets · Approved Backgrounds*
- `banner-local-shipping|international|ride|public-transport|captain-international.webp` ← *CR · Discovery Banners*

### Limitations / inaccessible material
- Figma files themselves (file key in SRS) were not accessed — only the supplied PDF exports. Figma MCP was not used (no file URL supplied).
- Several Figma PDFs export Arabic text with broken glyph order; visual rendering was used instead.
- `04 · Icons (T4-A)` and `Frame 1` are icon sheets (Iconsax-style line icons). Lucide React is used as the closest licensed equivalent; no icon was redrawn.
- SRS states no admin UI was designed (§3.3, §12, DEC-18). All admin screens are therefore **proposed** designs derived from business rules.

## Product summary (from SRS)
Marketplace connecting customers with travelers ("captains") already making trips. Three services only: **local shipping** (private car or public transport), **international shipping** (traveler, usually by air), **passenger rides** (seats in a registered car). Trips are independent entities that host multiple bookings. Revenue = **captain subscriptions** only; no transport checkout; customer packages are **administratively activated** privileges that do not cover transport cost. Tracking is free, per-shipment, consented by the captain per shipment, and ends after delivery verification.

## Admin capabilities required by SRS §12
| Capability | SRS link | Status in SRS |
|---|---|---|
| Activate / edit / cancel customer packages | FR-PKG-001, BR-019, UC-013 | Confirmed (details pending DEC-01, DEC-18) |
| Review captain identity documents, approve or request completion | FR-AUTH-007/008 | Confirmed (policy pending DEC-12) |
| Manage captain subscriptions & publishing eligibility | FR-SUB-001, UC-014 | Pending DEC-02 |
| Follow reports & operational failures | FR-DSH-006 | Partially confirmed |
| Handle delivery-code verification failures | FR-OTP-002 | Pending DEC-06 |
| Manage platform restricted categories | FR-TRV-005 | Pending DEC-13 |
| Manage discovery banner content | FR-SRCH-007 | Proposed |

Everything else in the dashboard (RBAC, analytics, notifications composer, master data, settings…) is a **proposed** admin capability and is labelled as such in `BUSINESS_DECISIONS.md` and in-app via "مقترح" badges where it could be mistaken for a confirmed rule.

## Key domain states (SRS §8)
- Trip: upcoming → ongoing → completed | cancelled (completion manual, DEC-08).
- Request/negotiation: new → negotiating (awaiting captain/customer) → price agreed → awaiting final confirmation → confirmed; terminal: rejected, cancelled by customer, confirmation failed, insufficient capacity.
- Shipment execution (12 stages): confirmed → awaiting pickup → ready for pickup → picked up → in transit → arrived → awaiting delivery confirmation → verifying → delivered; terminal: pickup failed, delivery failed, cancelled. Wrong code → back to awaiting delivery confirmation.
- Ride: confirmed → upcoming → ongoing → completed; terminal: cancelled, failed to complete. No delivery code, no receiver.
- Tracking: not started, updating, last known, paused, unavailable (e.g. flight), ended.
- Captain verification: under review → verified | needs completion → under review. Eligibility = verified + subscribed.
- Customer package: active → near expiry → expired | active → exhausted; separate: no package.

## Mock identifiers reused (SRS Appendix A)
TR-2041 (Cairo→Alexandria, car, 3 seats, 15 kg), TR-2057 (Cairo→Riyadh), TR-2063 (Cairo→Mansoura, train, 5 kg / 2 pcs), KM-10245 (8 kg, 60→56, delivered), KM-10252 (in transit on TR-2041 while trip ongoing), KM-10260 (papers on TR-2063), KM-20455 & KM-20318 (international), RD-3104 (2 riders, counter-offer), RD-3109 (confirmed at 60), RD-3115 (3 seats → insufficient capacity).
