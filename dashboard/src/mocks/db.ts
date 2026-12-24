/** In-browser demo database: seeded once, mutations persisted to localStorage, resettable. */
import type { AuditEntry } from '@/types/domain';
import { createSeed } from './seed';
import { DB_VERSION, type Database } from './schema';

const KEY = `khodny-admin-db-v${DB_VERSION}`;
let db: Database | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let actorProvider: () => string = () => 'AD-01';

const storage = (): Storage | undefined => (typeof window !== 'undefined' ? window.localStorage : undefined);

function load(): Database | null {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Database;
    return parsed.version === DB_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

export function getDb(): Database {
  if (!db) {
    db = load() ?? createSeed();
    persistNow();
  }
  return db;
}

function persistNow() {
  try {
    storage()?.setItem(KEY, JSON.stringify(db));
  } catch {
    /* storage quota or privacy mode — demo continues in memory */
  }
}

export function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 150);
}

/** Apply a mutation and persist it. */
export function mutate<T>(fn: (d: Database) => T): T {
  const result = fn(getDb());
  persist();
  return result;
}

export function resetDb() {
  storage()?.removeItem(KEY);
  db = createSeed();
  persistNow();
}

export const setActorProvider = (fn: () => string) => {
  actorProvider = fn;
};
export const currentActor = () => actorProvider();

/** Immutable audit trail (NFR-AUD-01). */
export function audit(action: string, entity: AuditEntry['entity'], summary: string) {
  const d = getDb();
  d.audit.unshift({ id: `AU-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), actorId: currentActor(), action, entity, summary });
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36).slice(-5).toUpperCase()}`;
