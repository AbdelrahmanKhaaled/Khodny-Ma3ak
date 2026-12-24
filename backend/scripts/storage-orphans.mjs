// Manual private-storage consistency report (NOT a scheduled job; no automatic retention or deletion).
//
//   node scripts/storage-orphans.mjs                    # dry run: list orphans (files without a DB row) and missing files
//   node scripts/storage-orphans.mjs --delete --min-age-hours 24   # delete ONLY orphans older than the age limit
//
// Orphans can only come from an interrupted upload (file written, DB transaction not committed). Files referenced
// by document_versions are never touched, whatever their review state.
import { parseArgs } from 'node:util';
import { loadEnv } from '../src/config/env.js';
import { createDatabase } from '../src/infrastructure/database/prisma.js';
import { createLocalPrivateStorage } from '../src/infrastructure/storage/private-storage.js';
import { defaultStorageDir } from '../src/modules/documents/index.js';

export async function storageReport({ prisma, storage, minAgeHours = 24, remove = false, now = Date.now() }) {
  const referenced = new Set((await prisma.documentVersion.findMany({ select: { storageKey: true } })).map((r) => r.storageKey));
  const objects = await storage.list();
  const onDisk = new Set(objects.map((o) => o.key));
  const orphans = objects.filter((o) => !referenced.has(o.key));
  const eligible = orphans.filter((o) => now - o.mtimeMs >= minAgeHours * 3600_000);
  const missing = [...referenced].filter((k) => !onDisk.has(k));
  const deleted = [];
  if (remove) for (const o of eligible) if (await storage.delete(o.key)) deleted.push(o.key);
  return { objects: objects.length, referenced: referenced.size, orphans: orphans.map((o) => o.key), eligibleForDeletion: eligible.map((o) => o.key), deleted, missing };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('storage-orphans.mjs')) {
  const { values } = parseArgs({ options: { delete: { type: 'boolean', default: false }, 'min-age-hours': { type: 'string', default: '24' } } });
  const env = await loadEnv();
  const db = createDatabase(env, { warn() {} });
  try {
    const report = await storageReport({
      prisma: await db.getClient(),
      storage: createLocalPrivateStorage({ rootDir: env.PRIVATE_STORAGE_DIR ?? defaultStorageDir() }),
      minAgeHours: Number(values['min-age-hours']),
      remove: values.delete,
    });
    console.log(JSON.stringify({ ...report, mode: values.delete ? 'delete' : 'dry-run' }, null, 2));
  } finally {
    await db.disconnect();
  }
}
