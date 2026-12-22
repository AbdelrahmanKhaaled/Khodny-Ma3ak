# Business Decisions

Legend: **Confirmed** = SRS confirmed rule · **Proposed** = admin capability designed for this dashboard, not in SRS · **Pending** = open SRS decision, not resolved by the UI · **Superseded** = removed from active scope.

## Confirmed rules enforced by the UI and mock domain
| ID | Rule | Where enforced |
|---|---|---|
| BR-001..003 | Captain proposes initial price; customer accepts/counters; captain accepts/rejects/new offer; price agreement precedes final confirmation | Negotiations module (offer history, separate "price agreed" and "awaiting final confirmation" stages) |
| BR-004, BR-005, FR-NEG-010 | Revenue only from captain subscriptions; no transport checkout/commission | No payment UI anywhere; agreed price shown as information only; revenue analytics only for subscriptions |
| BR-006..009 | Public transport ships without a car; rides require a registered vehicle; vehicle data only when rides selected | Captain profile shows vehicle section only when rides service enabled; trips on public transport have no seats; validation in mock service |
| BR-010, BR-011, FR-DSH-005 | Trip hosts many bookings; each booking/shipment status independent of trip | Trip detail lists bookings with own statuses; changing a shipment never changes the trip |
| BR-012..014 | Delivered only after code verification; arrival ≠ delivery; no code for rides | Shipment lifecycle; rides have no receiver/code fields at type level |
| BR-015..018, FR-TRACK-* | Tracking free, shipment-scoped, captain consents per shipment, pausing doesn't cancel, ends after delivery | Tracking center shows six states; ended tracking hides position; no continuous captain tracking |
| BR-019, BR-020 | Packages are admin-activated and never cover transport cost | Packages module: activation form, no purchase/price fields, disclaimer |
| BR-021, NFR-PRV-01 | Contact/receiver details hidden unless authorised | Receiver data masked unless role has `shipments.receiver` permission (DEC-11 timing still pending) |
| BR-023 | Captain must be verified + eligible before publishing | Eligibility badge derived from verification + subscription |
| BR-024, BR-025 | Rides start/end explicitly; trip disruption does not auto-cancel bookings | Ride lifecycle; disruption reports do not change booking statuses |
| BR-026, FR-CHAT-002 | Conversations read-only after completion | Support module marks completed conversations read-only |
| NFR-SEC-04 | Delivery code secret | Codes are never stored in mock data or displayed; only attempt outcomes |
| NFR-AUD-01 | Immutable audit of offers, confirmation, pickup, verification, package activation | Audit log entries appended by every mock mutation |

## Proposed admin capabilities (designed here, need product approval)
- Full admin console structure, navigation and RBAC with six demo roles: Super Admin, Operations Manager, Verification Specialist, Customer Support, Subscription Manager, Reports Viewer.
- Account status management (suspend / reactivate customers and captains).
- Report assignment, notes, status workflow (open → in review → awaiting info → resolved → closed).
- Delivery-verification issue review: mark reviewed, link report, escalate, **request code re-issue (logged request only — DEC-06 pending)**. No bypass to "delivered".
- Review moderation for reported ratings (keep / hide).
- Notification composer (in-app only, mock send) and templates.
- Support conversation access **only for report-linked conversations** and only with `support.conversations` permission; others show metadata.
- Master data CRUD (countries, governorates, cities, transport methods, vehicle types, shipment categories, platform-restricted categories, discovery banners).
- Analytics + CSV export; subscription revenue charts use **illustrative mock prices**.
- Settings pages: values are proposals stored locally; pending-policy fields are disabled with their DEC reference.

## Pending SRS decisions — not resolved by the UI
| DEC | Topic | UI treatment |
|---|---|---|
| DEC-01 | Usage without a package (free limit / unlimited / blocked) | Settings shows options disabled, marked pending; no gating implemented |
| DEC-02 | Subscription activation timing, pricing, payment provider, renewal | Plans show "illustrative" prices; activation is a manual admin action labelled proposed; no payment provider |
| DEC-03 | Pricing unit (per shipment / kg / passenger / booking) | Prices displayed as plain agreed amounts |
| DEC-04 | Final confirmation authority & timeout | Stage shown; admin cannot confirm on behalf of parties |
| DEC-05 | Offer expiry | Not implemented; setting disabled |
| DEC-06 | Delivery-code generation/channel/expiry/attempts/fallback | Only outcomes shown; re-issue is a logged request |
| DEC-07 | Capacity reservation timing | Capacity summary shows confirmed vs requested; no reservation logic |
| DEC-08 | Trip completion with open bookings | Trip remains ongoing; manual |
| DEC-09 | Cancellation authority & compensation | Admin cannot cancel bookings; reports record disruption only |
| DEC-10 | Location sharing retention / stale threshold | Setting disabled; "last known" shown with timestamp |
| DEC-11 | Receiver/customer data visibility timing | Masked by default, permission-gated reveal for admins (logged) |
| DEC-12 | Identity verification provider/policy | Manual review workflow (proposed) |
| DEC-13 | Restricted categories (platform list) | Category flag editable as proposal |
| DEC-14 | Settlement of transport cost | Out of app; informational only |
| DEC-15 | Counter-offer limits | Not enforced |
| DEC-16 | Chat availability window | Read-only after completion only |
| DEC-17 | Customer email mandatory? | Email optional in customer data |
| DEC-18 | Admin operational scope & UI | This dashboard is the proposal |
| DEC-19/20 | Naming of public-transport traveler; transport subtype mandatory | Subtype optional |

## Superseded — never activated
- On-demand location request / captain approval / one-time snapshot (customer §10) → replaced by free live tracking.
- Customer package purchase & payment screens; "subscribe to continue" gates (pending, not active).
- LEGACY frames 143:1554, 143:1568.
