/**
 * Upload validation. The declared Content-Type must be explicitly allowed AND match the file signature
 * (magic bytes); the stored MIME type and extension always come from the detected signature, never from
 * the client. Filenames are display-only (sanitised, never used for storage paths).
 * NOTE: this is format validation, not malware scanning (see docs/architecture/captains/DOCUMENT_STORAGE.md).
 */
const SIGNATURES = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', test: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-' },
];

export const MIN_FILE_BYTES = 64;

export function detectFileType(buffer) {
  return SIGNATURES.find((s) => s.test(buffer)) ?? null;
}

/** Returns { mime, ext } or { error: CODE }. */
export function validateUpload({ buffer, declaredType, allowed, maxBytes }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return { error: 'FILE_EMPTY' };
  if (buffer.length < MIN_FILE_BYTES) return { error: 'FILE_TOO_SMALL' };
  if (buffer.length > maxBytes) return { error: 'FILE_TOO_LARGE' };
  const declared = String(declaredType ?? '').split(';')[0].trim().toLowerCase();
  if (!allowed.includes(declared)) return { error: 'FILE_TYPE_NOT_ALLOWED' };
  const detected = detectFileType(buffer);
  if (!detected || !allowed.includes(detected.mime)) return { error: 'FILE_TYPE_NOT_ALLOWED' };
  if (detected.mime !== declared) return { error: 'FILE_SIGNATURE_MISMATCH' };
  return { mime: detected.mime, ext: detected.ext };
}

/** Display-only filename: decoded, NFKC, last path segment, safe characters, max 100 chars; else null. */
export function sanitizeFilename(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  name = name.normalize('NFKC').split(/[\\/]/).pop() ?? '';
  name = name.replace(/[^\p{L}\p{N} ._()-]/gu, '').replace(/\s+/g, ' ').replace(/^[.\s]+/, '').trim();
  if (!name || name === '..') return null;
  return name.slice(0, 100);
}
