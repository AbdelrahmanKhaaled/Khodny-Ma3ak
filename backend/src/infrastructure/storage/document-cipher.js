import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const MAGIC = Buffer.from('KMD1');

/**
 * Encryption at rest for private documents (SRS NFR-SEC-05): AES-256-GCM, random 96-bit IV per object,
 * 128-bit auth tag. Object layout: "KMD1" | keyIdLen(1) | keyId | iv(12) | tag(16) | ciphertext.
 * The key id is also stored in the database (document_versions.enc_key_id) to support key rotation: a
 * keyring maps ids to keys; only the current key encrypts, older keys may still decrypt.
 */
export function createDocumentCipher({ keyId, keyBase64, previousKeys = {} }) {
  const key = Buffer.from(keyBase64 ?? '', 'base64');
  if (key.length !== 32) throw new Error('DOCUMENT_ENCRYPTION_KEY must be 32 bytes (base64)');
  const keyring = new Map([[keyId, key], ...Object.entries(previousKeys).map(([id, b64]) => [id, Buffer.from(b64, 'base64')])]);

  return {
    keyId,
    sha256: (buf) => createHash('sha256').update(buf).digest('hex'),
    encrypt(plaintext) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const id = Buffer.from(keyId);
      return Buffer.concat([MAGIC, Buffer.from([id.length]), id, iv, cipher.getAuthTag(), ct]);
    },
    /** Throws if the object was modified or the key is unknown (GCM authentication). */
    decrypt(object) {
      if (object.length < 4 + 1 + 12 + 16 || !object.subarray(0, 4).equals(MAGIC)) throw new Error('not an encrypted document object');
      const idLen = object[4];
      const id = object.subarray(5, 5 + idLen).toString();
      const k = keyring.get(id);
      if (!k) throw new Error('unknown document encryption key id');
      const off = 5 + idLen;
      const decipher = createDecipheriv('aes-256-gcm', k, object.subarray(off, off + 12));
      decipher.setAuthTag(object.subarray(off + 12, off + 28));
      return Buffer.concat([decipher.update(object.subarray(off + 28)), decipher.final()]);
    },
  };
}
