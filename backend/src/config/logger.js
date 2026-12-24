import pino from 'pino';

/** Paths whose values must never appear in logs. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.registrationToken',
  '*.currentPassword',
  '*.newPassword',
  'req.body',
  '*.secret',
  '*.otp',
  '*.verificationCode',
  '*.deliveryCode',
  '*.qrToken',
  '*.deliveryToken',
  '*.databaseUrl',
  '*.DATABASE_URL',
];

export function createLogger(env, destination) {
  const options = {
    level: env.LOG_LEVEL,
    base: { service: 'khodny-maak-backend' },
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  if (!env.isProduction && !env.isTest && !destination) {
    options.transport = { target: 'pino-pretty', options: { translateTime: 'SYS:standard' } };
  }
  return destination ? pino(options, destination) : pino(options);
}