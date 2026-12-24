// Public interface of the documents module.
import { fileURLToPath } from 'node:url';
import { createLocalPrivateStorage } from '../../infrastructure/storage/private-storage.js';
import { createDocumentCipher } from '../../infrastructure/storage/document-cipher.js';
import { createDocumentsService } from './documents.service.js';

export { registerDocumentEvents, DOCUMENT_EVENTS, versionView } from './documents.service.js';
export { createCaptainDocumentsRouter, createAdminDocumentsRouter, sendDocument } from './documents.routes.js';
export { validateUpload, detectFileType, sanitizeFilename } from './file-validation.js';

/** Default private storage location: backend/storage/private (git-ignored, never served). */
export const defaultStorageDir = () => fileURLToPath(new URL('../../../storage/private/', import.meta.url));

export function assertDocumentConfig(env) {
  if (!env.DOCUMENT_ENCRYPTION_KEY) throw new Error('Documents are not configured: set DOCUMENT_ENCRYPTION_KEY (32 random bytes, base64; see backend/.env.example)');
}

export function createDocumentsModule({ env, users, vehicles, verificationGuard, audit, bus, storage }) {
  assertDocumentConfig(env);
  const cipher = createDocumentCipher({ keyId: env.DOCUMENT_ENCRYPTION_KEY_ID, keyBase64: env.DOCUMENT_ENCRYPTION_KEY });
  const store = storage ?? createLocalPrivateStorage({ rootDir: env.PRIVATE_STORAGE_DIR ?? defaultStorageDir() });
  const service = createDocumentsService({ env, users, vehicles, storage: store, cipher, verificationGuard, audit, bus });
  return { documents: service, storage: store, cipher };
}
