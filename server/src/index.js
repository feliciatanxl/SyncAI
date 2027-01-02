import { createApp, normalizeTrustProxy } from './app.js'
import { createTokenVerifier } from './auth.js'
import { createAssistant } from './assistant.js'
import { createPool, createUserStore, DEFAULT_DB_RETRY, migrate, retryTransientDbOperation, verifySchema } from './db.js'
import { createCaseStore } from './cases.js'
import { databaseHost } from './dbTarget.js'
import { createDutyStore } from './dutyStore.js'
import { createEmailIntake, emailIntakeConfig } from './emailIntake.js'
import { createPlanningOutlook } from './planningOutlook.js'
import { createWhatsAppService } from './whatsapp.js'
import { createWhatsAppSyncBus } from './whatsappStream.js'

const env = process.env
const list = (value) => (value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

for (const name of ['DATABASE_URL', 'ENTRA_CLIENT_ID']) {
  if (!env[name]) {
    console.error(`Missing ${name}. Copy server/.env.example to server/.env and fill it in.`)
    process.exit(1)
  }
}

let target, intakeConfig
try {
  target = databaseHost(env.DATABASE_URL)
  intakeConfig = emailIntakeConfig(env)
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

const retentionDays = Number(env.ACTIVITY_RETENTION_DAYS) || 365
const pool = createPool(env.DATABASE_URL)
// Only a local database is migrated automatically. A remote one (the shared Railway database) is checked read-only;
// if its schema is missing or out of date the server stops, and scripts/migrate.js is run deliberately instead.
if (target.local) {
  await migrate(pool)
  console.log(`Database: local (${target.host}), migrated`)
} else {
  try {
    await retryTransientDbOperation(() => verifySchema(pool), {
      ...DEFAULT_DB_RETRY,
      onRetry: (err, attempt, maxAttempts, delayMs) => {
        console.warn(`Read-only database check attempt ${attempt}/${maxAttempts} retrying in ${delayMs}ms (${err.code || err.message})...`)
      },
    })
  } catch (err) {
    console.error(err.message)
    await pool.end().catch(() => {})
    process.exit(1)
  }
  console.log(`Database: remote (${target.host}), schema verified read-only, not migrated`)
}

// Email claims aren't verified for accounts from other tenants, so anyone could put an admin's email on their own
// account. ADMIN_EMAILS therefore only works when sign-in is limited to known tenants.
const allowedTenants = list(env.ALLOWED_TENANT_IDS)
const adminEmails = allowedTenants.length ? list(env.ADMIN_EMAILS) : []
if (list(env.ADMIN_EMAILS).length && !allowedTenants.length) {
  console.warn('ADMIN_EMAILS is ignored: set ALLOWED_TENANT_IDS so the first admin can only come from your own tenant.')
}
const users = createUserStore(pool, { adminEmails })
const whatsapp = createWhatsAppService({
  enabled: env.WHATSAPP_ENABLED === 'true',
  apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
  accessToken: env.WHATSAPP_ACCESS_TOKEN || '',
  phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
  businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
  displayPhoneNumber: env.WHATSAPP_DISPLAY_PHONE_NUMBER || '',
  verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
  appSecret: env.WHATSAPP_APP_SECRET || '',
  testAllowlist: env.WHATSAPP_TEST_RECIPIENT_ALLOWLIST || '',
  webhookPublicUrl: env.WHATSAPP_WEBHOOK_PUBLIC_URL || '',
  retentionDays: Number(env.WHATSAPP_RETENTION_DAYS) || 180,
})
const whatsappSync = createWhatsAppSyncBus({ connectionString: env.DATABASE_URL })
const cases = createCaseStore(pool, {
  whatsapp,
  onWhatsAppSync: (ev) => whatsappSync.emitSync(ev),
})
whatsappSync.setCases(cases)
void whatsappSync.startListening()

const app = createApp({
  verifyToken: createTokenVerifier({ clientId: env.ENTRA_CLIENT_ID, allowedTenants }),
  users,
  duties: createDutyStore(pool, { readOutlook: createPlanningOutlook({
    clientId: env.ENTRA_CLIENT_ID, clientSecret: env.ENTRA_PLANNING_CLIENT_SECRET,
  }) }),
  cases,
  emailIntake: intakeConfig && createEmailIntake(pool, intakeConfig),
  trustProxy: normalizeTrustProxy(env.TRUST_PROXY),
  assistant: createAssistant({ apiKey: env.GROQ_API_KEY }),
  whatsapp,
  whatsappSync,
})

// Retention is applied deliberately through scripts/purge-activity.js.
console.log(`Activity retention: ${retentionDays} days (explicit maintenance)`)

if (!env.GROQ_API_KEY) console.warn('GROQ_API_KEY is not set: Ask SyncAI will answer from its built-in help guide only.')
if (!env.ENTRA_PLANNING_CLIENT_SECRET?.trim()) {
  console.warn('ENTRA_PLANNING_CLIENT_SECRET is not set. My Plan cannot verify Outlook availability for schedule generation or acceptance.')
}

const port = Number(env.PORT) || 3000
const server = app.listen(port, () => console.log(`SyncAI API listening on port ${port} (/api)`))
server.keepAliveTimeout = 65_000
server.headersTimeout = 66_000

const shutdown = (signal) => {
  console.log(`Received ${signal}; closing SyncAI API...`)
  server.closeIdleConnections?.()
  server.close(async () => {
    await whatsappSync.close().catch(() => {})
    await pool.end().catch(() => {})
    process.exit(0)
  })
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
