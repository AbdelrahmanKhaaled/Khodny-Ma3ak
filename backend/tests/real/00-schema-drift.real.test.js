// REAL MySQL: the disposable test database (official migrations + pending Phase 04 proposal, applied by the
// harness) must match prisma/schema.prisma exactly. Runs FIRST (file name) while no test connections exist.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { blockedDb } from './helpers.js';

describe('Schema consistency (real MySQL test database)', { skip: blockedDb }, () => {
  test('test database has zero drift from schema.prisma (only the harness fixture table differs)', () => {
    const t0 = Date.now();
    const r = spawnSync('npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script', {
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL }, encoding: 'utf8', shell: true, timeout: 180_000,
    });
    assert.equal(r.status, 0, `exit ${r.status} after ${Date.now() - t0}ms: ${r.stderr}`);
    const statements = r.stdout.split(';').map((s) => s.replace(/--.*$/gm, '').trim()).filter(Boolean);
    assert.deepEqual(statements, ['DROP TABLE `test_fixture_items`'], r.stdout);
  });

  test('applied migrations and the pending proposal are additive and do not touch earlier tables', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const migDir = new URL('../../prisma/migrations/', import.meta.url);
    const dirs = readdirSync(migDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    assert.deepEqual(dirs.map((d) => d.replace(/^\d+_/, '')), ['infrastructure', 'identity_access', 'captains_verification']);
    const files = [...dirs.map((d) => new URL(`${d}/migration.sql`, migDir)), new URL('../../prisma/proposals/003_captains_verification.sql', import.meta.url)];
    for (const f of files) {
      const sql = readFileSync(f, 'utf8');
      assert.ok(!/\bDROP\s+(TABLE|COLUMN|INDEX|FOREIGN)|\bTRUNCATE\b|\bDELETE\s+FROM\b/i.test(sql), `${f.pathname} contains destructive statements`);
      for (const line of sql.split('\n').filter((l) => l.startsWith('ALTER TABLE'))) assert.match(line, /ADD CONSTRAINT/, line);
    }
    // The official 03b migration is byte-identical to the reviewed proposal (generated SQL + CHECK block).
    const migration = readFileSync(files[2], 'utf8');
    assert.equal(migration, readFileSync(files[3], 'utf8'), '03b migration differs from the reviewed proposal');
    assert.equal((migration.match(/^CREATE TABLE/gm) ?? []).length, 13);
    assert.equal((migration.match(/CHECK \(/g) ?? []).length, 6);
    assert.ok(!/CREATE TABLE `(users|captain_profiles|services|transport_methods|vehicle_types)`/.test(migration), 'existing tables untouched');
    // Phase 04 PROPOSAL (test DB only): 10 new tables, FKs and CHECKs only, never touching existing tables.
    const p4 = readFileSync(new URL('../../prisma/proposals/004_trips_pricing_terms.sql', import.meta.url), 'utf8');
    assert.ok(!/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bMODIFY\b|\bRENAME\b/i.test(p4), 'Phase 04 proposal contains destructive statements');
    assert.equal((p4.match(/^CREATE TABLE/gm) ?? []).length, 10);
    assert.equal((p4.match(/CHECK \(/g) ?? []).length, 11);
    for (const line of p4.split('\n').filter((l) => l.startsWith('ALTER TABLE'))) assert.match(line, /ADD CONSTRAINT/, line);
    const created = [...p4.matchAll(/^CREATE TABLE `(\w+)`/gm)].map((m) => m[1]);
    assert.deepEqual(created.sort(), ['terms_documents', 'trip_cargo_capacity', 'trip_commission_acknowledgements', 'trip_commission_assessments', 'trip_seat_capacity', 'trip_service_price_versions', 'trip_services', 'trip_status_history', 'trips', 'user_terms_acceptances']);
  });
});
