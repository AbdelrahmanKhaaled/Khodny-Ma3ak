// REAL MySQL: Phase 03b closure. Database-level ownership and consistency constraints (defence in depth below the
// application checks). Every violating row is written directly with Prisma/SQL and must be rejected by MySQL.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { blockedDb, realEnv, openDb, cleanTables, TEST_AUTH, uniq } from './helpers.js';

const CHECKS = [
  'chk_vehicles_capacity', 'chk_documents_subject_ref', 'chk_document_versions_current', 'chk_policies_active_key',
  'chk_verification_requests_subject_ref', 'chk_verification_requests_open_key',
];

describe('Phase 03b integrity constraints (real MySQL)', { skip: blockedDb }, () => {
  let db; let prisma; let f;

  const rejects = async (promise, label) => {
    await assert.rejects(promise, (err) => {
      const text = `${err?.code ?? ''} ${err?.message ?? ''} ${JSON.stringify(err?.meta ?? {})}`;
      assert.match(text, /foreign key|constraint|check|P2003|3819|1452|violat/i, `${label}: unexpected error ${text}`);
      return true;
    }, `${label} must be rejected by the database`);
  };

  before(async () => {
    ({ db, prisma } = await openDb(realEnv(TEST_AUTH)));
    await cleanTables(prisma);
    const mkCaptain = async () => {
      const user = await prisma.user.create({ data: { phoneE164: `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` } });
      return prisma.captainProfile.create({ data: { userId: user.id, fullName: `Synthetic Captain ${uniq()}` } });
    };
    const a = await mkCaptain();
    const b = await mkCaptain();
    const vt = await prisma.vehicleType.create({ data: { code: `VT_${uniq()}`, nameAr: 'نوع', nameEn: 'Type' } });
    const vehicleOfB = await prisma.vehicle.create({ data: { captainId: b.id, vehicleTypeId: vt.id, plateNumber: 'X 1', plateNormalized: `X${uniq()}`, model: 'M', seats: 4 } });
    const vehicleOfA = await prisma.vehicle.create({ data: { captainId: a.id, vehicleTypeId: vt.id, plateNumber: 'Y 1', plateNormalized: `Y${uniq()}`, model: 'M', seats: 4 } });
    const captainType = await prisma.documentType.create({ data: { code: `CT_${uniq()}`, nameAr: 'هوية', nameEn: 'ID', subject: 'CAPTAIN', slots: ['FRONT'] } });
    const vehicleType = await prisma.documentType.create({ data: { code: `VD_${uniq()}`, nameAr: 'رخصة', nameEn: 'Licence', subject: 'VEHICLE', slots: ['FRONT'] } });
    const admin = await prisma.user.create({ data: {} });
    const policy = await prisma.documentRequirementPolicy.create({ data: { subject: 'VEHICLE', version: 1, createdById: admin.id } });
    f = { a, b, vehicleOfA, vehicleOfB, captainType, vehicleType, policy };
  });
  after(async () => {
    await cleanTables(prisma);
    await db.disconnect();
  });

  test('all CHECK constraints exist (Prisma does not model them, so drift checks cannot see them)', async () => {
    const rows = await prisma.$queryRawUnsafe('SELECT constraint_name AS name FROM information_schema.check_constraints WHERE constraint_schema = DATABASE()');
    const names = rows.map((r) => String(r.name ?? r.CONSTRAINT_NAME));
    for (const c of CHECKS) assert.ok(names.includes(c), `missing ${c}`);
  });

  test('a document or verification request cannot reference another captain\'s vehicle', async () => {
    await rejects(prisma.document.create({ data: { captainId: f.a.id, subject: 'VEHICLE', vehicleId: f.vehicleOfB.id, subjectRef: f.vehicleOfB.id, documentTypeId: f.vehicleType.id, slot: 'FRONT' } }), 'foreign vehicle document');
    await rejects(prisma.verificationRequest.create({ data: { captainId: f.a.id, subject: 'VEHICLE', vehicleId: f.vehicleOfB.id, subjectRef: f.vehicleOfB.id, openKey: f.vehicleOfB.id, policyId: f.policy.id } }), 'foreign vehicle request');
    // the legitimate owner works
    const ok = await prisma.document.create({ data: { captainId: f.a.id, subject: 'VEHICLE', vehicleId: f.vehicleOfA.id, subjectRef: f.vehicleOfA.id, documentTypeId: f.vehicleType.id, slot: 'FRONT' } });
    assert.ok(ok.id);
  });

  test('document type must match the document subject; subject_ref must match the owner', async () => {
    await rejects(prisma.document.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', subjectRef: f.a.id, documentTypeId: f.vehicleType.id, slot: 'FRONT' } }), 'vehicle type on captain document');
    await rejects(prisma.document.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', subjectRef: f.b.id, documentTypeId: f.captainType.id, slot: 'FRONT' } }), 'subject_ref of another captain');
    await rejects(prisma.document.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', vehicleId: f.vehicleOfA.id, subjectRef: f.a.id, documentTypeId: f.captainType.id, slot: 'FRONT' } }), 'captain document with a vehicle');
    await rejects(prisma.document.create({ data: { captainId: f.a.id, subject: 'VEHICLE', vehicleId: f.vehicleOfA.id, subjectRef: f.a.id, documentTypeId: f.vehicleType.id, slot: 'BACK' } }), 'vehicle document with captain subject_ref');
  });

  test('open_key, current_key, active_key and vehicle capacity invariants', async () => {
    await rejects(prisma.verificationRequest.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', subjectRef: f.a.id, openKey: randomUUID(), policyId: f.policy.id } }), 'open key not equal to subject');
    await rejects(prisma.verificationRequest.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', subjectRef: f.a.id, status: 'APPROVED', openKey: f.a.id, policyId: f.policy.id } }), 'closed request holding the open key');
    const doc = await prisma.document.create({ data: { captainId: f.a.id, subject: 'CAPTAIN', subjectRef: f.a.id, documentTypeId: f.captainType.id, slot: 'FRONT' } });
    const base = { documentId: doc.id, sha256: 'a'.repeat(64), sizeBytes: 100, mimeType: 'image/png', fileExtension: 'png', encKeyId: 'k1', uploadedById: f.a.userId };
    await rejects(prisma.documentVersion.create({ data: { ...base, versionNo: 1, storageKey: 'b'.repeat(64), currentKey: null } }), 'CURRENT version without current key');
    await rejects(prisma.documentVersion.create({ data: { ...base, versionNo: 2, storageKey: 'c'.repeat(64), status: 'SUPERSEDED', currentKey: doc.id } }), 'SUPERSEDED version holding the current key');
    await rejects(prisma.documentRequirementPolicy.create({ data: { subject: 'CAPTAIN', version: 1, status: 'ACTIVE', activeKey: null, createdById: f.a.userId } }), 'ACTIVE policy without active key');
    await rejects(prisma.documentRequirementPolicy.create({ data: { subject: 'CAPTAIN', version: 2, status: 'DRAFT', activeKey: 'CAPTAIN', createdById: f.a.userId } }), 'DRAFT policy holding the active key');
    await rejects(prisma.$executeRawUnsafe('UPDATE vehicles SET seats = 0 WHERE id = ?', f.vehicleOfA.id), 'zero seats');
    await rejects(prisma.$executeRawUnsafe('UPDATE vehicles SET cargo_capacity_kg = -1 WHERE id = ?', f.vehicleOfA.id), 'negative cargo');
  });
});
