# Requirements Traceability

Maps SRS requirements (business source of truth) to where the dashboard reflects them and how they were verified.

Verification column:
- **E2E** = Playwright test in `tests/e2e`.
- **Unit** = Vitest test (`src/**/*.test.ts`).
- **Visual** = checked on the saved screenshots in `docs/screenshots`.
- **Code** = enforced by types or the mock service.

| SRS ref | Requirement | Implementation | Verification |
|---|---|---|---|
| §1–3, BR-004 | Exactly three primary services; trips are separate entities | `ServiceType` union of 3; trips module separate; service badges/colours fixed | Code, Unit (seed), Visual |
| BR-001..003, FR-NEG-* | Captain proposes, customer accepts/counters; price agreement precedes final confirmation | Negotiations stepper and offer history; separate "price agreed" and "awaiting final confirmation" stages | Visual (09-negotiations) |
| BR-004/005, FR-NEG-010 | Revenue only from captain subscriptions; no transport checkout or commission | No payment UI anywhere; agreed price is informational; revenue analytics only for subscriptions, labelled illustrative | Visual (13, 19) |
| BR-006..009 | Public transport shipping without a car; rides need a registered vehicle | Trip kinds; ride trips require vehicle; vehicle section only when rides enabled | Unit (seed integrity), Visual (03, 05) |
| BR-010/011, FR-DSH-005 | Trip status independent from booking/shipment status | Separate status maps and badges; trip detail lists bookings with their own statuses | Visual (05-trip-TR-2041) |
| BR-012..014 | Delivered only after code verification; no code for rides | Shipment lifecycle path; ride type has no receiver/code fields | Code, Visual (07, 08) |
| NFR-SEC-04, FR-OTP-002 | Delivery code secret; no unrestricted bypass | Codes never stored or rendered ("••••"); delivery-issue drawer has no confirm-delivery action; re-issue is a logged request | E2E (`delivery issues never expose…`) |
| BR-015..018, FR-TRACK-* | Tracking free, shipment-specific, consented, ends after delivery; no continuous captain or passenger tracking | Tracking center with six states; ended tracking hides position; schematic map labelled MOCK, static points, no movement | Visual (10-tracking), Code |
| BR-019/020, FR-PKG-001, UC-013 | Packages activated by admins, not purchased, do not cover transport | Activation dialog (validation, one active package per customer, suspended customers blocked); no price fields; disclaimer | E2E (`package activation…`) |
| FR-AUTH-007/008 | Admin reviews identity, approves or requests completion | Verification queue; synthetic document; checklist gating approval; request completion with missing items | E2E (`identity verification…`) |
| BR-023 | Publishing needs verified + active subscription | Eligibility mark derived in `services/domain/rules.ts` | Unit (seed), Visual (02, 03) |
| BR-021, NFR-PRV-01, DEC-11 | Contact/receiver data hidden unless authorised | Masked by default; reveal requires `shipments.receiver` / `customers.manage` and is audited | Visual (07), Code |
| BR-026, FR-CHAT-002 | Conversations read-only after completion; no unrestricted access | Support shows metadata only; content only for report-linked conversations with `support.conversations`; audited | Visual (17-support), Code |
| FR-DSH-006 | Follow reports and operational failures | Reports module (create with links, assign, priority, status, resolution) | E2E (`report creation…`) |
| FR-TRV-005, DEC-13 | Platform-restricted categories | Category "restricted" flag editable as a proposal with pending badge | Visual (18), E2E (master data) |
| FR-SRCH-007 | Discovery banners | Master data → banners using approved images | Visual |
| NFR-AUD-01 | Audit of sensitive actions | Every mock mutation appends to the audit log; Admins → audit log with filters/CSV | E2E (navigation), Visual |
| Appendix A | Reuse TR-2041, TR-2057, KM-10245, KM-10252, RD-3104, RD-3109 | Seed contains them with the SRS scenarios | Unit (seed), E2E (navigation detail routes) |
| §3.3, §12, DEC-18 | No admin UI designed in SRS | Whole console is a proposal; proposed capabilities marked "مقترح" | Visual |
| Out of scope | No customs, airline integration, paid ads, real GPS/OTP/payment/notifications | None implemented; settings → integrations "not connected" | Visual (21-settings) |

## Pending decisions surfaced (not resolved)
DEC-01 (usage without package), DEC-02 (subscription activation/pricing/payment), DEC-04 (confirmation authority/timeout), DEC-05 (offer expiry), DEC-06 (delivery-code re-issue/fallback), DEC-07 (capacity reservation), DEC-09 (cancellation authority), DEC-10 (tracking retention/stale threshold), DEC-12 (verification provider/policy), DEC-13 (restricted categories), DEC-15 (counter-offer limits). Each appears as a disabled control or a "DEC-xx معلّق" badge where it would otherwise have to be decided. See `BUSINESS_DECISIONS.md`.
