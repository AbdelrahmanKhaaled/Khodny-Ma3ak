import { toSkipTake } from '../../utils/pagination.js';

/** The ONLY module code that touches the master-data tables. */
export function createMasterDataRepository() {
  return {
    async list(db, def, where, page) {
      const delegate = db[def.model];
      const [items, total] = await Promise.all([
        delegate.findMany({ where, orderBy: [...def.orderBy, { id: 'asc' }], ...toSkipTake(page) }),
        delegate.count({ where }),
      ]);
      return { items, total };
    },
    findById: (db, def, id) => db[def.model].findUnique({ where: { id } }),
    create: (db, def, data) => db[def.model].create({ data }),
    update: (db, def, id, data) => db[def.model].update({ where: { id }, data }),
    findCountry: (db, id) => db.country.findUnique({ where: { id }, select: { id: true } }),
    findGovernorate: (db, id) => db.governorate.findUnique({ where: { id }, select: { id: true, countryId: true } }),
  };
}
