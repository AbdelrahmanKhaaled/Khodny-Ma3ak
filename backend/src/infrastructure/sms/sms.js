import { ApiError } from '../../utils/ApiError.js';

/**
 * Provider-agnostic SMS port. Only one method is needed so far: sendOtp({ to, code, purpose }).
 *
 * Adapters (SMS_PROVIDER):
 *   disabled (default, the only one allowed in production until a provider is approved): refuses with
 *            503 OTP_DELIVERY_UNAVAILABLE. Nothing is sent, no code is revealed.
 *   console  (NODE_ENV=development ONLY): writes the code to the local log so a developer can sign in.
 *   memory   (NODE_ENV=test ONLY): keeps messages in memory for tests to read.
 * There is no fixed/test OTP code anywhere: every code is random and single-use. Env validation rejects
 * console/memory outside their environment, and this factory re-checks at runtime (defense in depth).
 *
 * A real provider adapter implements the same sendOtp contract (idempotent per challenge id, no secrets in
 * logs) and is added only after the provider decision (OPEN_DECISIONS).
 */
const mask = (to) => (to ? `${to.slice(0, 5)}***${to.slice(-3)}` : to);

export function createSmsSender(env, logger) {
  if (env.SMS_PROVIDER === 'console') {
    if (env.NODE_ENV !== 'development') throw new Error('console SMS adapter is only allowed in development');
    return {
      kind: 'console',
      async sendOtp({ to, code }) {
        logger.warn({ to: mask(to) }, `[DEVELOPMENT ONLY - never enabled in production] login code: ${code}`);
      },
    };
  }
  if (env.SMS_PROVIDER === 'memory') {
    if (env.NODE_ENV !== 'test') throw new Error('memory SMS adapter is only allowed in tests');
    const outbox = [];
    return {
      kind: 'memory',
      outbox,
      async sendOtp(message) {
        outbox.push({ ...message, at: Date.now() });
      },
      lastCodeFor(to) {
        for (let i = outbox.length - 1; i >= 0; i -= 1) if (outbox[i].to === to) return outbox[i].code;
        return undefined;
      },
    };
  }
  return {
    kind: 'disabled',
    async sendOtp() {
      throw new ApiError(503, 'Login code delivery is not available', { code: 'OTP_DELIVERY_UNAVAILABLE' });
    },
  };
}
