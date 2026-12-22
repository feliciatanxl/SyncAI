// Standalone Railway WhatsApp Cloud API webhook receiver.
// Exposes ONLY GET /health, GET /api/webhooks/whatsapp, and POST /api/webhooks/whatsapp.
// Connects read-only-verified to the shared Railway PostgreSQL database via private networking;
// never runs migrations, seeding, retention deletes, Entra ID auth, case CRUD, Admin, or Groq routes.
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { createCaseStore } from './cases.js'
import { createPool, verifySchema } from './db.js'
import { DEFAULT_DB_RETRY, isTransientConnectionError, retryTransientDbOperation } from './dbRetry.js'
import { databaseHost } from './dbTarget.js'
import { createWhatsAppService } from './whatsapp.js'
import { captureWhatsAppRawBody, mountWhatsAppWebhookRoutes } from './whatsappWebhook.js'

const fail = (res, status, message) => res.status(status).json({ message })

export async function verifyWebhookDatabaseReadOnly(pool, options = {}) {
  return retryTransientDbOperation(() => verifySchema(pool), {
    ...DEFAULT_DB_RETRY,
    onRetry: (err, attempt, maxAttempts, delayMs) => {
      console.warn(`Read-only database check attempt ${attempt}/${maxAttempts} retrying in ${delayMs}ms (${err.code || err.message})...`)
    },
    ...options,
  })
}

export function createWebhookApp({
  whatsapp = null,
  processWebhook = null,
  checkHealth = null,
  requestsPerWindow = 300,
  trustProxy = 1,
} = {}) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy)

  app.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    next()
  })

  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.is('application/json') === false) {
      return fail(res, 415, 'Send the request body as application/json.')
    }
    return next()
  })

  app.use(express.json({
    limit: '100kb',
    verify: captureWhatsAppRawBody,
  }))

  app.use(
    '/api/webhooks/whatsapp',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: requestsPerWindow,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) => fail(res, 429, 'Too many requests. Wait a few minutes and try again.'),
    }),
  )

  app.get('/health', async (_req, res) => {
    try {
      if (checkHealth) await checkHealth()
      const status = whatsapp?.getPublicStatus?.() ?? null
      res.set('X-SyncAI-Webhook-Routing', 'v9_persistent')
      return res.status(200).json({
        ok: true,
        service: 'whatsapp-webhook',
        db: 'up',
        schema: 'verified',
        webhookConfigured: Boolean(status?.webhookConfigured),
      })
    } catch (err) {
      console.error('Webhook health check failed:', err?.code || err?.message || 'database check error')
      return res.status(503).json({
        ok: false,
        service: 'whatsapp-webhook',
        db: 'down',
        schema: 'unverified',
      })
    }
  })

  app.all('/health', (_req, res) => {
    res.set('Allow', 'GET')
    return fail(res, 405, 'Method not allowed.')
  })

  const api = express.Router()
  mountWhatsAppWebhookRoutes(api, { whatsapp, processWebhook, fail })
  api.all('/webhooks/whatsapp', (_req, res) => {
    res.set('Allow', 'GET, POST')
    return fail(res, 405, 'Method not allowed.')
  })

  app.use('/api', api)
  app.use((_req, res) => fail(res, 404, 'Not found.'))

  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'The request body is not valid JSON.')
    if (err.type === 'entity.too.large') return fail(res, 413, 'The request body is too large.')
    // Privacy-safe error log: never print payload bodies, contact numbers, message text, or query params.
    if (isTransientConnectionError(err) || err?.status === 503) {
      console.error('Webhook request failed (retryable DB unavailable):', err?.code || 'database_unavailable')
      res.set('Retry-After', '5')
      return fail(res, 503, 'Database temporarily unavailable. Please retry.')
    }
    console.error('Webhook request failed:', err?.code || err?.message || 'unexpected error')
    return fail(res, 500, 'Something went wrong on our side.')
  })

  return app
}

export async function startWebhookServer(env = process.env) {
  if (!env.DATABASE_URL) {
    console.error('Missing DATABASE_URL. Configure Railway private PostgreSQL reference (${{Postgres.DATABASE_URL}}).')
    process.exit(1)
  }

  let target
  try {
    target = databaseHost(env.DATABASE_URL)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }

  const pool = createPool(env.DATABASE_URL)
  // Always read-only check regardless of host: never run migrations, seeding, or activity purging from the webhook service.
  try {
    await verifyWebhookDatabaseReadOnly(pool)
    console.log(`Database (${target.host}): schema verified read-only (migrations intact, not modified)`)
  } catch (err) {
    console.error('Webhook database verification failed:', err.message)
    await pool.end().catch(() => {})
    process.exit(1)
  }

  const missingSecrets = ['WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'].filter((k) => !String(env[k] || '').trim())
  if (missingSecrets.length) {
    console.warn(`Warning: Missing ${missingSecrets.join(', ')}. Webhook endpoints will return 503 fail-closed until configured.`)
  }
  const missingIds = ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_BUSINESS_ACCOUNT_ID'].filter((k) => !String(env[k] || '').trim())
  if (missingIds.length) {
    console.warn(`Warning: ${missingIds.join(', ')} not set; set both to strictly ignore webhooks from other Meta projects.`)
  }

  // Webhook receiver only needs verify token, app secret, and allowed IDs — zero outbound access token or AI keys held here.
  const whatsapp = createWhatsAppService({
    enabled: false,
    apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    accessToken: '',
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
    appSecret: env.WHATSAPP_APP_SECRET || '',
    testAllowlist: '',
    webhookPublicUrl: env.WHATSAPP_WEBHOOK_PUBLIC_URL || '',
    retentionDays: Number(env.WHATSAPP_RETENTION_DAYS) || 180,
  })
  const cases = createCaseStore(pool, { whatsapp, webhookRetry: DEFAULT_DB_RETRY })

  const trustProxy = env.TRUST_PROXY !== undefined && env.TRUST_PROXY !== '' ? Number(env.TRUST_PROXY) : 1
  const app = createWebhookApp({
    whatsapp,
    processWebhook: (parsed) => cases.processWebhookPayload(parsed),
    checkHealth: () => verifyWebhookDatabaseReadOnly(pool, DEFAULT_DB_RETRY),
    trustProxy,
    requestsPerWindow: Number(env.WEBHOOK_RATE_LIMIT) || 300,
  })

  const port = Number(env.PORT) || 3000
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`SyncAI WhatsApp webhook receiver listening on 0.0.0.0:${port} (GET /health, GET/POST /api/webhooks/whatsapp)`)
  })

  const shutdown = (signal) => {
    console.log(`Received ${signal}; closing webhook server...`)
    server.closeIdleConnections?.()
    server.close(async () => {
      await pool.end().catch(() => {})
      process.exit(0)
    })
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  return { app, server, pool }
}

const isDirectExecution = Boolean(process.argv[1]) &&
  (() => {
    try {
      return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
    } catch {
      return false
    }
  })()

if (isDirectExecution) {
  await startWebhookServer()
}
