// Bounded exponential-backoff connection retries for transient PostgreSQL wakeups/outages
// (e.g. Railway Postgres App Sleeping cold starts). Retries ONLY read-only checks or
// pool acquisition before BEGIN; never retries once a transaction may have begun/committed.

export const DEFAULT_DB_RETRY = Object.freeze({
  maxAttempts: 5,
  initialDelayMs: 400,
  maxDelayMs: 3000,
  backoffFactor: 2,
  maxTotalMs: 12_000,
})

const TRANSIENT_CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  '57P03',
  '08000',
  '08001',
  '08006',
])

export function isTransientConnectionError(err) {
  if (!err || typeof err !== 'object') return false
  if (err.retryable === true) return true
  const code = err.code != null ? String(err.code) : ''
  if (TRANSIENT_CONNECTION_CODES.has(code)) return true
  if (code && /^[0-4]/.test(code)) return false
  return /timeout|timed out|terminating connection|connection terminated|cannot connect now/i.test(String(err.message || ''))
}

function tagRetryableDbError(err) {
  if (err && typeof err === 'object') {
    err.retryable = true
    err.status = 503
  }
  return err
}

function withAttemptTimeout(fn, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      const err = new Error('Database connection attempt timed out.')
      err.code = 'ETIMEDOUT'
      err.retryable = true
      reject(err)
    }, Math.max(1, timeoutMs))
    timer.unref?.()

    Promise.resolve()
      .then(fn)
      .then(
        (val) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(val)
        },
        (err) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(err)
        },
      )
  })
}

export async function retryTransientDbOperation(fn, options = {}) {
  const maxAttempts = Math.max(1, Number(options.maxAttempts ?? options.maxRetries ?? DEFAULT_DB_RETRY.maxAttempts))
  const initialDelayMs = Math.max(1, Number(options.initialDelayMs ?? options.retryDelayMs ?? DEFAULT_DB_RETRY.initialDelayMs))
  const maxDelayMs = Math.max(initialDelayMs, Number(options.maxDelayMs ?? DEFAULT_DB_RETRY.maxDelayMs))
  const backoffFactor = Math.max(1, Number(options.backoffFactor ?? DEFAULT_DB_RETRY.backoffFactor))
  const maxTotalMs = Math.max(10, Number(options.maxTotalMs ?? DEFAULT_DB_RETRY.maxTotalMs))
  const deadline = Number.isFinite(options.deadline) ? options.deadline : Date.now() + maxTotalMs

  let lastErr = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) break
    try {
      return await withAttemptTimeout(() => fn(attempt, remainingMs), remainingMs)
    } catch (err) {
      if (!isTransientConnectionError(err)) throw err
      lastErr = err
      const afterAttemptRemaining = deadline - Date.now()
      if (attempt >= maxAttempts || afterAttemptRemaining <= 25) {
        throw tagRetryableDbError(lastErr)
      }
      const expDelay = Math.min(maxDelayMs, Math.round(initialDelayMs * (backoffFactor ** (attempt - 1))))
      const delayMs = Math.min(expDelay, Math.max(0, afterAttemptRemaining - 25))
      options.onRetry?.(err, attempt, maxAttempts, delayMs)
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs))
      }
    }
  }
  throw tagRetryableDbError(lastErr || Object.assign(new Error('Database temporarily unavailable.'), { code: 'ETIMEDOUT' }))
}

export async function runTransactionBeforeBeginRetry(pool, fn, options = {}) {
  let client = null
  await retryTransientDbOperation(async (_attempt, remainingMs) => {
    let timedOut = false
    let pendingClient = null
    try {
      await withAttemptTimeout(async () => {
        const c = await pool.connect()
        if (timedOut) {
          c.release(true)
          return
        }
        pendingClient = c
        await c.query('BEGIN')
        if (timedOut) {
          c.release(true)
          pendingClient = null
        }
      }, remainingMs)
      client = pendingClient
    } catch (err) {
      timedOut = true
      if (pendingClient) {
        pendingClient.release(true)
        pendingClient = null
      }
      throw err
    }
  }, options)

  let releaseErr = null
  try {
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    if (isTransientConnectionError(err)) {
      releaseErr = err
      tagRetryableDbError(err)
    }
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release(releaseErr)
  }
}
