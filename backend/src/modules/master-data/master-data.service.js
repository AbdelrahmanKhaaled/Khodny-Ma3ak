import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { RESOURCES } from './master-data.resources.js';
import { createMasterDataRepository } from './master-data.repository.js';
import { MASTER_DATA_EVENTS } from './master-data.events.js';

const isUnique = (err) => err?.code === 'P2002';

export function createMasterDataService({ audit, bus }) {
  const repo = createMasterDataRepository();

  function resource(name) {
    const def = RESOURCES[name];
    if (!def) throw ApiError.notFound('Unknown master-data resource');
    return def;
  }

  function parse(schema, input) {
    const r = schema.safeParse(input);
    if (!r.success) throw ApiError.validation(r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return r.data;
  }

  /** Parent integrity for the geography hierarchy (FKs alone would give a 500/409 without context). */
  async function checkParents(tx, name, data, existing) {
    if (name === 'governorates' && data.countryId && !(await repo.findCountry(tx, data.countryId))) throw ApiError.validation([{ path: 'countryId', message: 'country not found' }]);
    if (name === 'cities') {
      const countryId = data.countryId ?? existing?.countryId;
      if (data.countryId && !(await repo.findCountry(tx, data.countryId))) throw ApiError.validation([{ path: 'countryId', message: 'country not found' }]);
      if (data.governorateId) {
        const g = await repo.findGovernorate(tx, data.governorateId);
        if (!g) throw ApiError.validation([{ path: 'governorateId', message: 'governorate not found' }]);
        if (g.countryId !== countryId) throw ApiError.validation([{ path: 'governorateId', message: 'governorate belongs to another country' }]);
      }
    }
  }

  return {
    resource,

    /** Public lookups for other modules (captains, vehicles, verification). Returns active and inactive rows. */
    findByCodes: (db, name, codes) => db[resource(name).model].findMany({ where: { code: { in: codes } } }),
    findById: (db, name, id) => repo.findById(db, resource(name), id),
    findManyByIds: (db, name, ids) => db[resource(name).model].findMany({ where: { id: { in: ids } } }),

    /** Public: active items only (and active parents). */
    async listPublic(db, name, filters, page) {
      const def = resource(name);
      const f = parse(def.filters, filters);
      return repo.list(db, def, { ...def.publicWhere(), ...f }, page);
    },

    /** Admin: all items, optional isActive filter. */
    async listAdmin(db, name, { isActive, ...filters }, page) {
      const def = resource(name);
      const f = parse(def.filters, filters);
      return repo.list(db, def, { ...f, ...(isActive === undefined ? {} : { isActive }) }, page);
    },

    async get(db, name, id) {
      const def = resource(name);
      const item = await repo.findById(db, def, parse(z.uuid(), id));
      if (!item) throw ApiError.notFound('Item not found');
      return item;
    },

    async create(tx, name, input, ctx) {
      const def = resource(name);
      if (!def.create) throw new ApiError(405, 'Items of this resource cannot be created', { code: 'MASTERDATA_FIXED_SET' });
      const data = parse(def.create, input);
      await checkParents(tx, name, data);
      let item;
      try {
        item = await repo.create(tx, def, data);
      } catch (err) {
        if (isUnique(err)) throw new ApiError(409, 'An item with the same code or name already exists', { code: 'MASTERDATA_DUPLICATE' });
        throw err;
      }
      await audit.record(tx, { action: 'masterdata.created', resourceType: def.entity, resourceId: item.id, metadata: { resource: name, data } }, ctx);
      await bus.publish(tx, { type: MASTER_DATA_EVENTS.itemChanged, aggregate: { type: def.entity, id: item.id }, correlationId: ctx.correlationId, payload: { resource: name, itemId: item.id, change: 'created' } });
      return item;
    },

    async update(tx, name, id, input, ctx) {
      const def = resource(name);
      const data = parse(def.update, input);
      if (!Object.keys(data).length) throw ApiError.validation([{ path: '', message: 'nothing to update' }]);
      const existing = await repo.findById(tx, def, parse(z.uuid(), id));
      if (!existing) throw ApiError.notFound('Item not found');
      await checkParents(tx, name, data, existing);
      let item;
      try {
        item = await repo.update(tx, def, existing.id, data);
      } catch (err) {
        if (isUnique(err)) throw new ApiError(409, 'An item with the same code or name already exists', { code: 'MASTERDATA_DUPLICATE' });
        throw err;
      }
      const changed = Object.fromEntries(Object.keys(data).map((k) => [k, { from: existing[k], to: item[k] }]));
      await audit.record(tx, { action: 'masterdata.updated', resourceType: def.entity, resourceId: item.id, metadata: { resource: name, changed } }, ctx);
      await bus.publish(tx, { type: MASTER_DATA_EVENTS.itemChanged, aggregate: { type: def.entity, id: item.id }, correlationId: ctx.correlationId, payload: { resource: name, itemId: item.id, change: 'updated' } });
      return item;
    },
  };
}
