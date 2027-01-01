// The PostgreSQL test guard (test-support/databaseGuard.js): pure checks, fake pools, no network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openGuardedPool, productionDatabaseUrls, testDatabaseTarget, verifyTestServer } from '../test-support/databaseGuard.js'

const SECRET = 'S3cretPassw0rd'
const LOCAL = `postgres://postgres:${SECRET}@localhost:55432/syncai_test`
const RAILWAY = 'postgresql://postgres:R4ilwayOnlyPassword@containers-us-west-1.railway.app:6543/railway'
const base = { SYNCAI_TEST_DATABASE_URL: LOCAL, SYNCAI_DB_TESTS_DISPOSABLE: 'true' }
const target = (env, productionUrls = []) => testDatabaseTarget({ env, productionUrls })
const unsafe = (env, pattern, productionUrls) => {
  const result = target(env, productionUrls)
  assert.equal(result.status, 'unsafe', JSON.stringify(result))
  assert.equal(result.skip, false, 'unsafe configurations fail, never skip')
  assert.match(result.reason, pattern)
  for (const secret of [SECRET, 'R4ilwayOnlyPassword', 'Tunn3lPass']) assert.ok(!result.reason.includes(secret), 'reason leaks a password')
  assert.ok(!/postgres(ql)?:\/\//.test(result.reason), 'reason leaks a connection string')
  return result
}

test('a declared, local, test-named database with its own credentials is ready', () => {
  const ready = target(base)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.skip, false)
  assert.equal(ready.label, 'localhost:55432/syncai_test')
  assert.equal(ready.database, 'syncai_test')
  assert.equal(ready.user, 'postgres')
  for (const host of ['127.0.0.1', '[::1]']) assert.equal(target({ ...base, SYNCAI_TEST_DATABASE_URL: LOCAL.replace('localhost', host) }).status, 'ready')
  assert.equal(target({ ...base, SYNCAI_TEST_DATABASE_URL: LOCAL.replace('postgres:', 'postgresql:') }).status, 'ready')
})

test('a missing URL skips locally but fails when the suite is required', () => {
  const skipped = target({ SYNCAI_DB_TESTS_DISPOSABLE: 'true' })
  assert.equal(skipped.status, 'skip')
  assert.match(skipped.skip, /SYNCAI_TEST_DATABASE_URL not set/)
  unsafe({ SYNCAI_REQUIRE_DB_TESTS: 'true' }, /SYNCAI_REQUIRE_DB_TESTS=true but SYNCAI_TEST_DATABASE_URL is not set/)
  // Never falls back to the application database, even when it is local.
  assert.equal(target({ DATABASE_URL: LOCAL, DATABASE_PUBLIC_URL: LOCAL, SYNCAI_DB_TESTS_DISPOSABLE: 'true' }).status, 'skip')
  assert.equal(target({ TEST_DATABASE_URL: LOCAL, SYNCAI_DB_TESTS_DISPOSABLE: 'true' }).status, 'skip')
})

test('the disposable declaration is mandatory', () => {
  unsafe({ SYNCAI_TEST_DATABASE_URL: LOCAL }, /SYNCAI_DB_TESTS_DISPOSABLE=true is missing/)
  unsafe({ ...base, SYNCAI_DB_TESTS_DISPOSABLE: '1' }, /SYNCAI_DB_TESTS_DISPOSABLE=true is missing/)
})

test('remote, managed and non-loopback hosts are refused even with a test-like name', () => {
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: RAILWAY }, /managed \(Railway\) host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@roundhouse.proxy.rlwy.net:41234/syncai_test' }, /managed \(Railway\) host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@postgres.railway.internal:5432/syncai_test' }, /managed \(Railway\) host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@db.test.example.com/syncai_test' }, /not a loopback host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@192.0.2.10:5432/test' }, /not a loopback host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@localhost.:5432/syncai_test' }, /not a loopback host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:Tunn3lPass@localhost,db.example.com/syncai_test' }, /exactly one TCP host|not a loopback/)
})

test('query parameters, sockets and ambiguous PG* variables cannot redirect the connection', () => {
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: LOCAL + '?host=db.example.com' }, /query parameters/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: LOCAL + '?options=-c%20search_path%3Dpublic' }, /query parameters/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: LOCAL + '#x' }, /query parameters or fragments/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://u:p@%2Ftmp%2Fpg/syncai_test' }, /exactly one TCP host|not a loopback/)
  for (const key of ['PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE']) {
    unsafe({ ...base, [key]: 'x' }, new RegExp(`unset ${key}`))
  }
})

test('malformed URLs, missing credentials and reserved or non-test database names are refused', () => {
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'mysql://u:p@localhost/syncai_test' }, /postgres or postgresql scheme/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://' }, /not a valid URL|exactly one TCP host/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://localhost:5432/syncai_test' }, /explicit user and password/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: `postgres://postgres:${SECRET}@localhost:5432/` }, /exactly one database/)
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: `postgres://postgres:${SECRET}@localhost:5432/syncai` }, /must contain "test"/)
  for (const name of ['postgres', 'railway', 'template1']) {
    unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: `postgres://postgres:${SECRET}@localhost:5432/${name}` }, /must contain "test"/)
  }
})

test('a target matching a configured production database is refused after normalisation', () => {
  // Same endpoint, written differently (alias host, implicit port, case).
  unsafe(base, /same endpoint as a configured production database/, [`postgres://other:x@127.0.0.1:55432/SYNCAI_TEST`])
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: `postgres://postgres:${SECRET}@localhost/syncai_test` },
    /same endpoint/, ['postgres://other:x@[::1]:5432/syncai_test'])
  // Same credentials through a local tunnel: the endpoint differs, the Railway password does not.
  unsafe({ ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://postgres:R4ilwayOnlyPassword@localhost:15432/tunnel_test' },
    /same credentials as a configured production database/, [RAILWAY])
  // Production URLs are taken from the environment as well as the injected list.
  const fromEnv = testDatabaseTarget({ env: { ...base, SYNCAI_TEST_DATABASE_URL: 'postgres://postgres:R4ilwayOnlyPassword@localhost:15432/tunnel_test', DATABASE_URL: RAILWAY } })
  assert.equal(fromEnv.status, 'unsafe')
  assert.match(fromEnv.reason, /same credentials/)
  assert.ok(!fromEnv.reason.includes('R4ilwayOnlyPassword'))
  assert.equal(target(base, [RAILWAY, 'not a url']).status, 'ready')
})

test('production URLs are collected from the environment and the server .env file without exposing them', () => {
  const urls = productionDatabaseUrls({ DATABASE_URL: RAILWAY, DATABASE_PUBLIC_URL: ' ' }, new URL('file:///nonexistent/.env'))
  assert.deepEqual(urls, [RAILWAY])
})

test('openGuardedPool never constructs a pool for a target that is not ready', async () => {
  let constructed = 0
  const factory = () => { constructed++; throw new Error('must not connect') }
  for (const result of [target({ ...base, SYNCAI_TEST_DATABASE_URL: RAILWAY }), target({}), null, { status: 'ready-ish' }]) {
    await assert.rejects(openGuardedPool(result, factory), (error) => error.name === 'UnsafeTestDatabaseError'
      && !error.message.includes('R4ilwayOnlyPassword'))
  }
  assert.equal(constructed, 0)
})

function fakePool(identity) {
  const pool = { queries: [], ended: false }
  pool.query = async (sql) => { pool.queries.push(sql); return { rows: [identity] } }
  pool.end = async () => { pool.ended = true }
  return pool
}

test('the server identity is verified with one read-only query before the pool is handed out', async () => {
  const ready = target(base)
  const good = fakePool({ database: 'syncai_test', user: 'postgres', railway: false })
  assert.equal(await openGuardedPool(ready, () => good), good)
  assert.equal(good.queries.length, 1)
  assert.match(good.queries[0], /^SELECT current_database\(\)/)
  assert.ok(!/CREATE|DROP|INSERT|UPDATE|DELETE|ALTER|TRUNCATE/i.test(good.queries[0]))
  assert.equal(good.ended, false)

  for (const identity of [
    { database: 'railway', user: 'postgres', railway: true },
    { database: 'syncai_test', user: 'someone_else', railway: false },
    { database: 'syncai_test', user: 'postgres', railway: true },
  ]) {
    const pool = fakePool(identity)
    await assert.rejects(openGuardedPool(ready, () => pool), /UnsafeTestDatabaseError|Unsafe test database/)
    assert.equal(pool.ended, true, 'a rejected pool is closed')
    assert.equal(pool.queries.length, 1, 'nothing runs after a failed identity check')
  }
  await assert.rejects(verifyTestServer(fakePool({ database: 'syncai_test', user: 'postgres', railway: true }), ready), /railway/)
})
