/**
 * Permission and role catalogue (seeded deterministically, see prisma/seed-data.js).
 *
 * Source: the dashboard's `Permission` type and demo roles (dashboard/src/types/domain.ts, mocks/seed.ts),
 * used as a reference only; the dashboard itself is not changed. Adjustments for the APPROVED rules:
 *   - `packages.view` / `packages.manage` are dropped (no customer packages, R-10).
 *   - the admin console and its role set are a PROPOSED capability (SRS DEC-18); roles are marked as
 *     proposed in the docs and can be re-mapped without a migration.
 * Permissions enforced by Phase 03 endpoints: customers.*, captains.*, admins.*, masterdata.*, audit.view.
 * The rest are seeded so later phases do not need a data migration; no endpoint uses them yet.
 */
export const PERMISSIONS = Object.freeze([
  ['overview.view', 'View dashboard overview'],
  ['customers.view', 'View customer accounts'],
  ['customers.manage', 'Suspend/reactivate customer accounts'],
  ['captains.view', 'View captain accounts'],
  ['captains.manage', 'Suspend/reactivate captain accounts'],
  ['verification.view', 'View captain verification queue'],
  ['verification.review', 'Review captain identity verification (never own account)'],
  // Phase 03b, deliberately narrow (not granted to operations/support roles):
  ['verification.documents.view', 'Download private identity/vehicle document content for review (audited)'],
  ['verification.configure', 'Configure document types and requirement policies'],
  ['trips.view', 'View trips'],
  // Phase 04, deliberately narrow (SUPER_ADMIN only until roles are approved, DEC-18):
  ['trips.assessments.view', 'View trip commission assessments and captain acknowledgements'],
  ['terms.manage', 'Create and activate versioned terms metadata (no legal content stored)'],
  ['shipments.view', 'View shipments'],
  ['shipments.receiver', 'Reveal receiver contact data (audited)'],
  ['rides.view', 'View rides'],
  ['negotiations.view', 'View negotiations'],
  ['subscriptions.view', 'View captain subscriptions'],
  ['subscriptions.manage', 'Manage captain subscriptions'],
  ['tracking.view', 'View shipment tracking'],
  ['delivery.view', 'View delivery verification attempts'],
  ['delivery.review', 'Review delivery verification issues (no delivery bypass)'],
  ['reports.view', 'View reports'],
  ['reports.manage', 'Manage reports'],
  ['ratings.view', 'View ratings'],
  ['ratings.moderate', 'Moderate ratings'],
  ['notifications.view', 'View notifications'],
  ['notifications.send', 'Send notifications'],
  ['support.view', 'View support'],
  ['support.conversations', 'Read report-linked conversation content (audited)'],
  ['masterdata.view', 'View master data including inactive items'],
  ['masterdata.manage', 'Create/update/activate/deactivate master data'],
  ['analytics.view', 'View analytics'],
  ['analytics.export', 'Export analytics'],
  ['admins.view', 'View admin accounts, roles and permissions'],
  ['admins.manage', 'Manage admin accounts and role assignments'],
  ['settings.view', 'View settings'],
  ['settings.manage', 'Manage settings'],
  ['audit.view', 'View audit log'],
].map(([code, description]) => Object.freeze({ code, description })));

export const ALL_PERMISSION_CODES = Object.freeze(PERMISSIONS.map((p) => p.code));

export const SUPER_ADMIN = 'SUPER_ADMIN';

export const ROLES = Object.freeze([
  { code: SUPER_ADMIN, name: 'Super Admin', description: 'All permissions, including admin and role management.', permissions: ALL_PERMISSION_CODES },
  {
    code: 'OPERATIONS_MANAGER', name: 'Operations Manager', description: 'Trips, shipments, rides, reports and support.',
    permissions: ['overview.view', 'customers.view', 'customers.manage', 'captains.view', 'captains.manage', 'verification.view', 'trips.view', 'shipments.view', 'shipments.receiver', 'rides.view', 'negotiations.view', 'tracking.view', 'delivery.view', 'delivery.review', 'reports.view', 'reports.manage', 'ratings.view', 'ratings.moderate', 'support.view', 'support.conversations', 'notifications.view', 'notifications.send', 'analytics.view', 'analytics.export', 'masterdata.view', 'subscriptions.view', 'audit.view'],
  },
  {
    code: 'VERIFICATION_SPECIALIST', name: 'Verification Specialist', description: 'Reviews captain identity documents.',
    permissions: ['overview.view', 'captains.view', 'verification.view', 'verification.review', 'verification.documents.view', 'trips.view', 'reports.view'],
  },
  {
    code: 'CUSTOMER_SUPPORT', name: 'Customer Support', description: 'Reports, report-linked conversations and delivery issues.',
    permissions: ['overview.view', 'customers.view', 'captains.view', 'trips.view', 'shipments.view', 'rides.view', 'negotiations.view', 'tracking.view', 'delivery.view', 'delivery.review', 'reports.view', 'reports.manage', 'ratings.view', 'support.view', 'support.conversations', 'notifications.view'],
  },
  {
    code: 'SUBSCRIPTION_MANAGER', name: 'Subscription Manager', description: 'Captain subscriptions (no customer packages).',
    permissions: ['overview.view', 'customers.view', 'captains.view', 'subscriptions.view', 'subscriptions.manage', 'analytics.view', 'notifications.view'],
  },
  {
    code: 'REPORTS_VIEWER', name: 'Reports Viewer', description: 'Read-only indicators and analytics with export.',
    permissions: ['overview.view', 'analytics.view', 'analytics.export', 'customers.view', 'captains.view', 'trips.view', 'shipments.view', 'rides.view', 'reports.view', 'ratings.view', 'subscriptions.view'],
  },
].map((r) => Object.freeze({ ...r, isSystem: true, permissions: Object.freeze([...r.permissions]) })));

// Fail fast if the catalogue references an unknown permission.
for (const r of ROLES) for (const p of r.permissions) if (!ALL_PERMISSION_CODES.includes(p)) throw new Error(`role ${r.code} references unknown permission ${p}`);
