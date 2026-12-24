/**
 * Database client lifecycle. The Prisma client is created lazily (first use) so the app can start,
 * report liveness, and report "not ready" honestly when the database is missing or unreachable.
 * Prisma 7 requires a driver adapter; MySQL 8 uses @prisma/adapter-mariadb.
 */
export function parseDatabaseUrl(url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')),
  };
}

export function createDatabase(env, logger) {
  const url = env.isTest && env.TEST_DATABASE_URL ? env.TEST_DATABASE_URL : env.DATABASE_URL;
  let client;

  async function getClient() {
    if (!url) throw new Error('DATABASE_URL is not configured');
    if (!client) {
      const [{ PrismaClient }, { PrismaMariaDb }] = await Promise.all([
        import('@prisma/client'),
        import('@prisma/adapter-mariadb'),
      ]);
      const adapter = new PrismaMariaDb({
        ...parseDatabaseUrl(url),
        connectionLimit: env.DATABASE_POOL_SIZE,
        connectTimeout: env.READINESS_TIMEOUT_MS,
        // Session time zone = UTC. Without it MySQL column defaults (CURRENT_TIMESTAMP) and NOW() use the
        // server's local zone (Egypt Standard Time here) while Prisma writes UTC, which would shift
        // available_at/created_at by hours. Verified in tests/real (utc defaults test).
        timezone: 'Z',
      });
      client = new PrismaClient({ adapter });
    }
    return client;
  }

  return {
    isConfigured: Boolean(url),
    getClient,
    /** Read-only connectivity probe. Resolves true or throws. */
    async check() {
      const prisma = await getClient();
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
    async disconnect() {
      if (!client) return;
      try {
        await client.$disconnect();
      } catch (err) {
        logger.warn({ err }, 'database disconnect failed');
      } finally {
        client = undefined;
      }
    },
  };
}