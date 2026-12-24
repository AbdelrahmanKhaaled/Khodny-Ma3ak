import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/** Keyed hashing (HMAC-SHA256) with a purpose label so one secret never produces interchangeable digests. */
export function createHasher(secret) {
  if (!secret) throw new Error('AUTH_HMAC_SECRET is required');
  return {
    hmac: (purpose, value) => createHmac('sha256', secret).update(`${purpose}\u0000${value}`).digest('hex'),
  };
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Uniformly random decimal code (crypto.randomInt, no modulo bias). */
export const randomDigits = (length) => Array.from({ length }, () => randomInt(0, 10)).join('');

export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export const maskPhone = (e164) => (e164 ? `${e164.slice(0, 5)}${'*'.repeat(Math.max(0, e164.length - 8))}${e164.slice(-3)}` : null);

/**
 * Phone normalisation to E.164 (FR-AUTH-001). Accepts national or international input, Latin or
 * Arabic-Indic digits. Must be a valid number, in an allowed region, and a mobile-capable type.
 */
export function createPhoneNormalizer(env) {
  return (input) => {
    if (typeof input !== 'string') return null;
    const cleaned = input.normalize('NFKC').trim();
    if (!cleaned || cleaned.length > 32) return null;
    const parsed = parsePhoneNumberFromString(cleaned, env.PHONE_DEFAULT_REGION);
    if (!parsed || !parsed.isValid()) return null;
    if (!env.PHONE_ALLOWED_REGIONS.includes(parsed.country)) return null;
    const type = parsed.getType();
    if (type && !['MOBILE', 'FIXED_LINE_OR_MOBILE'].includes(type)) return null;
    return parsed.number;
  };
}

/**
 * Argon2id password hashing. Parameters come from env (defaults m=64 MiB, t=3, p=1; OWASP minimum
 * m=19 MiB, t=2, p=1 enforced by env validation). Hashes are self-describing (PHC string), so parameter
 * upgrades are applied on the next successful login (needsRehash).
 */
export const PASSWORD_POLICY = Object.freeze({ minLength: 12, maxLength: 128 });

export function createPasswordHasher(env) {
  const options = { type: argon2.argon2id, memoryCost: env.ARGON2_MEMORY_KIB, timeCost: env.ARGON2_TIME_COST, parallelism: env.ARGON2_PARALLELISM };
  let dummyHash;
  return {
    options,
    hash: (password) => argon2.hash(password, options),
    async verify(hash, password) {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    },
    needsRehash: (hash) => argon2.needsRehash(hash, options),
    /** Spend the same time as a real verification when the account does not exist (no user enumeration by timing). */
    async verifyDummy(password) {
      dummyHash ??= await argon2.hash(randomToken(16), options);
      await argon2.verify(dummyHash, password).catch(() => false);
      return false;
    },
  };
}
