# Admin Modules

Legend for the **Basis** column:
- **C** = confirmed SRS requirement.
- **P** = proposed admin capability (marked "مقترح" in the UI).
- **D** = depends on a pending SRS decision (marked "DEC-xx معلّق").

| # | Module | Route(s) | Permission | Main features | Basis |
|---|---|---|---|---|---|
| 0 | Overview | `/` | `overview.view` | 12 KPIs derived from data with deltas and sparklines; bookings by service (stacked) with service mix donut; growth; subscription bars (illustrative revenue); completion rates; illustrative tracking snapshot; verification queue; recent requests; incidents; activity; quick actions; 7d/30d/90d/12m range; KPI CSV | P |
| 1 | Customers | `/customers`, `/customers/:id` | `customers.view` / `.manage` | Search; status/package/city filters; sort; CSV export. Detail tabs: bookings, shipments, rides, package, reports. Suspend/reactivate with reason; audited phone reveal | C (accounts) + P (status mgmt) |
| 2 | Captains | `/captains`, `/captains/:id` | `captains.view` / `.manage` | Filters: verification, service, transport, subscription, eligibility. Eligibility = verified + subscribed. One account can offer several services. Vehicle shown only for rides. Trips/requests/ratings/reports tabs; suspend | C |
| 3 | Identity verification | `/verification` | `verification.view` / `.review` | Status queue tabs; synthetic watermarked document; 4-point checklist gating approval; start review → approve / request completion (missing items); notes; history | C (FR-AUTH-007/008), D (DEC-12 policy) |
| 4 | Trips | `/trips`, `/trips/:id` | `trips.view` | Domestic car / public transport / international tabs. Trip status independent of bookings. Capacity summary (DEC-07). Bookings, shipments and rides on the trip; timeline; "report disruption" link | C |
| 5 | Local shipping | `/shipments/local`, `/shipments/:id` | `shipments.view` (+ `.receiver`) | 12-stage lifecycle path; tracking panel; masked receiver with audited reveal; delivery attempts show **outcomes only**, code never shown; offers; rating | C |
| 6 | International shipping | `/shipments/international` | `shipments.view` | Destination country and category filters. Shipping only — no customs, no airline integration | C |
| 7 | Passenger rides | `/rides`, `/rides/:id` | `rides.view` | Seats/passengers; no receiver and no delivery code (enforced at type level); no passenger tracking | C |
| 8 | Requests & negotiations | `/negotiations`, `/negotiations/:id` | `negotiations.view` | Stage cards and tabs; drawer with stepper, offer history and capacity. Price agreement and final confirmation shown as **separate** steps. Admin cannot confirm on behalf of parties (DEC-04) | C + D (DEC-04/05/15) |
| 9 | Customer packages | `/packages` | `packages.view` / `.manage` | Admin activation (validated form, deep link from customer); extend; deactivate; templates CRUD. No purchase or price fields; does not cover transport cost | C (BR-019/020) + D (DEC-01) |
| 10 | Captain subscriptions | `/subscriptions` | `subscriptions.view` / `.manage` | Status cards; illustrative revenue; plans CRUD; activate (proposed), renew, suspend/resume. The only revenue source | C (BR-004/005) + D (DEC-02) |
| 11 | Tracking center | `/tracking` | `tracking.view` | Six tracking states; illustrative map labelled MOCK; per-shipment panel; tracking ends after delivery; no continuous captain or passenger tracking; no simulated movement | C + D (DEC-10) |
| 12 | Delivery verification issues | `/delivery-issues` | `delivery.view` / `.review` | Unresolved by default; status/notes; **re-issue request is logged only**; link report; explicit "no bypass" notice; secret codes never exposed | P + D (DEC-06) |
| 13 | Reports & complaints | `/reports`, `/reports/:id` | `reports.view` / `.manage` | Create with entity links (trip/shipment/ride/customer/captain/request); assign; priority; status workflow with resolution; notes; linked conversation | C (FR-DSH-006) + P (workflow) |
| 14 | Ratings & reviews | `/ratings` | `ratings.view` / `.moderate` | Summary, distribution, by service; hide/keep flagged reviews | P |
| 15 | Notifications | `/notifications` | `notifications.view` / `.send` | Compose (audience, specific IDs, schedule, preview, audience size); templates CRUD. In-app only, simulated | P |
| 16 | Support & conversations | `/support` | `support.view` / `.conversations` | Metadata list for everyone. Message content **only** for report-linked conversations, only with `support.conversations`, and each read is audited. Read-only after completion | P (C for read-only rule) |
| 17 | Master data | `/master-data` | `masterdata.view` / `.manage` | Countries, governorates, cities, transport methods (fixed by SRS; rename/toggle only), vehicle types, shipment categories (restricted flag DEC-13), discovery banners (approved images). Delete is refused when the item is in use | P + D (DEC-13) |
| 18 | Analytics & reports | `/analytics` | `analytics.view` / `.export` | 9 sections × 4 ranges; summary tiles, time series, distribution, detail table; functional CSV export | P |
| 19 | Administrators & RBAC | `/admins?tab=admins\|roles\|audit` | `admins.view` / `.manage`, `audit.view` | Admin CRUD with enable/disable (AD-01 and self protected); 6 demo roles plus custom roles; 36-permission matrix (Super Admin locked); immutable audit log with filters and CSV | P (DEC-18) |
| 20 | Settings | `/settings?tab=…` | `settings.view` / `.manage` | 10 sections with validation, dirty state, save/undo. Pending-decision controls (DEC-01/02/04/05/09/10/12) shown disabled. Integrations all "not connected". Demo tab: credentials note, error simulation, demo reset | P + D |
| — | Profile | `/profile` | session | Own account summary and role permissions | P |

## Demo roles
| Role | Scope |
|---|---|
| Super Admin (مدير عام) | Everything; permissions locked; can preview other roles |
| Operations Manager (مدير العمليات) | Customers/captains (view + manage), trips, shipments (with receiver reveal), rides, negotiations, tracking, delivery issues, reports, ratings moderation, support conversations (report-linked) |
| Verification Specialist (أخصائي التحقق) | Captains (view), identity verification review, trips and reports (view) |
| Customer Support (دعم العملاء) | Operations read access, delivery-issue review, reports management, report-linked conversations, packages (view) |
| Subscription Manager (مدير الاشتراكات والباقات) | Captain subscriptions and plans, customer package activation, analytics (view) |
| Reports Viewer (مشاهد التقارير) | Read-only overview, analytics with CSV export, and lists of customers, captains, trips, shipments, rides, reports, ratings, subscriptions and packages |
