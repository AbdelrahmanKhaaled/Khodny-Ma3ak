import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { ApiError } from '../../src/utils/ApiError.js';
import { paginationSchema, toSkipTake, buildPageMeta } from '../../src/utils/pagination.js';
import { createLogger } from '../../src/config/logger.js';
import { parseDatabaseUrl } from '../../src/infrastructure/database/prisma.js';
import { requirePermission } from '../../src/middlewares/permissions.middleware.js';
import { requireAuth } from '../../src/middlewares/auth.middleware.js';
import { testEnv } from '../helpers.js';

const run = (mw, req) => new Promise((resolve) => mw(req, {}, (err) => resolve(err)));

test('ApiError factories carry status and code', () => {
  assert.equal(ApiError.notFound().statusCode, 404);
  assert.equal(ApiError.validation([]).code, 'VALIDATION_ERROR');
  assert.equal(new ApiError(418, 'x', { code: 'TEAPOT' }).isOperational, true);
});

test('pagination defaults, caps and skip/take', () => {
  assert.deepEqual(paginationSchema.parse({}), { page: 1, pageSize: 20 });
  assert.throws(() => paginationSchema.parse({ pageSize: '101' }));
  assert.deepEqual(toSkipTake({ page: 3, pageSize: 10 }), { skip: 20, take: 10 });
  assert.equal(buildPageMeta({ page: 1, pageSize: 10 }, 0).totalPages, 1);
});

test('logger redacts secrets', async () => {
  const chunks = [];
  const sink = new Writable({ write(c, _e, cb) { chunks.push(c.toString()); cb(); } });
  const logger = createLogger({ ...testEnv(), LOG_LEVEL: 'info' }, sink);
  logger.info({ req: { headers: { authorization: 'Bearer abc.def' } }, user: { password: 'hunter2', token: 'tok' } }, 'x');
  const out = chunks.join('');
  assert.ok(!out.includes('abc.def') && !out.includes('hunter2') && !out.includes('"tok"'));
  assert.ok(out.includes('[REDACTED]'));
});

test('parseDatabaseUrl decodes credentials and defaults the port', () => {
  const p = parseDatabaseUrl('mysql://u%40x:p%23w@localhost/db_name');
  assert.deepEqual(p, { host: 'localhost', port: 3306, user: 'u@x', password: 'p#w', database: 'db_name' });
});

test('permission guard fails closed', async () => {
  assert.equal((await run(requirePermission('a'), {}))?.statusCode, 401);
  assert.equal((await run(requirePermission('a'), { auth: { permissions: [] } }))?.statusCode, 403);
  assert.equal(await run(requirePermission('a', 'b'), { auth: { permissions: ['a', 'b'] } }), undefined);
});

test('auth guard fails closed without a verifier and rejects bad headers', async () => {
  assert.equal((await run(requireAuth(), { get: () => 'Bearer x' }))?.statusCode, 501);
  assert.equal((await run(requireAuth(async () => null), { get: () => undefined }))?.statusCode, 401);
});
