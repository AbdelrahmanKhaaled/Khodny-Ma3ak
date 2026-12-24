import { PERMISSIONS, ROLES } from '../src/modules/access-control/access-control.catalog.js';

/** Exactly the three approved services (names are editable later; codes are permanent). */
export const SERVICES = Object.freeze([
  { code: 'LOCAL_SHIPPING', nameAr: 'شحن محلي', nameEn: 'Local shipping', sortOrder: 1 },
  { code: 'INTERNATIONAL_SHIPPING', nameAr: 'شحن دولي', nameEn: 'International shipping', sortOrder: 2 },
  { code: 'PASSENGER_RIDE', nameAr: 'توصيلة', nameEn: 'Passenger ride', sortOrder: 3 },
]);

/**
 * Only the transport methods the SRS confirms (FR-TRV-002 private vehicle, FR-TRV-003 public transport).
 * The international travel mode ("flight in the designed example", FR-TRV-004) is left to admins, and the
 * service compatibility matrix is NOT seeded (DEC-20).
 */
export const TRANSPORT_METHODS = Object.freeze([
  { code: 'PRIVATE_VEHICLE', nameAr: 'سيارة خاصة', nameEn: 'Private vehicle', requiresVehicle: true },
  { code: 'PUBLIC_TRANSPORT', nameAr: 'مواصلات عامة', nameEn: 'Public transport', requiresVehicle: false },
]);

/**
 * Phase 03b: document TYPES named by the SRS (FR-AUTH-007: national ID card or passport). Seeded only when the
 * Phase 03b tables exist. NO document requirements are seeded: which documents are mandatory is DEC-12 /
 * DEC-B8 / DEC-B12 (pending) and must be configured explicitly through an approved policy.
 */
export const DOCUMENT_TYPES = Object.freeze([
  { code: 'NATIONAL_ID', nameAr: 'بطاقة الرقم القومي', nameEn: 'National ID card', subject: 'CAPTAIN', slots: ['FRONT', 'BACK'] },
  { code: 'PASSPORT', nameAr: 'جواز السفر', nameEn: 'Passport', subject: 'CAPTAIN', slots: ['DATA_PAGE'] },
]);

/**
 * Deterministic, idempotent reference-data seed. Safe to run any number of times:
 *  - permissions/roles: upsert by code (descriptions refreshed); SYSTEM roles are synchronised to the
 *    catalogue: missing links added, unexpected links removed, every removal reported and audited
 *    (no unauthorised access is silently granted or retained). Custom roles are reported, never changed.
 *    Permissions present in the DB but absent from the catalogue are reported (not deleted: roles may use them).
 *  - services/transport methods: created if missing, never overwritten (admins may rename them).
 * It never creates users, passwords or credentials.
 */
export async function seedReferenceData(prisma) {
  const report = { permissions: 0, roles: 0, rolePermissionsAdded: 0, rolePermissionsRemoved: 0, services: 0, transportMethods: 0, documentTypes: 0, drift: [], unknownPermissions: [], customRoles: [] };
  await prisma.$transaction(async (tx) => {
    for (const p of PERMISSIONS) {
      await tx.permission.upsert({ where: { code: p.code }, create: p, update: { description: p.description } });
      report.permissions += 1;
    }
    const permIds = Object.fromEntries((await tx.permission.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]));
    for (const r of ROLES) {
      const role = await tx.role.upsert({
        where: { code: r.code },
        create: { code: r.code, name: r.name, description: r.description, isSystem: r.isSystem },
        update: { name: r.name, description: r.description, isSystem: r.isSystem },
      });
      report.roles += 1;
      const { count } = await tx.rolePermission.createMany({ data: r.permissions.map((code) => ({ roleId: role.id, permissionId: permIds[code] })), skipDuplicates: true });
      report.rolePermissionsAdded += count;
      // SYSTEM roles are owned by the catalogue: permissions not in the catalogue mapping are REMOVED (never
      // silently retained), reported, and audited. Custom (non-system) roles are never touched.
      const current = await tx.rolePermission.findMany({ where: { roleId: role.id }, select: { permissionId: true, permission: { select: { code: true } } } });
      const extra = current.filter((c) => !r.permissions.includes(c.permission.code));
      if (extra.length) {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: { in: extra.map((e) => e.permissionId) } } });
        const codes = extra.map((e) => e.permission.code).sort();
        report.rolePermissionsRemoved += extra.length;
        report.drift.push({ role: r.code, removedPermissions: codes });
        await tx.auditLog.create({ data: { actorType: 'SYSTEM', action: 'access.seed_drift_corrected', resourceType: 'role', resourceId: role.id, outcome: 'SUCCESS', metadata: { role: r.code, removedPermissions: codes } } });
      }
    }
    const catalogue = new Set(PERMISSIONS.map((p) => p.code));
    report.unknownPermissions = (await tx.permission.findMany({ select: { code: true } })).map((p) => p.code).filter((c) => !catalogue.has(c)).sort();
    const systemCodes = new Set(ROLES.map((r) => r.code));
    report.customRoles = (await tx.role.findMany({ select: { code: true, isSystem: true } })).filter((r) => !systemCodes.has(r.code)).map((r) => `${r.code}${r.isSystem ? ' (marked system, not in catalogue)' : ''}`).sort();
    for (const s of SERVICES) {
      await tx.service.upsert({ where: { code: s.code }, create: s, update: {} });
      report.services += 1;
    }
    for (const t of TRANSPORT_METHODS) {
      await tx.transportMethod.upsert({ where: { code: t.code }, create: t, update: {} });
      report.transportMethods += 1;
    }
    const hasDocTypes = Number((await tx.$queryRawUnsafe("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'document_types'"))[0].n) === 1;
    if (hasDocTypes) {
      for (const d of DOCUMENT_TYPES) {
        await tx.documentType.upsert({ where: { code: d.code }, create: d, update: {} });
        report.documentTypes += 1;
      }
    }
  });
  return report;
}
