import { test } from 'node:test';
import assert from 'node:assert/strict';
const PROD_AUTH = { AUTH_JWT_SECRET: 'j'.repeat(40), AUTH_HMAC_SECRET: 'h'.repeat(40), DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
import { parseEnv, EnvValidationError } from '../../src/config/env.js';

test('applies safe defaults (port 4000, local CORS origin, swagger on outside production)', () => {
  const env = parseEnv({});
  assert.equal(env.PORT, 4000);
  assert.deepEqual(env.CORS_ALLOWED_ORIGINS, ['http://localhost:5173']);
  assert.equal(env.SWAGGER_ENABLED, true);
  assert.equal(env.TRUST_PROXY, false);
});

test('coerces numeric values and parses CORS list', () => {
  const env = parseEnv({ PORT: '5055', CORS_ALLOWED_ORIGINS: 'https://a.example, https://b.example' });
  assert.equal(env.PORT, 5055);
  assert.deepEqual(env.CORS_ALLOWED_ORIGINS, ['https://a.example', 'https://b.example']);
});

test('rejects invalid port and non-mysql DATABASE_URL', () => {
  assert.throws(() => parseEnv({ PORT: '99999' }), EnvValidationError);
  assert.throws(() => parseEnv({ DATABASE_URL: 'postgres://u:p@h/db' }), EnvValidationError);
});

test('production requires DATABASE_URL, forbids wildcard CORS, disables swagger by default', () => {
  assert.throws(() => parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, VALKEY_URL: 'redis://h:6379' }), /DATABASE_URL: required in production/);
  assert.throws(
    () => parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, DATABASE_URL: 'mysql://u:p@h:3306/d', CORS_ALLOWED_ORIGINS: '*', VALKEY_URL: 'redis://h:6379' }),
    /wildcard/,
  );
  const env = parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, DATABASE_URL: 'mysql://u:p@h:3306/d', VALKEY_URL: 'redis://h:6379' });
  assert.equal(env.SWAGGER_ENABLED, false);
});

test('validation errors never echo secret values', () => {
  try {
    parseEnv({ DATABASE_URL: 'postgres://user:SuperSecret123@h/db' });
    assert.fail('should throw');
  } catch (err) {
    assert.ok(!err.message.includes('SuperSecret123'));
    assert.match(err.message, /DATABASE_URL/);
  }
});

test('parsed env is frozen', () => {
  assert.throws(() => { 'use strict'; parseEnv({}).PORT = 1; }, TypeError);
});