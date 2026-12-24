const isUniqueViolation = (err) => err?.code === 'P2002' || err?.code === 'ER_DUP_ENTRY' || /Unique constraint|Duplicate entry/i.test(err?.message ?? '');

/**
 * Consumer deduplication on (event_id, consumer), enforced by the unique index uq_processed_event_consumer.
 *
 * runOnce (transactional consumers): the marker INSERT and the handler's business writes share ONE
 * database transaction. Either both commit or both roll back, so a retry after a crash re-runs the
 * handler exactly when its effects were not persisted. A concurrent duplicate delivery blocks on the
 * unique index until the first transaction finishes, then skips.
 *
 * runExternal (consumers whose effect is outside MySQL, e.g. push/SMS): cannot be atomic with the
 * marker. Order is: check marker -> run side effect (with idempotencyKey = `${eventId}:${consumer}` which
 * the provider MUST honour) -> insert marker. A crash between effect and marker causes a re-run, which
 * is safe only if the provider deduplicates by that key.
 */
export function createProcessedEventRepository() {
  return {
    isUniqueViolation,

    async runOnce(prisma, { eventId, consumer }, handler) {
      try {
        return await prisma.$transaction(async (tx) => {
          await tx.processedEvent.create({ data: { eventId, consumer } });
          const result = await handler(tx);
          return { status: 'processed', result };
        });
      } catch (err) {
        if (isUniqueViolation(err)) return { status: 'duplicate' };
        throw err;
      }
    },

    async runExternal(prisma, { eventId, consumer }, handler) {
      const existing = await prisma.processedEvent.findUnique({ where: { eventId_consumer: { eventId, consumer } } });
      if (existing) return { status: 'duplicate' };
      const result = await handler({ idempotencyKey: `${eventId}:${consumer}` });
      try {
        await prisma.processedEvent.create({ data: { eventId, consumer } });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
      return { status: 'processed', result };
    },
  };
}
