/** The ONLY module code touching captain_services, captain_transport_methods, transport_method_services. */
export function createCaptainsRepository() {
  return {
    activeServices: (db, captainId) => db.captainService.findMany({ where: { captainId, status: 'ACTIVE' }, select: { serviceId: true } }),
    activeTransportMethods: (db, captainId) => db.captainTransportMethod.findMany({ where: { captainId, status: 'ACTIVE' }, select: { transportMethodId: true } }),
    /** Replace a selection set: listed ids become ACTIVE (insert or reactivate), others become REMOVED. */
    async replaceServices(db, captainId, serviceIds) {
      await db.captainService.updateMany({ where: { captainId, status: 'ACTIVE', serviceId: { notIn: serviceIds } }, data: { status: 'REMOVED' } });
      for (const serviceId of serviceIds) {
        await db.captainService.upsert({ where: { captainId_serviceId: { captainId, serviceId } }, create: { captainId, serviceId }, update: { status: 'ACTIVE' } });
      }
    },
    async replaceTransportMethods(db, captainId, ids) {
      await db.captainTransportMethod.updateMany({ where: { captainId, status: 'ACTIVE', transportMethodId: { notIn: ids } }, data: { status: 'REMOVED' } });
      for (const transportMethodId of ids) {
        await db.captainTransportMethod.upsert({ where: { captainId_transportMethodId: { captainId, transportMethodId } }, create: { captainId, transportMethodId }, update: { status: 'ACTIVE' } });
      }
    },
    listCompatibility: (db) => db.transportMethodService.findMany({ orderBy: { createdAt: 'asc' } }),
    findCompatibility: (db, transportMethodId, serviceId) => db.transportMethodService.findUnique({ where: { transportMethodId_serviceId: { transportMethodId, serviceId } } }),
    async shareLockCompatibility(db, transportMethodId, serviceIds) {
      for (const serviceId of [...serviceIds].sort()) {
        await db.$queryRaw`SELECT id FROM transport_method_services WHERE transport_method_id = ${transportMethodId} AND service_id = ${serviceId} LOCK IN SHARE MODE`;
      }
    },
    upsertCompatibility: (db, transportMethodId, serviceId, isActive) =>
      db.transportMethodService.upsert({ where: { transportMethodId_serviceId: { transportMethodId, serviceId } }, create: { transportMethodId, serviceId, isActive }, update: { isActive } }),
  };
}
