// Guarded helpers for the REAL-service test run. They only ever touch TEST_DATABASE_URL.
import { readFileSync, readdirSync } from 'node:fs';
import { parseDatabaseUrl } from '../../src/infrastructure/database/prisma.js';

export const INFRA_TABLES = ['outbox_events', 'processed_events', 'idempotency_keys'];
/** Phase 03b tables (migration 20261223160704_captains_verification), children before parents. */
export const CAPTAIN_TABLES = [
  'verification_status_history', 'verification_review_items', 'verification_review_notes', 'verification_requests',
  'document_versions', 'documents', 'document_requirements', 'document_requirement_policies', 'document_types',
  'vehicles', 'captain_transport_methods', 'captain_services', 'transport_method_services',
];
/** Phase 04 proposal tables, children before parents. trips <-> trip_commission_assessments reference each other
 * (current_assessment_id), so deletes null that column first and drops disable FK checks on one connection. */
export const TRIP_TABLES = [
  'trip_commission_acknowledgements', 'trip_status_history', 'trip_service_price_versions', 'trip_seat_capacity', 'trip_cargo_capacity',
  'trip_services', 'trip_commission_assessments', 'trips', 'user_terms_acceptances', 'terms_documents',
];
/** Phase 03 tables, children before parents (used for deletes/drops). */
export const IDENTITY_TABLES = [
  'audit_logs', 'refresh_tokens', 'user_sessions', 'user_devices', 'otp_challenges', 'user_roles', 'role_permissions',
  'roles', 'permissions', 'customer_profiles', 'captain_profiles', 'admin_profiles', 'users',
  'cities', 'governorates', 'countries', 'services', 'transport_methods', 'shipment_categories', 'vehicle_types',
];
export const FIXTURE_TABLE = 'test_fixture_items';
export const ALL_TEST_TABLES = [...INFRA_TABLES, ...IDENTITY_TABLES, ...CAPTAIN_TABLES, ...TRIP_TABLES, FIXTURE_TABLE];
/** Proposals not yet turned into official migrations (applied to the TEST database only). */
export const PENDING_PROPOSALS = ['004_trips_pricing_terms.sql'];

export const FIXTURE_SQL = `CREATE TABLE \`${FIXTURE_TABLE}\` (
  \`id\` CHAR(36) NOT NULL, \`ref\` VARCHAR(64) NOT NULL, \`actor\` VARCHAR(64) NOT NULL,
  PRIMARY KEY (\`id\`), UNIQUE KEY \`uq_fixture_ref\` (\`ref\`)
) DEFAULT CHARACTER SET utf8mb4`;

/** Refuse anything that is not an explicitly disposable *_test database. */
export function assertDisposable(url) {
  const { database, host } = parseDatabaseUrl(url);
  if (!/_test$/.test(database)) throw new Error(`refusing to touch "${database}": name must end with _test`);
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('refusing to touch a non-local database');
  return database;
}

const split = (sql) => sql.split(/;\s*\r?\n/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

/** Official migrations (in order) followed by the pending PROPOSALS. */
export function schemaStatements() {
  const migDir = new URL('../../prisma/migrations/', import.meta.url);
  const dirs = readdirSync(migDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const statements = [];
  for (const d of dirs) statements.push(...split(readFileSync(new URL(`${d}/migration.sql`, migDir), 'utf8')));
  for (const p of PENDING_PROPOSALS) statements.push(...split(readFileSync(new URL(`../../prisma/proposals/${p}`, import.meta.url), 'utf8')));
  return statements;
}

export async function existingTables(prisma) {
  const rows = await prisma.$queryRawUnsafe('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()');
  return rows.map((r) => String(r.name ?? r.TABLE_NAME));
}

/** Create the schema (+ one fixture table) in an EMPTY disposable test database. */
export async function setupTestSchema(prisma, { forceClean = false } = {}) {
  const have = await existingTables(prisma);
  const ours = ALL_TEST_TABLES.filter((t) => have.includes(t));
  const foreign = have.filter((t) => !ALL_TEST_TABLES.includes(t));
  if (foreign.length) throw new Error(`test database contains unrelated tables (${foreign.join(', ')}); refusing to continue`);
  if (ours.length && !forceClean) throw new Error(`leftover test tables exist (${ours.join(', ')}); re-run with --force-clean to drop only these`);
  await teardownTestSchema(prisma);
  for (const stmt of [...schemaStatements(), FIXTURE_SQL]) await prisma.$executeRawUnsafe(stmt);
}

const ORDERED = () => [FIXTURE_TABLE, ...TRIP_TABLES, ...CAPTAIN_TABLES, ...IDENTITY_TABLES, ...INFRA_TABLES];

/** Drop ONLY the tables this harness creates (children first). One connection, FK checks off for the cycle. */
export async function teardownTestSchema(prisma) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const t of ORDERED()) await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${t}\``);
    } finally {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    }
  }, { timeout: 60_000 });
}

/** Empty every harness table (children first) without dropping it. Test database only. */
export async function emptyTestTables(prisma) {
  const have = await existingTables(prisma);
  // Test-database cleanup only: break the trip <-> assessment cycle and the assessment chain before deleting.
  if (have.includes('trips')) await prisma.$executeRawUnsafe('UPDATE `trips` SET `current_assessment_id` = NULL, `status` = \'DRAFT\', `published_at` = NULL');
  if (have.includes('trip_commission_assessments')) await prisma.$executeRawUnsafe('UPDATE `trip_commission_assessments` SET `previous_assessment_id` = NULL');
  for (const t of ORDERED()) if (have.includes(t)) await prisma.$executeRawUnsafe(`DELETE FROM \`${t}\``);
}
