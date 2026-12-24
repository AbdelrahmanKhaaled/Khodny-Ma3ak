import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, link, unlink, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** Storage keys are server-generated: 32 random bytes as 64 lower-case hex chars. Nothing else is accepted. */
export const STORAGE_KEY = /^[a-f0-9]{64}$/;

/**
 * Provider-agnostic private object storage port:
 *   newKey() -> key | put(key, buffer) | get(key) -> buffer | delete(key) | exists(key) | list() -> [{key, mtimeMs}]
 *
 * Local adapter: files under PRIVATE_STORAGE_DIR (default backend/storage/private, git-ignored, never served:
 * the API has no static routes and blocks /storage paths). Paths are derived ONLY from validated keys
 * (sharded ab/cd/<key>), never from user input, so path traversal is impossible; the resolved path is also
 * checked to stay inside the root. Writes go to a temp file then rename (no partially written objects).
 * Content is already encrypted by the caller (document cipher) before put().
 * An S3-compatible adapter can implement the same port later (private bucket, no public URLs).
 */
export function createLocalPrivateStorage({ rootDir }) {
  const root = path.resolve(rootDir);
  mkdirSync(root, { recursive: true, mode: 0o700 });

  function pathFor(key) {
    if (typeof key !== 'string' || !STORAGE_KEY.test(key)) throw new Error('invalid storage key');
    const p = path.resolve(root, key.slice(0, 2), key.slice(2, 4), key);
    if (!p.startsWith(root + path.sep)) throw new Error('storage path escapes the storage root');
    return p;
  }

  return {
    kind: 'local',
    root,
    newKey: () => randomBytes(32).toString('hex'),
    async put(key, data) {
      const target = pathFor(key);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      const tmp = `${target}.tmp-${randomBytes(6).toString('hex')}`;
      await writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
      try {
        // link() fails with EEXIST instead of replacing: an object is never overwritten (a key collision can
        // therefore never make a later compensation delete someone else's file).
        await link(tmp, target);
      } finally {
        await unlink(tmp).catch(() => {});
      }
    },
    async get(key) {
      return readFile(pathFor(key));
    },
    async delete(key) {
      try {
        await unlink(pathFor(key));
        return true;
      } catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
      }
    },
    async exists(key) {
      try {
        await stat(pathFor(key));
        return true;
      } catch {
        return false;
      }
    },
    /** All stored objects (for the manual orphan report). Temp files are ignored. */
    async list() {
      const out = [];
      for (const a of await readdir(root).catch(() => [])) {
        if (!/^[a-f0-9]{2}$/.test(a)) continue;
        for (const b of await readdir(path.join(root, a)).catch(() => [])) {
          if (!/^[a-f0-9]{2}$/.test(b)) continue;
          for (const f of await readdir(path.join(root, a, b)).catch(() => [])) {
            if (!STORAGE_KEY.test(f)) continue;
            out.push({ key: f, mtimeMs: (await stat(path.join(root, a, b, f))).mtimeMs });
          }
        }
      }
      return out;
    },
  };
}
