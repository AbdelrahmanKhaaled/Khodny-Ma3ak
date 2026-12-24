import { Redis } from 'ioredis';

/**
 * Valkey connection manager (works with any Redis-protocol server; BullMQ needs >= 5.0, 6.2+ recommended).
 *
 * Logical clients, each with its own connection and failure behaviour:
 *   cache  - rate limiting + caching. Fails FAST (no offline queue, 1 retry) so callers get a quick,
 *            controlled error and can apply their failure policy. Points at VALKEY_CACHE_URL.
 *   queue  - API-side BullMQ producers (outbox publisher, enqueue). Bounded retries so a request
 *            is not held forever. Points at VALKEY_QUEUE_URL (may be a different server; that server
 *            must use maxmemory-policy noeviction + persistence, see docs/architecture/infrastructure).
 *   worker - BullMQ workers. BullMQ requires maxRetriesPerRequest=null (blocking commands).
 *            Points at VALKEY_QUEUE_URL.
 *
 * Connections are created lazily, named for CLIENT LIST, reconnect with capped exponential backoff,
 * and never log URLs or credentials.
 */
export const ROLES = Object.freeze({ cache: 'cache', queue: 'queue', worker: 'worker' });

export function buildConnectionOptions(env, role, { processName = 'api' } = {}) {
  const url = role === ROLES.cache ? env.VALKEY_CACHE_URL : env.VALKEY_QUEUE_URL;
  if (!url) return null;
  const u = new URL(url);
  const tls = u.protocol === 'rediss:';
  const options = {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) || 0 : 0,
    connectionName: `khodny:${processName}:${role}:${process.pid}`,
    connectTimeout: env.VALKEY_CONNECT_TIMEOUT_MS,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(100 * 2 ** Math.min(times, 6), 5000),
    reconnectOnError: (err) => /READONLY|ETIMEDOUT/.test(err.message),
    ...(tls ? { tls: { servername: u.hostname, rejectUnauthorized: env.VALKEY_TLS_REJECT_UNAUTHORIZED } } : {}),
  };
  if (role === ROLES.cache) {
    return { ...options, enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: env.VALKEY_COMMAND_TIMEOUT_MS };
  }
  if (role === ROLES.queue) {
    return { ...options, maxRetriesPerRequest: 3, commandTimeout: Math.max(env.VALKEY_COMMAND_TIMEOUT_MS, 3000) };
  }
  return { ...options, maxRetriesPerRequest: null, enableReadyCheck: true };
}

const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); }),
  ]).finally(() => clearTimeout(timer));
};

export function createValkey(env, logger, { processName = 'api' } = {}) {
  const clients = new Map();
  let closed = false;

  function client(role) {
    if (closed) throw new Error('valkey manager is closed');
    if (clients.has(role)) return clients.get(role);
    const options = buildConnectionOptions(env, role, { processName });
    if (!options) throw new Error(`valkey ${role} endpoint is not configured`);
    const c = new Redis(options);
    c.on('error', (err) => logger.warn({ role, code: err.code, reason: String(err.message).replace(/\/\/[^@\s]*@/g, '//***@') }, 'valkey client error'));
    c.on('reconnecting', (ms) => logger.warn({ role, delayMs: ms }, 'valkey reconnecting'));
    c.on('ready', () => logger.info({ role }, 'valkey ready'));
    c.on('end', () => logger.info({ role }, 'valkey connection ended'));
    clients.set(role, c);
    c.connect().catch(() => { /* surfaced by the error event; retryStrategy keeps trying */ });
    return c;
  }

  return {
    isConfigured: (role) => Boolean(role === ROLES.cache ? env.VALKEY_CACHE_URL : env.VALKEY_QUEUE_URL),
    /** Shared, lazily created client for a role. */
    client,
    /**
     * Resolve the client once it is usable. A fail-fast client (no offline queue) rejects commands issued
     * while it is still connecting, so wait for 'ready' (bounded); while reconnecting after an outage,
     * fail immediately so callers apply their failure policy without delay.
     */
    async ready(role, timeoutMs = env.VALKEY_CONNECT_TIMEOUT_MS) {
      const c = client(role);
      if (c.status === 'ready') return c;
      if (!['wait', 'connecting', 'connect'].includes(c.status)) throw new Error(`valkey ${role} is not available (${c.status})`);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error(`valkey ${role} not ready within ${timeoutMs}ms`)); }, timeoutMs);
        const onReady = () => { cleanup(); resolve(); };
        const onEnd = () => { cleanup(); reject(new Error(`valkey ${role} connection closed`)); };
        const cleanup = () => { clearTimeout(timer); c.off('ready', onReady); c.off('end', onEnd); };
        c.once('ready', onReady);
        c.once('end', onEnd);
      });
      return c;
    },
    /** BullMQ connection options (BullMQ creates and owns its own connections from this). */
    bullConnection(role) {
      const options = buildConnectionOptions(env, role, { processName });
      if (!options) throw new Error(`valkey ${role} endpoint is not configured`);
      return { ...options, lazyConnect: false };
    },
    /** Bounded liveness probe. Resolves 'up' or throws. */
    async ping(role, timeoutMs = env.READINESS_TIMEOUT_MS) {
      const c = await withTimeout(this.ready(role, timeoutMs), timeoutMs);
      const reply = await withTimeout(c.ping(), timeoutMs);
      if (reply !== 'PONG') throw new Error('unexpected ping reply');
      return 'up';
    },
    /** Warn when the queue server could lose jobs (eviction). Never blocks startup. */
    async auditQueueServer() {
      try {
        const reply = await withTimeout(client(ROLES.queue).config('GET', 'maxmemory-policy'), 2000);
        const policy = reply[1];
        if (policy !== 'noeviction') logger.warn({ policy }, 'valkey queue server must use maxmemory-policy=noeviction');
        return policy;
      } catch {
        logger.info('could not read maxmemory-policy (CONFIG disabled?); verify noeviction manually');
        return null;
      }
    },
    async close() {
      closed = true;
      const open = Array.from(clients.values());
      await Promise.all(
        open.map(async (c) => {
          try {
            await withTimeout(c.quit(), 2000);
          } catch {
            c.disconnect();
          }
        }),
      );
      clients.clear();
    },
  };
}
