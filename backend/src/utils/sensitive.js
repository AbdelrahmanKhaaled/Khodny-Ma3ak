/**
 * Guards for data that must never be persisted in outbox payloads, stored idempotent responses,
 * or logs: credentials, tokens, QR/delivery secrets, payment credentials, private document keys.
 * Matching is by KEY NAME (fail-safe: over-matching is acceptable, under-matching is not).
 */
export const SENSITIVE_KEY =
  /(pass(word|wd)?|secret|token|authorization|cookie|otp|(^|[_-])qr|qr(code|token|payload)|credential|card_?(number|no)|cvv|api_?key|private_?key|storage_?key|session_?id|signature)/i;

export function findSensitivePaths(value, path = '', found = [], depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 12) return found;
  for (const [key, child] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    if (SENSITIVE_KEY.test(key)) found.push(here);
    findSensitivePaths(child, here, found, depth + 1);
  }
  return found;
}

/** Strip connection URLs, credentials and long text from an error before storing/logging it. */
export function sanitizeError(err, max = 300) {
  const raw = `${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`;
  return raw
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"]*/gi, '[url]')
    .replace(/(password|passwd|pwd|token|secret|authorization)\s*[=:]\s*\S+/gi, '$1=[redacted]')
    .slice(0, max);
}
