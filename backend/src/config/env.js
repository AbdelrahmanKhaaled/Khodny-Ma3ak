import { isIP } from 'node:net';
import { z } from 'zod';

const csv = (value) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const mysqlUrl = z
  .string()
  .refine((v) => {
    try {
      return new URL(v).protocol === 'mysql:';
    } catch {
      return false;
    }
  }, 'must be a valid mysql:// connection URL');

const valkeyUrl = z
  .string()
  .refine((v) => {
    try {
      return ['redis:', 'rediss:'].includes(new URL(v).protocol);
    } catch {
      return false;
    }
  }, 'must be a redis:// or rediss:// (TLS) URL');

const prefix = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'letters, digits, _ and - only');

/** High-entropy secret: at least 32 characters, no surrounding whitespace, not an obvious placeholder. */
const secret = z
  .string()
  .min(32, 'must be at least 32 characters (use 48+ random bytes, base64)')
  .refine((v) => v.trim() === v && !/CHANGE_ME|changeme|secret{2,}/i.test(v), 'looks like a placeholder');

/**
 * Express "trust proxy" must never be a blanket `true` (it would honour client-supplied
 * X-Forwarded-For and let anyone spoof their IP and dodge rate limits).
 * Accepts: false | <hop count> | comma list of IPs/CIDRs/loopback/linklocal/uniquelocal.
 */
function parseTrustProxy(value, ctx) {
  const v = value.trim().toLowerCase();
  if (v === 'false' || v === '0' || v === '') return false;
  if (v === 'true') {
    ctx.addIssue({ code: 'custom', message: 'must be false, a hop count, or a list of trusted proxy addresses (not "true")' });
    return z.NEVER;
  }
  if (/^\d+$/.test(v)) return Number(v);
  const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
  const keywords = new Set(['loopback', 'linklocal', 'uniquelocal']);
  const ok = parts.every((p) => keywords.has(p) || isIP(p.split('/')[0]) !== 0);
  if (!ok) {
    ctx.addIssue({ code: 'custom', message: 'contains an invalid proxy address' });
    return z.NEVER;
  }
  return parts;
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: mysqlUrl.optional(),
    TEST_DATABASE_URL: mysqlUrl.optional(),
    SHADOW_DATABASE_URL: mysqlUrl.optional(),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    READINESS_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(2000),
    CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173').transform(csv),
    BODY_LIMIT: z.string().regex(/^\d+(b|kb|mb)$/i, 'e.g. 100kb').default('100kb'),
    TRUST_PROXY: z.string().default('false').transform(parseTrustProxy),
    SWAGGER_ENABLED: bool.optional(),
    VALKEY_URL: valkeyUrl.optional(),
    VALKEY_CACHE_URL: valkeyUrl.optional(),
    VALKEY_QUEUE_URL: valkeyUrl.optional(),
    TEST_VALKEY_URL: valkeyUrl.optional(),
    VALKEY_REQUIRED: bool.optional(),
    VALKEY_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
    VALKEY_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(1500),
    VALKEY_TLS_REJECT_UNAUTHORIZED: bool.default(true),
    VALKEY_KEY_PREFIX: prefix.default('khodny'),
    QUEUE_PREFIX: prefix.default('khodny-queue'),
    QUEUE_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    QUEUE_BACKOFF_MS: z.coerce.number().int().min(10).max(600000).default(2000),
    QUEUE_KEEP_COMPLETED_SECONDS: z.coerce.number().int().min(0).default(86400),
    QUEUE_KEEP_COMPLETED_COUNT: z.coerce.number().int().min(0).default(5000),
    QUEUE_KEEP_FAILED_SECONDS: z.coerce.number().int().min(0).default(1209600),
    QUEUE_KEEP_FAILED_COUNT: z.coerce.number().int().min(0).default(10000),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(50).default(1000),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
    OUTBOX_LEASE_MS: z.coerce.number().int().min(1000).default(30000),
    OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
    OUTBOX_BACKOFF_BASE_MS: z.coerce.number().int().min(10).default(1000),
    OUTBOX_BACKOFF_MAX_MS: z.coerce.number().int().min(100).default(300000),
    IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(48),
    IDEMPOTENCY_LOCK_MS: z.coerce.number().int().min(1000).default(30000),
    RATE_LIMIT_STORE: z.enum(['auto', 'valkey', 'memory']).default('auto'),
    RATE_LIMIT_FAIL_MODE: z.enum(['closed', 'open']).default('closed'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10_000),

    // ---- Authentication (Phase 03). Secrets are required by the API process (checked when the auth module
    // is built), not by the worker. Never commit real values.
    AUTH_JWT_SECRET: secret.optional(),
    AUTH_HMAC_SECRET: secret.optional(),
    AUTH_JWT_ISSUER: z.string().min(3).max(100).default('khodny-maak'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    MOBILE_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(180).default(30),
    ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
    REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
    REGISTRATION_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
    // OTP parameters are DEC-06 (pending): these are configurable PROPOSED defaults, not approved values.
    OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(6),
    OTP_TTL_SECONDS: z.coerce.number().int().min(30).max(1800).default(300),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    OTP_RESEND_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
    OTP_MAX_SENDS_PER_WINDOW: z.coerce.number().int().min(1).max(50).default(5),
    OTP_SEND_WINDOW_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
    // SMS provider is pending (no paid integration). disabled = OTP requests answer 503.
    SMS_PROVIDER: z.enum(['disabled', 'console', 'memory']).default('disabled'),
    PHONE_DEFAULT_REGION: z.string().regex(/^[A-Z]{2}$/).default('EG'),
    PHONE_ALLOWED_REGIONS: z.string().default('EG').transform((v) => csv(v).map((r) => r.toUpperCase())),
    // Argon2id (OWASP minimum m=19 MiB, t=2, p=1 enforced).
    ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).max(1048576).default(65536),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).max(10).default(3),
    ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(8).default(1),
    // ---- Private documents (Phase 03b). Encryption at rest is required by NFR-SEC-05. ----
    PRIVATE_STORAGE_DIR: z.string().min(1).optional(),
    /** 32 random bytes, base64. Required by the API process (checked when the documents module is built). */
    DOCUMENT_ENCRYPTION_KEY: z.string().optional().refine((v) => v === undefined || Buffer.from(v, 'base64').length === 32, 'must be 32 bytes encoded as base64'),
    DOCUMENT_ENCRYPTION_KEY_ID: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/).default('k1'),
    DOCUMENT_MAX_BYTES: z.coerce.number().int().min(1024).max(26_214_400).default(5_242_880),
    DOCUMENT_ALLOWED_MIME_TYPES: z.string().default('image/jpeg,image/png,application/pdf').transform(csv)
      .refine((list) => list.every((m) => ['image/jpeg', 'image/png', 'application/pdf'].includes(m)), 'only image/jpeg, image/png, application/pdf are supported'),
    DOCUMENT_UPLOAD_RATE_MAX: z.coerce.number().int().min(1).default(30),
    DOCUMENT_UPLOAD_RATE_WINDOW_MS: z.coerce.number().int().min(1000).default(3_600_000),
    // ---- Trips and pricing (Phase 04). Currency scope is pending (DEC-B11): EGP is the configurable default. ----
    /** ISO 4217 codes accepted for trip prices. All supported currencies use 2 minor-unit decimals. */
    SUPPORTED_CURRENCIES: z.string().default('EGP').transform(csv)
      .refine((list) => list.length > 0 && list.every((c) => /^[A-Z]{3}$/.test(c)), 'comma-separated ISO 4217 codes'),
    DEFAULT_CURRENCY: z.string().regex(/^[A-Z]{3}$/).default('EGP'),
    ADMIN_MAX_FAILED_LOGINS: z.coerce.number().int().min(3).max(20).default(5),
    ADMIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  })
  .superRefine((env, ctx) => {
    const dbName = (u) => { try { return new URL(u).pathname; } catch { return ''; } };
    for (const other of ['TEST_DATABASE_URL', 'SHADOW_DATABASE_URL']) {
      if (env.DATABASE_URL && env[other] && dbName(env.DATABASE_URL) === dbName(env[other]) && new URL(env.DATABASE_URL).host === new URL(env[other]).host) {
        ctx.addIssue({ code: 'custom', path: [other], message: 'must point to a different database than DATABASE_URL' });
      }
    }
    // Development/test OTP adapters can never be enabled outside their environment (no production bypass).
    if (env.SMS_PROVIDER === 'console' && env.NODE_ENV !== 'development') {
      ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'console adapter is allowed only with NODE_ENV=development' });
    }
    if (env.SMS_PROVIDER === 'memory' && env.NODE_ENV !== 'test') {
      ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'memory adapter is allowed only with NODE_ENV=test' });
    }
    if (env.AUTH_JWT_SECRET && env.AUTH_HMAC_SECRET && env.AUTH_JWT_SECRET === env.AUTH_HMAC_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['AUTH_HMAC_SECRET'], message: 'must differ from AUTH_JWT_SECRET' });
    }
    if (!env.SUPPORTED_CURRENCIES.includes(env.DEFAULT_CURRENCY)) {
      ctx.addIssue({ code: 'custom', path: ['DEFAULT_CURRENCY'], message: 'must be one of SUPPORTED_CURRENCIES' });
    }
    if (!env.PHONE_ALLOWED_REGIONS.includes(env.PHONE_DEFAULT_REGION)) {
      ctx.addIssue({ code: 'custom', path: ['PHONE_DEFAULT_REGION'], message: 'must be one of PHONE_ALLOWED_REGIONS' });
    }
    if (env.NODE_ENV === 'production') {
      if (!env.DOCUMENT_ENCRYPTION_KEY) {
        ctx.addIssue({ code: 'custom', path: ['DOCUMENT_ENCRYPTION_KEY'], message: 'required in production (documents are encrypted at rest)' });
      }
      if (!env.AUTH_JWT_SECRET || !env.AUTH_HMAC_SECRET) {
        ctx.addIssue({ code: 'custom', path: ['AUTH_JWT_SECRET'], message: 'AUTH_JWT_SECRET and AUTH_HMAC_SECRET are required in production' });
      }
      if (!env.DATABASE_URL) {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'required in production' });
      }
      if (env.RATE_LIMIT_STORE === 'memory') {
        ctx.addIssue({ code: 'custom', path: ['RATE_LIMIT_STORE'], message: 'process-local rate limiting is not allowed in production' });
      }
      if (!(env.VALKEY_QUEUE_URL ?? env.VALKEY_URL) || !(env.VALKEY_CACHE_URL ?? env.VALKEY_URL)) {
        ctx.addIssue({ code: 'custom', path: ['VALKEY_URL'], message: 'VALKEY_URL (or both VALKEY_CACHE_URL and VALKEY_QUEUE_URL) required in production' });
      }
      if (env.CORS_ALLOWED_ORIGINS.includes('*')) {
        ctx.addIssue({ code: 'custom', path: ['CORS_ALLOWED_ORIGINS'], message: 'wildcard origin is not allowed in production' });
      }
    }
  })
  .transform((env) => ({
    ...env,
    SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? env.NODE_ENV !== 'production',
    VALKEY_CACHE_URL: env.VALKEY_CACHE_URL ?? env.VALKEY_URL,
    VALKEY_QUEUE_URL: env.VALKEY_QUEUE_URL ?? env.VALKEY_URL,
    VALKEY_REQUIRED: env.VALKEY_REQUIRED ?? env.NODE_ENV === 'production',
    isProduction: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
  }));

export class EnvValidationError extends Error {
  constructor(issues) {
    super(`Invalid environment configuration: ${issues.join('; ')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/**
 * Validate a raw environment map. Pure: never reads process.env, never prints values
 * (error messages list variable names only, so secrets cannot leak into logs).
 */
export function parseEnv(raw) {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`));
  }
  return Object.freeze(result.data);
}

/** Load .env (when present) and validate process.env. Used only by entry points. */
export async function loadEnv() {
  await import('dotenv/config');
  return parseEnv(process.env);
}