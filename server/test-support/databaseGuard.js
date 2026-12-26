// Fail-closed guard for the Smart Planning PostgreSQL test suites (duties, emailPlanning, emailIntake).
// Those suites create and drop schemas and tables, so they may only ever reach a disposable, local database.
//
// Required to run:
//   SYNCAI_TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test
//   SYNCAI_DB_TESTS_DISPOSABLE=true          explicit declaration that the database may be destroyed
// Optional:
//   SYNCAI_REQUIRE_DB_TESTS=true             a missing URL fails instead of skipping (set in CI)
//
// testDatabaseTarget() checks the configuration without connecting. openGuardedPool() refuses unless the target is
// ready, then verifies the server identity with read-only queries before returning a pool. Callers run no SQL of
// their own until openGuardedPool() resolves. Errors name only host:port/database, never credentials or full URLs.
// Lives outside test/ so node --test does not run it as a test file.
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { databaseHost } from '../src/dbTarget.js'

export const DISPOSABLE_FLAG = 'SYNCAI_DB_TESTS_DISPOSABLE'
export const REQUIRE_FLAG = 'SYNCAI_REQUIRE_DB_TESTS'
export const DEFAULT_URL_NAMES = ['SYNCAI_TEST_DATABASE_URL']
// node-postgres fills any connection parameter missing from the URL from these, which would make the target ambiguous.
const AMBIGUOUS_ENV = ['PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE']
const MANAGED_HOSTS = [/\.railway\.app$/, /\.rlwy\.net$/, /\.railway\.internal$/, /^railway$/]
const RESERVED_DATABASES = new Set(['postgres', 'railway', 'template0', 'template1'])
const PRODUCTION_KEYS = ['DATABASE_URL', 'DATABASE_PUBLIC_URL']
const DEFAULT_ENV_FILE = new URL('../.env', import.meta.url)

export class UnsafeTestDatabaseError extends Error {
  constructor(message) {
    super('Unsafe test database configuration: ' + message)
    this.name = 'UnsafeTestDatabaseError'
  }
}

const unsafe = (reason) => ({ status: 'unsafe', skip: false, reason })

function canonicalHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  return host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1' || /^127\.\d+\.\d+\.\d+$/.test(host)
    ? 'loopback' : host
}

// Lenient parse used for production URLs, which are compared but never connected to.
function endpoint(raw) {
  try {
    const url = new URL(raw)
    if (!/^postgres(ql)?:$/.test(url.protocol)) return null
    return {
      host: canonicalHost(url.hostname),
      port: url.port || '5432',
      database: decodeURIComponent(url.pathname.replace(/^\//, '')).toLowerCase(),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    }
  } catch {
    return null
  }
}

// Production URLs from the process environment and from server/.env, read only to refuse matches.
export function productionDatabaseUrls(env = process.env, envFile = DEFAULT_ENV_FILE) {
  const urls = PRODUCTION_KEYS.map((key) => env[key])
  try {
    const fileEnv = parseEnv(readFileSync(envFile, 'utf8'))
    urls.push(...PRODUCTION_KEYS.map((key) => fileEnv[key]))
  } catch {
    // No server/.env (CI) or unreadable: nothing extra to compare against.
  }
  return urls.filter((value) => typeof value === 'string' && value.trim())
}

export function testDatabaseTarget({ env = process.env, names = DEFAULT_URL_NAMES, productionUrls } = {}) {
  const name = names.find((key) => typeof env[key] === 'string' && env[key].trim())
  if (!name) {
    return env[REQUIRE_FLAG] === 'true'
      ? unsafe(`${REQUIRE_FLAG}=true but ${names.join(' or ')} is not set.`)
      : { status: 'skip', skip: `${names.join(' or ')} not set (PostgreSQL suite skipped)`, reason: null }
  }
  if (env[DISPOSABLE_FLAG] !== 'true') return unsafe(`${name} is set but ${DISPOSABLE_FLAG}=true is missing. Declare the database disposable.`)
  const ambiguous = AMBIGUOUS_ENV.filter((key) => env[key])
  if (ambiguous.length) return unsafe(`unset ${ambiguous.join(', ')}; they make the connection target ambiguous.`)

  const raw = env[name].trim()
  if (!/^postgres(ql)?:\/\//i.test(raw)) return unsafe(`${name} must use the postgres or postgresql scheme.`)
  let url
  try {
    url = new URL(raw)
  } catch {
    return unsafe(`${name} is not a valid URL.`)
  }
  if (url.search || url.hash) return unsafe(`${name} must not contain query parameters or fragments (they can redirect the connection).`)
  const host = url.hostname.toLowerCase()
  if (!host || host.includes(',') || host.startsWith('%2f') || host.startsWith('/')) return unsafe(`${name} must name exactly one TCP host.`)
  const port = url.port || '5432'
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  const label = `${host}:${port}/${database || '(none)'}`
  if (MANAGED_HOSTS.some((pattern) => pattern.test(host.replace(/\.$/, '')))) return unsafe(`${label} is a managed (Railway) host.`)
  if (!databaseHost(raw).local) return unsafe(`${label} is not a loopback host (localhost, 127.0.0.1 or ::1).`)
  if (!url.username || !url.password) return unsafe(`${label}: the URL must include an explicit user and password.`)
  if (!database || database.includes('/')) return unsafe(`${label}: the URL must name exactly one database.`)
  if (!/test/i.test(database) || RESERVED_DATABASES.has(database.toLowerCase())) {
    return unsafe(`${label}: the database name must contain "test" and must not be postgres, railway or a template.`)
  }

  const candidate = endpoint(raw)
  for (const production of (productionUrls ?? productionDatabaseUrls(env)).map(endpoint).filter(Boolean)) {
    if (production.host === candidate.host && production.port === candidate.port && production.database === candidate.database) {
      return unsafe(`${label} is the same endpoint as a configured production database (DATABASE_URL or DATABASE_PUBLIC_URL).`)
    }
    if (production.password && production.user === candidate.user && production.password === candidate.password) {
      return unsafe(`${label} uses the same credentials as a configured production database. Use dedicated test credentials.`)
    }
  }
  return { status: 'ready', skip: false, reason: null, url: raw, label, database, user: decodeURIComponent(url.username) }
}

// Read-only identity check on an open pool: the server must report the expected database and user, and must not host a
// database called "railway" (a tunnel or proxy to the shared Railway server would expose it).
export async function verifyTestServer(pool, target) {
  const { rows: [identity] } = await pool.query(`SELECT current_database() AS database, current_user AS "user",
    EXISTS (SELECT 1 FROM pg_database WHERE lower(datname) = 'railway') AS railway`)
  if (identity.database !== target.database || identity.user !== target.user) {
    throw new UnsafeTestDatabaseError(`${target.label}: the server reported a different database or user than the URL.`)
  }
  if (identity.railway) throw new UnsafeTestDatabaseError(`${target.label}: the server hosts a "railway" database, so it may be the shared Railway server.`)
}

// The only way the suites obtain a connection. Throws before constructing any pool unless the target is ready.
export async function openGuardedPool(target, createPool = (connectionString) => new pg.Pool({ connectionString })) {
  if (target?.status !== 'ready') throw new UnsafeTestDatabaseError(target?.reason || 'no verified test database target.')
  const pool = createPool(target.url)
  try {
    await verifyTestServer(pool, target)
  } catch (error) {
    await pool.end().catch(() => {})
    throw error
  }
  return pool
}
