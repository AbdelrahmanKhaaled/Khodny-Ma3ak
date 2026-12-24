// REAL processes: API and worker start independently against real MySQL (*_test) and Valkey/Redis.
// NOTE: POSIX signal handling (SIGTERM drain) cannot be exercised on Windows, where child.kill() is a hard
// kill. Graceful drain is covered at component level (runtime.stop(), queue close, publisher stop);
// verify the signal path on Linux/WSL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { blockedAny, uniq, waitFor, realEnv, openValkey, deleteByPrefix, TEST_AUTH } from './helpers.js';

function start(script, extra) {
  const ns = `p${uniq()}`;
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      HOST: '127.0.0.1',
      VALKEY_URL: process.env.TEST_VALKEY_URL,
      VALKEY_REQUIRED: 'true',
      QUEUE_PREFIX: ns,
      VALKEY_KEY_PREFIX: ns,
      ...TEST_AUTH,
      ...extra,
    },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  return { child, ns, output: () => out };
}

describe('Processes (real services)', { skip: blockedAny }, () => {
  test('API process: readiness reports database, cache and queue up; rate limiting uses Valkey', async () => {
    // NODE_ENV=test makes the app use TEST_DATABASE_URL (from the environment/.env) and never the dev DATABASE_URL.
    const { child, ns, output } = start('src/server.js', { PORT: '4012' });
    try {
      await waitFor(() => output().includes('http server listening'), { timeoutMs: 15000 });
      assert.match(output(), /"store":"valkey"/);
      const res = await waitFor(async () => {
        const r = await fetch('http://127.0.0.1:4012/api/v1/readiness');
        return r.status === 200 ? r : null;
      }, { timeoutMs: 15000 });
      const body = await res.json();
      assert.deepEqual(body.data.checks, { database: 'up', cache: 'up', queue: 'up' });
      const hit = await fetch('http://127.0.0.1:4012/api/v1/nope');
      assert.equal(hit.status, 404);
      assert.ok(hit.headers.get('ratelimit-remaining'));
    } finally {
      child.kill();
      const cleaner = openValkey(realEnv({ QUEUE_PREFIX: ns, VALKEY_KEY_PREFIX: ns }), 'cleanup');
      await deleteByPrefix(cleaner, realEnv({ QUEUE_PREFIX: ns, VALKEY_KEY_PREFIX: ns }));
      await cleaner.close();
    }
  });

  test('worker process starts independently of the API and reports ready; fails fast without Valkey', async () => {
    const ok = start('src/worker.js', {});
    try {
      await waitFor(() => ok.output().includes('worker ready'), { timeoutMs: 15000 });
    } finally {
      ok.child.kill();
      await new Promise((r) => ok.child.on('exit', r));
      const e = realEnv({ QUEUE_PREFIX: ok.ns, VALKEY_KEY_PREFIX: ok.ns });
      const cleaner = openValkey(e, 'cleanup-worker');
      await deleteByPrefix(cleaner, e); // only this test's own namespace
      await cleaner.close();
    }
    const bad = start('src/worker.js', { VALKEY_URL: 'redis://127.0.0.1:1', VALKEY_CONNECT_TIMEOUT_MS: '500' });
    const code = await new Promise((resolve) => bad.child.on('exit', resolve));
    assert.equal(code, 1);
    assert.match(bad.output(), /worker failed to start/);
    assert.ok(!/rediss?:\/\//.test(bad.output()), 'connection URLs/credentials never appear in logs (host:port may)');
  });
});
