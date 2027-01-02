import express from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { ACTIONS } from './activity.js'
import { UUID, calendarRange, dutyChange, dutyInput, ownTaskBatch, ownTaskChange } from './duties.js'
import { emailIntakeReceiver } from './emailIntake.js'
import { progressInput } from './dutyProgress.js'
import {
  buildDeterministicActions, buildDeterministicReply, buildDeterministicSummary, buildDeterministicTranslation, GROQ_MODEL,
} from './assistant.js'
import { sanitizeExternalText } from './caseComms.js'
import { readMultipartFormData } from './evidenceFiles.js'
import { adminContext, cleanCaseContext } from './guardrails.js'
import { exceptionInput, planningInstant, preferencesInput } from './planningAvailability.js'
import { createPlanningAdvisor } from './planningAdvisor.js'
import { createEmailSourceReader } from './emailPlanning.js'
import { PLANNING_AI_FIXTURES } from './planningAiFixtures.js'
import { scheduleRange } from './smartSchedule.js'
import { KINDS, cleanTeamName } from './teams.js'
import { captureWhatsAppRawBody, mountWhatsAppWebhookRoutes } from './whatsappWebhook.js'

const ROLES = ['admin', 'manager', 'member']
const STATUSES = ['pending', 'active', 'disabled']

const fail = (res, status, message) => res.status(status).json({ message })

// Restricts Express `trust proxy` to a bounded non-negative proxy hop count (0 = direct, 1 = Railway Edge,
// 2 = Railway Edge + Caddy) so boolean `true` or spoofed headers can never bypass per-client IP extraction.
export function normalizeTrustProxy(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') return 0
  const hops = typeof value === 'number' ? value : /^\d+$/.test(String(value).trim()) ? Number(String(value).trim()) : NaN
  return Number.isInteger(hops) && hops >= 0 && hops <= 10 ? hops : 0
}

// Ends a streamed Ask SyncAI answer that broke off part-way (a character no answer contains).
export const STREAM_ERROR = '\u0000'

// Every route and its methods; anything else on these paths answers 405.
const ALLOWED_METHODS = {
  '/health': ['GET'],
  '/me': ['GET'],
  '/signin': ['POST'],
  '/signout': ['POST'],
  '/workspace-open': ['POST'],
  '/users': ['GET'],
  '/users/:id': ['PATCH'],
  '/teams': ['GET', 'POST'],
  '/teams/:id': ['PATCH', 'DELETE'],
  '/teams/:id/members': ['POST'],
  '/teams/:id/members/:userId': ['DELETE'],
  '/my-teams': ['GET'],
  '/planning/calendar': ['GET'],
  '/planning/preferences': ['GET', 'PUT'],
  '/planning/exceptions': ['GET', 'POST'],
  '/planning/exceptions/:id': ['PATCH', 'DELETE'],
  '/planning/availability': ['GET'],
  '/planning/drafts': ['GET', 'POST'],
  '/planning/drafts/:id': ['PATCH'],
  '/planning/drafts/:id/entries/:assignmentId': ['PUT'],
  '/planning/drafts/:id/ai-review': ['POST'],
  '/planning/ai/fixtures': ['GET'],
  '/planning/assignments': ['POST'],
  '/planning/email-imports': ['GET', 'POST'],
  '/planning/email-imports/status': ['GET'],
  '/planning/email-imports/:id/duplicates': ['GET', 'POST'],
  '/planning/email-imports/:id/approve': ['POST'],
  '/planning/email-imports/:id/reject': ['POST'],
  '/planning/duplicate-duties/:id': ['GET'],
  '/planning/assignments/:id': ['PATCH'],
  '/planning/tasks': ['POST'],
  '/planning/tasks/:id': ['PATCH'],
  '/planning/assignments/:id/progress': ['PUT'],
  '/planning/assignments/:id/release': ['POST'],
  '/planning/assignments/:id/ai-review': ['POST'],
  '/planning/assignments/:id/ai-approval': ['POST'],
  '/task-intelligence/ai-fixtures': ['GET'],
  '/task-intelligence/ai-review': ['POST'],
  '/activity': ['GET'],
  '/assistant': ['POST'],
  '/assistant/feedback': ['POST'],
  '/cases': ['GET', 'POST'],
  '/cases/:id': ['GET', 'PATCH'],
  '/cases/:id/assignee': ['POST'],
  '/cases/:id/archive': ['POST'],
  '/cases/:id/restore': ['POST'],
  '/cases/:id/cancel': ['POST'],
  '/cases/:id/reinstate': ['POST'],
  '/cases/:id/notes': ['POST'],
  '/cases/:id/notes/:eventId': ['PATCH'],
  '/cases/:id/notes/:eventId/withdraw': ['POST'],
  '/cases/:id/communications': ['POST'],
  '/cases/:id/communications/:eventId': ['PATCH'],
  '/cases/:id/communications/:eventId/void': ['POST'],
  '/cases/:id/stage': ['POST'],
  '/cases/:id/blockers': ['POST'],
  '/cases/:id/blockers/:blockerId': ['PATCH'],
  '/cases/:id/blockers/:blockerId/resolve': ['POST'],
  '/cases/:id/blockers/:blockerId/reopen': ['POST'],
  '/cases/:id/blockers/:blockerId/withdraw': ['POST'],
  '/cases/:id/blockers/:blockerId/reinstate': ['POST'],
  '/cases/:id/checkpoints': ['POST'],
  '/cases/:id/checkpoints/:checkpointId': ['PATCH'],
  '/cases/:id/checkpoints/:checkpointId/complete': ['POST'],
  '/cases/:id/checkpoints/:checkpointId/withdraw': ['POST'],
  '/cases/:id/checkpoints/:checkpointId/reinstate': ['POST'],
  '/cases/:id/evidence': ['POST'],
  '/cases/:id/evidence/:evidenceId': ['PATCH'],
  '/cases/:id/evidence/:evidenceId/file': ['GET', 'POST'],
  '/cases/:id/evidence/:evidenceId/verify': ['POST'],
  '/cases/:id/evidence/:evidenceId/withdraw': ['POST'],
  '/cases/:id/evidence/:evidenceId/reinstate': ['POST'],
  '/cases/:id/brief': ['POST'],
  '/cases/:id/contacts': ['GET', 'POST'],
  '/cases/:id/contacts/:contactId': ['PATCH'],
  '/cases/:id/contacts/:contactId/phone': ['POST'],
  '/cases/:id/contacts/:contactId/deactivate': ['POST'],
  '/cases/:id/contacts/:contactId/reactivate': ['POST'],
  '/cases/:id/contacts/:contactId/route': ['POST'],
  '/cases/:id/whatsapp/messages': ['GET'],
  '/cases/:id/whatsapp/drafts': ['GET'],
  '/cases/:id/whatsapp/drafts/:contactId': ['PUT', 'DELETE'],
  '/cases/:id/whatsapp/templates': ['GET'],
  '/cases/:id/whatsapp/draft-context': ['POST'],
  '/cases/:id/whatsapp/draft': ['POST'],
  '/cases/:id/whatsapp/summarize': ['POST'],
  '/cases/:id/whatsapp/translate': ['POST'],
  '/cases/:id/whatsapp/send': ['POST'],
  '/cases/:id/whatsapp/messages/:messageId/retry': ['POST'],
  '/cases/:id/whatsapp/messages/:messageId/reconcile': ['POST'],
  '/cases/:id/whatsapp/messages/:messageId/acknowledge': ['POST'],
  '/cases/:id/communications/analyze': ['POST'],
  '/cases/:id/communications/action': ['POST'],
  '/cases/:id/request/decision': ['POST'],
  '/cases/:id/reassignment': ['POST'],
  '/integrations/email-intake': ['POST'],
  '/case-intake': ['GET'],
  '/case-intake/:id': ['GET'],
  '/whatsapp/status': ['GET'],
  '/admin/whatsapp/settings': ['GET', 'PATCH'],
  '/admin/whatsapp/verify': ['POST'],
  '/whatsapp/stream': ['GET'],
  '/whatsapp/unmatched': ['GET'],
  '/whatsapp/unmatched/assign': ['POST'],
  '/whatsapp/unmatched/:messageId/assign': ['POST'],
  '/webhooks/whatsapp': ['GET', 'POST'],
  '/notifications': ['GET'],
  '/notifications/read': ['POST'],
}

// `requestsPerWindow` caps unauthenticated/failed-auth traffic per IP (15m), while verified authenticated users each
// receive their own `userRequestsPerWindow` bucket so staff sharing office/campus Wi-Fi NAT do not exhaust each other.
// `/api/health` and `/api/whatsapp/stream` use separate isolated buckets; AI and outbound WhatsApp keep tighter per-user limits.
export function createApp({ verifyToken, users, duties, cases = null, emailIntake = null, emailIntakePerMinute,
  requestsPerWindow = 300, userRequestsPerWindow = 1000, healthPerWindow = 1200, sseConnectPerWindow = 120,
  trustProxy = 0, assistant = null, assistantPerWindow = 30, whatsapp = null, whatsappPerWindow = 60,
  whatsappSync = null, readEmailSource = createEmailSourceReader() }) {
  const app = express()
  const planningAdvisor = createPlanningAdvisor({ assistant })
  const clientIpKey = (req) => ipKeyGenerator(req.ip || '127.0.0.1')
  const authResolutionCache = new WeakMap()

  async function resolveRequestAuth(req) {
    if (authResolutionCache.has(req)) return authResolutionCache.get(req)
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
    if (!token) {
      const outcome = { ok: false, status: 401, code: 'auth_required', message: 'Sign in to continue.', diag: null }
      authResolutionCache.set(req, outcome)
      return outcome
    }
    let identity
    try {
      identity = await verifyToken(token)
    } catch (err) {
      const status = err?.status === 403 || err?.status === 503 ? err.status : 401
      const code = err?.code || (status === 503 ? 'auth_service_unavailable' : 'token_invalid')
      const message = err?.code && err?.message
        ? err.message
        : 'Your sign-in has expired or is not valid. Sign in again.'
      const diag = err?.diagnostic || {
        errorName: err?.name || 'Error',
        errorCode: err?.code || err?.cause?.code || 'ERR_UNKNOWN',
        claim: err?.claim || null,
        reason: typeof err?.message === 'string' ? err.message.slice(0, 200) : 'verification_failed',
      }
      const outcome = { ok: false, status, code, message, diag }
      authResolutionCache.set(req, outcome)
      return outcome
    }
    try {
      const user = await users.upsertFromToken(identity)
      const outcome = { ok: true, user, identity, token }
      authResolutionCache.set(req, outcome)
      return outcome
    } catch (err) {
      const pgCode = err?.code || err?.cause?.code
      if (DB_DOWN_CODES.has(pgCode) || /timeout|terminating connection|Connection terminated/i.test(err?.message || '')) {
        const outcome = {
          ok: false,
          status: 503,
          dbUnavailable: true,
          code: 'database_unavailable',
          message: 'SyncAI database is temporarily unavailable. Try again shortly.',
          errorName: err?.name || 'Error',
          errorCode: pgCode || 'DB_UNAVAILABLE',
        }
        authResolutionCache.set(req, outcome)
        return outcome
      }
      const outcome = { ok: false, unexpectedErr: err }
      authResolutionCache.set(req, outcome)
      return outcome
    }
  }

  const unauthIpLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: requestsPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `unauth:${clientIpKey(req)}`,
    skip: async (req) => {
      if (req.path === '/health' || req.path === '/webhooks/whatsapp') return true
      const outcome = await resolveRequestAuth(req)
      if (outcome.ok || outcome.unexpectedErr || outcome.status === 503) return true
      return false
    },
    handler: (_req, res) => fail(res, 429, 'Too many requests. Wait a few minutes and try again.'),
  })
  const userLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: userRequestsPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `user:${req.user.id}`,
    skip: async (req) => {
      if (req.path === '/health' || req.path === '/webhooks/whatsapp' || req.path === '/whatsapp/stream') return true
      const outcome = await resolveRequestAuth(req)
      if (!outcome.ok) return true
      req.user = outcome.user
      req.identity = outcome.identity
      req.planningAuth = { officerId: outcome.user.id, tenantId: outcome.identity.tenantId, assertion: outcome.token }
      return false
    },
    handler: (_req, res) => fail(res, 429, 'Too many requests. Wait a few minutes and try again.'),
  })
  const healthLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: healthPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `health:${clientIpKey(req)}`,
    handler: (_req, res) => fail(res, 429, 'Too many health check requests. Wait a few minutes and try again.'),
  })
  const sseConnectLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: sseConnectPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `sse:${req.user.id}`,
    handler: (_req, res) => fail(res, 429, 'Too many live stream reconnections. Wait a few moments and try again.'),
  })
  const webhookIpLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Math.max(requestsPerWindow, 1200),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `webhook:${clientIpKey(req)}`,
    handler: (_req, res) => fail(res, 429, 'Too many requests. Wait a few minutes and try again.'),
  })
  const planningAiLimit = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, res) => res.status(429).json({ status: 'busy', message: 'AI review is busy. The schedule remains available.' }),
  })
  app.disable('x-powered-by')
  app.set('trust proxy', normalizeTrustProxy(trustProxy))

  // The API only ever returns JSON about people: never cache it, never sniff it, never frame it, never leak the URL.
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
  // Integration credentials are checked before parsing the smaller integration payload.
  app.post('/api/integrations/email-intake', ...emailIntakeReceiver(emailIntake, emailIntakePerMinute))
  // Writes only accept JSON (except case evidence upload routes which accept multipart/form-data).
  app.use((req, res, next) => {
    const isUploadRoute = req.method === 'POST' && /^\/api\/cases\/[^/]+\/evidence(?:\/[^/]+\/file)?\/?$/.test(req.path)
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && !isUploadRoute && req.is('application/json') === false) {
      return fail(res, 415, 'Send the request body as application/json.')
    }
    next()
  })
  app.use(express.json({
    limit: '100kb',
    verify: captureWhatsAppRawBody,
  }))

  const DB_DOWN_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', '57P01', '57P02', '57P03', '08000', '08001', '08003', '08006'])

  async function authenticate(req, res, next) {
    const outcome = await resolveRequestAuth(req)
    if (outcome.unexpectedErr) throw outcome.unexpectedErr
    if (!outcome.ok) {
      if (outcome.dbUnavailable) {
        console.error('[auth] User upsert failed because PostgreSQL is unavailable', JSON.stringify({
          method: req.method,
          path: req.path,
          errorName: outcome.errorName,
          errorCode: outcome.errorCode,
        }))
        return res.status(503).json({ code: outcome.code, message: outcome.message })
      }
      if (outcome.diag) {
        console.warn('[auth] Token verification failed', JSON.stringify({
          method: req.method,
          path: req.path,
          status: outcome.status,
          code: outcome.code,
          ...outcome.diag,
        }))
      }
      return res.status(outcome.status).json({ code: outcome.code, message: outcome.message })
    }
    req.user = outcome.user
    req.identity = outcome.identity
    req.planningAuth = { officerId: outcome.user.id, tenantId: outcome.identity.tenantId, assertion: outcome.token }
    next()
  }

  // Approved, with one of the given roles. Checked on every request from the database, never from the browser.
  const allow = (...roles) => (req, res, next) => {
    if (req.user.status !== 'active') return fail(res, 403, 'Your account is waiting for approval.')
    if (roles.length && !roles.includes(req.user.role)) return fail(res, 403, 'You do not have access to this.')
    next()
  }

  const api = express.Router()

  api.get('/health', healthLimit, async (_req, res) => {
    try {
      await users.ping()
      res.json({ ok: true, db: 'up' })
    } catch {
      res.status(503).json({ ok: false, db: 'down' })
    }
  })

  // Meta WhatsApp webhooks: never require Entra ID user auth; strictly verify token / HMAC-SHA256 over raw body.
  api.use('/webhooks/whatsapp', webhookIpLimit)
  mountWhatsAppWebhookRoutes(api, {
    whatsapp,
    processWebhook: cases ? (parsed) => cases.processWebhookPayload(parsed) : null,
    fail,
  })

  // Rate limit unauthenticated/failed-auth traffic by IP, then verified authenticated traffic by req.user.id
  // directly inside Express's router chain before all protected routes.
  api.use(unauthIpLimit)
  api.use(userLimit)

  // Pending and disabled accounts can still load their own account status.
  const ownRecord = async (user) => ({ ...user, teams: await users.teamsOf(user.id) })
  api.get('/me', authenticate, async (req, res) => res.json(await ownRecord(req.user)))

  function sessionEvent(action) {
    return async (req, res) => {
      const { eventId, switched } = req.body ?? {}
      if (typeof eventId !== 'string' || !UUID.test(eventId)) return fail(res, 400, 'eventId must be a UUID.')
      await users.recordSessionEvent(req.user.id, action, eventId, action === 'signed_in' && switched === true)
      if (action === 'signed_in') return res.json(await ownRecord(req.user))
      res.status(204).end()
    }
  }

  api.post('/signin', authenticate, sessionEvent('signed_in'))
  api.post('/signout', authenticate, sessionEvent('signed_out'))
  api.post('/workspace-open', authenticate, sessionEvent('opened'))

  api.get('/users', authenticate, allow('admin'), async (_req, res) => res.json(await users.list()))

  api.patch('/users/:id', authenticate, allow('admin'), async (req, res) => {
    const { role, status } = req.body ?? {}
    if (!UUID.test(req.params.id)) return fail(res, 404, 'User not found.')
    if (role === undefined && status === undefined) return fail(res, 400, 'Nothing to change: send role and/or status.')
    if (role !== undefined && !ROLES.includes(role)) return fail(res, 400, `role must be one of ${ROLES.join(', ')}.`)
    if (status !== undefined && !STATUSES.includes(status)) return fail(res, 400, `status must be one of ${STATUSES.join(', ')}.`)
    if (req.params.id === req.user.id) return fail(res, 400, 'You cannot change your own role or status.')
    const updated = await users.update(req.params.id, { role, status }, req.user.id)
    return updated ? res.json(updated) : fail(res, 404, 'User not found.')
  })

  // ---- Teams ----
  // Admins arrange teams but see no one's work. Managers only ever get the teams they lead.
  const teamId = (req, res, next) => (UUID.test(req.params.id) ? next() : fail(res, 404, 'Team not found.'))

  api.get('/teams', authenticate, allow('admin'), async (_req, res) => res.json(await users.listTeams()))

  api.post('/teams', authenticate, allow('admin'), async (req, res) => {
    res.status(201).json(await users.createTeam(cleanTeamName(req.body?.name), req.user.id))
  })

  api.patch('/teams/:id', authenticate, allow('admin'), teamId, async (req, res) => {
    res.json(await users.renameTeam(req.params.id, cleanTeamName(req.body?.name), req.user.id))
  })

  api.delete('/teams/:id', authenticate, allow('admin'), teamId, async (req, res) => {
    await users.deleteTeam(req.params.id, req.user.id)
    res.status(204).end()
  })

  api.post('/teams/:id/members', authenticate, allow('admin'), teamId, async (req, res) => {
    const { userId, kind } = req.body ?? {}
    if (!UUID.test(userId ?? '')) return fail(res, 400, 'userId must be a user id.')
    if (!KINDS.includes(kind)) return fail(res, 400, 'kind must be manager or member.')
    await users.addToTeam(req.params.id, userId, kind, req.user.id)
    res.status(204).end()
  })

  api.delete('/teams/:id/members/:userId', authenticate, allow('admin'), teamId, async (req, res) => {
    if (!UUID.test(req.params.userId)) return fail(res, 404, 'They’re not in this team.')
    await users.removeFromTeam(req.params.id, req.params.userId, req.user.id)
    res.status(204).end()
  })

  api.get('/my-teams', authenticate, allow('manager'), async (req, res) => res.json(await users.teamsManagedBy(req.user.id)))

  api.get('/planning/calendar', authenticate, allow('member', 'manager'), async (req, res) => {
    res.json(await duties.list(req.user, calendarRange(req.query)))
  })

  api.get('/planning/preferences', authenticate, allow('member', 'manager'), async (req, res) => {
    res.json(await duties.preferences(req.user))
  })

  api.put('/planning/preferences', authenticate, allow('member', 'manager'), async (req, res) => {
    if (Object.hasOwn(req.body ?? {}, 'officerId')) return fail(res, 400, 'Schedule preferences apply to your own account.')
    res.json(await duties.savePreferences(req.user, preferencesInput(req.body)))
  })

  api.get('/planning/exceptions', authenticate, allow('member', 'manager'), async (req, res) => {
    res.json({ exceptions: await duties.exceptions(req.user) })
  })

  api.post('/planning/exceptions', authenticate, allow('member', 'manager'), async (req, res) => {
    res.status(201).json(await duties.saveException(req.user, null, null, exceptionInput(req.body ?? {})))
  })

  function exceptionMutation(req, res, next) {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Availability exception not found.')
    const revision = Number(req.query.revision)
    if (!Number.isInteger(revision) || revision < 1) return fail(res, 400, 'Provide the current exception revision.')
    req.exceptionRevision = revision
    next()
  }

  api.patch('/planning/exceptions/:id', authenticate, allow('member', 'manager'), exceptionMutation, async (req, res) => {
    res.json(await duties.saveException(req.user, req.params.id, req.exceptionRevision, exceptionInput(req.body ?? {})))
  })

  api.delete('/planning/exceptions/:id', authenticate, allow('member', 'manager'), exceptionMutation, async (req, res) => {
    await duties.saveException(req.user, req.params.id, req.exceptionRevision, null)
    res.status(204).end()
  })

  api.get('/planning/availability', authenticate, allow('member', 'manager'), async (req, res) => {
    res.json(await duties.availability(req.user, calendarRange(req.query), req.planningAuth))
  })

  api.get('/planning/drafts', authenticate, allow('member', 'manager'), async (req, res) => {
    res.json({ draft: await duties.activeDraft(req.user) })
  })

  api.post('/planning/drafts', authenticate, allow('member', 'manager'), async (req, res) => {
    const previousDraftId = req.body?.previousDraftId ?? null
    if (previousDraftId !== null && (typeof previousDraftId !== 'string' || !UUID.test(previousDraftId))) {
      return fail(res, 400, 'Provide a valid previous draft ID.')
    }
    const revision = req.body?.revision
    if (revision != null && (!Number.isInteger(revision) || revision < 1)) return fail(res, 400, 'Provide the current draft revision.')
    res.status(201).json({ draft: await duties.generateDraft(req.user, { ...scheduleRange(req.body ?? {}), previousDraftId, revision }, req.planningAuth) })
  })

  api.patch('/planning/drafts/:id', authenticate, allow('member', 'manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Schedule draft not found.')
    const action = req.body?.action
    if (!['accept', 'discard'].includes(action)) return fail(res, 400, 'Choose whether to accept or discard the draft.')
    const revision = req.body?.revision
    if (revision != null && (!Number.isInteger(revision) || revision < 1)) return fail(res, 400, 'Provide the current draft revision.')
    res.json(await duties.resolveDraft(req.user, req.params.id, action, req.planningAuth, revision))
  })

  api.put('/planning/drafts/:id/entries/:assignmentId', authenticate, allow('member', 'manager'), async (req, res) => {
    const { id, assignmentId } = req.params
    if (!UUID.test(id) || !UUID.test(assignmentId)) return fail(res, 404, 'Draft or duty not found.')
    const { revision, startAt, segmentIndex = 1 } = req.body ?? {}
    if (!Number.isInteger(revision) || revision < 1) return fail(res, 400, 'Provide the current draft revision.')
    if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 1440) return fail(res, 400, 'Choose a valid duty segment.')
    const nextStart = startAt === null ? null : planningInstant(startAt)
    res.json({ draft: await duties.editDraft(req.user, id, revision, assignmentId, nextStart, req.planningAuth, segmentIndex) })
  })

  api.get('/planning/email-imports/status', authenticate, allow('member'), async (req, res) => {
    const { listId, taskId } = req.query
    if (![listId, taskId].every((id) => typeof id === 'string' && id.length > 0 && id.length <= 1024)) return fail(res, 400, 'Invalid task reference.')
    res.json({ import: await duties.emailImportStatus(req.user, listId, taskId) })
  })

  api.post('/planning/email-imports', authenticate, allow('member'), async (req, res) => {
    const source = await readEmailSource(req.identity, req.body?.source)
    try {
      res.status(201).json(await duties.submitEmailImport(req.user, source, req.body?.duty, req.body?.duplicateReview))
    } catch (error) {
      if (error.duplicatePairs?.length && planningAdvisor) {
        error.extra.ai = await Promise.all(error.duplicatePairs.map(async (pair) => ({ id: pair.id, ...await planningAdvisor.compareDuplicate(pair, req.user.id) })))
      }
      throw error
    }
  })

  api.get('/planning/email-imports', authenticate, allow('manager'), async (req, res) => {
    res.json({ imports: await duties.emailImportQueue(req.user) })
  })

  const reviewImportDuplicates = async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 400, 'Invalid review reference.')
    const result = await duties.emailImportDuplicates(req.user, req.params.id, req.method === 'POST' ? req.body : undefined)
    const ai = await Promise.all(result.pairs.map(async (pair) => ({ id: pair.id, ...await planningAdvisor.compareDuplicate(pair, req.user.id) })))
    res.json({ ...result, ai })
  }
  api.get('/planning/email-imports/:id/duplicates', authenticate, allow('manager'), reviewImportDuplicates)
  api.post('/planning/email-imports/:id/duplicates', authenticate, allow('manager'), reviewImportDuplicates)

  api.post('/planning/email-imports/:id/approve', authenticate, allow('manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 400, 'Invalid review reference.')
    res.json(await duties.approveEmailImport(req.user, req.params.id, req.body))
  })
  api.post('/planning/email-imports/:id/reject', authenticate, allow('manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 400, 'Invalid review reference.')
    res.json(await duties.rejectEmailImport(req.user, req.params.id, req.body))
  })
  api.get('/planning/duplicate-duties/:id', authenticate, allow('member', 'manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    res.json({ duty: await duties.duplicateDutyDetails(req.user, req.params.id) })
  })
  api.post('/planning/assignments', authenticate, allow('manager'), async (req, res) => {
    res.status(201).json(await duties.create(req.user, dutyInput(req.body)))
  })

  api.patch('/planning/assignments/:id', authenticate, allow('manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    res.json(await duties.update(req.user, req.params.id, dutyChange(req.body)))
  })

  // Phase 5A (A001 Quick Task Capture): an officer adds, edits or deletes their own flexible tasks. The officer is always
  // the signed-in member; the request never names one.
  api.post('/planning/tasks', authenticate, allow('member'), async (req, res) => {
    res.status(201).json(await duties.createOwnTasks(req.user, ownTaskBatch(req.body, req.user.id)))
  })
  api.patch('/planning/tasks/:id', authenticate, allow('member'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    res.json(await duties.changeOwnTask(req.user, req.params.id, ownTaskChange(req.body, req.user.id)))
  })

  api.put('/planning/assignments/:id/progress', authenticate, allow('member', 'manager'), async (req, res) => {
    const entryId = req.body?.entryId ?? null
    if (!UUID.test(req.params.id) || (entryId !== null && (typeof entryId !== 'string' || !UUID.test(entryId)))) {
      return fail(res, 404, 'Scheduled duty not found.')
    }
    res.json(await duties.recordProgress(req.user, req.params.id, entryId, progressInput(req.body ?? {})))
  })

  // An officer returns one of their own accepted flexible blocks to Unscheduled Tasks (Phase 3D.2 Sub-batch 4B).
  api.post('/planning/assignments/:id/release', authenticate, allow('member', 'manager'), async (req, res) => {
    const entryId = req.body?.entryId
    if (!UUID.test(req.params.id) || typeof entryId !== 'string' || !UUID.test(entryId)) {
      return fail(res, 404, 'This block was not found in your plan.')
    }
    res.json(await duties.releaseEntry(req.user, req.params.id, entryId))
  })

  api.get('/planning/ai/fixtures', authenticate, allow('manager'), (_req, res) => {
    res.json({ fixtures: Object.values(PLANNING_AI_FIXTURES) })
  })

  api.get('/task-intelligence/ai-fixtures', authenticate, allow('member', 'manager'), (_req, res) => {
    res.json(planningAdvisor.emailFixtures())
  })

  api.post('/task-intelligence/ai-review', authenticate, allow('member', 'manager'), planningAiLimit, async (req, res) => {
    const result = await planningAdvisor.reviewEmailTask(req.body, req.user.id)
    res.status(result.status === 'restricted' ? 403 : 200).json(result)
  })

  api.post('/planning/assignments/:id/ai-review', authenticate, allow('member', 'manager'), planningAiLimit, async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    const duty = await duties.aiDuty(req.user, req.params.id)
    const result = await planningAdvisor.reviewDuty(duty)
    res.json({ ...result, ...(result.status === 'available' && {
      current: { priority: duty.priority, requiresFocus: duty.requiresFocus, minSegmentMinutes: duty.minSegmentMinutes },
      canApprove: req.user.role === 'manager' && req.user.id !== duty.officer_id && duty.type === 'flexible' && !duty.booked,
    }) })
  })

  api.post('/planning/assignments/:id/ai-approval', authenticate, allow('manager'), async (req, res) => {
    const { recommendationId, changes, minSegmentMinutes } = req.body ?? {}
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    if (typeof recommendationId !== 'string' || !UUID.test(recommendationId) || !Array.isArray(changes)
      || !changes.length || changes.length > 3 || new Set(changes).size !== changes.length
      || changes.some((item) => !['priority', 'focus', 'split'].includes(item))) {
      return fail(res, 400, 'Select the recommended changes to approve.')
    }
    const duty = await duties.aiDuty(req.user, req.params.id, true)
    const advice = await planningAdvisor.approval(duty, recommendationId)
    if (!advice) return res.status(409).json({ code: 'ai_recommendation_expired', message: 'The recommendation expired or the duty changed. Request a new review.' })
    res.json(await duties.approveAdvice(req.user, duty, advice, changes, minSegmentMinutes))
  })

  api.post('/planning/drafts/:id/ai-review', authenticate, allow('member', 'manager'), planningAiLimit, async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Schedule draft not found.')
    const { draft, permitted } = await duties.aiDraft(req.user, req.params.id)
    if (req.body?.revision !== draft.revision) return res.status(409).json({ message: 'The draft changed. Reopen it before requesting AI review.' })
    res.json(await planningAdvisor.reviewDraft(draft, permitted))
  })

  // The audit trail, newest first. Admins only; read-only by design (there is no route to edit or delete it).
  api.get('/activity', authenticate, allow('admin'), async (req, res) => {
    const { limit = '50', before, person, action, date } = req.query
    const n = Number(limit)
    if (!Number.isInteger(n) || n < 1 || n > 100) return fail(res, 400, 'limit must be a whole number from 1 to 100.')
    if (before !== undefined && !/^\d{1,18}$/.test(before)) return fail(res, 400, 'before must be an activity id.')
    if (person !== undefined && !UUID.test(person)) return fail(res, 400, 'person must be a user id.')
    if (action !== undefined && !ACTIONS.includes(action)) return fail(res, 400, `action must be one of ${ACTIONS.join(', ')}.`) 
    if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || date.startsWith('0000') || new Date(date).toJSON()?.slice(0, 10) !== date)) return fail(res, 400, 'date must be in YYYY-MM-DD format.')
    const [rows, summary] = await Promise.all([
      users.listActivity({ limit: n + 1, before, person, action, date }),
      users.activitySummary(),
    ])
    const items = rows.slice(0, n)
    res.json({ items, summary, nextBefore: rows.length > n ? items.at(-1).id : null })
  })

  // Ask SyncAI. Any signed-in person who isn't disabled (pending people can ask how SyncAI works).
  // Its own, tighter limit per person: every question is a paid call to the AI service.
  const assistantLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: assistantPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, res) => fail(res, 429, 'You have asked a lot of questions. Wait a few minutes and try again.'),
  })
  api.post('/assistant', authenticate, async (req, res, next) => {
    if (req.user.status === 'disabled') return fail(res, 403, 'Your access to SyncAI is turned off.')
    next()
  }, assistantLimit, async (req, res) => {
    if (!assistant?.configured) return res.status(503).json({ message: 'Ask SyncAI is not connected to its AI service yet.', code: 'assistant_off' })
    const language = ['en', 'zh', 'ms', 'ta'].includes(req.body?.language) ? req.body.language : 'en'
    const role = req.user.status === 'active' ? req.user.role : 'pending user'
    // Insight figures: admins' are counted here from the user store; members' and managers' come from the browser
    // (counts of cases they can already see) and are rebuilt from a fixed schema of numbers. Pending people get none.
    const context = role === 'admin'
      ? adminContext(await users.list(), await users.listTeams())
      : cleanCaseContext(req.body?.context, role)
    // Guardrail events are counted like 👍/👎: no person, question or answer is recorded.
    const onGuard = (action) => Promise.resolve(users.logActivity(null, action, null, {})).catch(() => {})
    const options = { language, role, context, onGuard }
    if (req.body?.stream !== true) return res.json({ reply: await assistant.ask(req.body?.messages, options) })

    // Streamed as plain text while it's written. A failure before the first piece is a normal JSON error;
    // a failure after it ends the text with STREAM_ERROR so the app can say the answer was cut off.
    const stop = new AbortController()
    res.on('close', () => stop.abort())
    const pieces = assistant.stream(req.body?.messages, options, stop.signal)
    const first = await pieces.next()
    res.status(200).set({ 'Content-Type': 'text/plain; charset=utf-8', 'X-Accel-Buffering': 'no' })
    if (!first.done) res.write(first.value)
    try {
      for await (const piece of pieces) res.write(piece)
    } catch (err) {
      if (!stop.signal.aborted) {
        console.error('Ask SyncAI stream failed', err)
        res.write(STREAM_ERROR)
      }
    }
    res.end()
  })

  // 👍/👎 on an AI answer. Recorded anonymously and without the question or answer, so admins see how helpful
  // Ask SyncAI is without anyone's conversation or identity being kept.
  api.post('/assistant/feedback', authenticate, async (req, res) => {
    if (req.user.status === 'disabled') return fail(res, 403, 'Your access to SyncAI is turned off.')
    if (typeof req.body?.helpful !== 'boolean') return fail(res, 400, 'helpful must be true or false.')
    await users.logActivity(null, req.body.helpful ? 'assistant_helpful' : 'assistant_not_helpful', null, {})
    res.status(204).end()
  })

  // ---- Case Action Centre ----
  // Active managers and team members only; admins manage access, not casework. The store scopes every query to
  // the person's own team places, so ids in the URL can't reach another team's cases (they answer 404).
  const caseAccess = [authenticate, allow('manager', 'member'), (req, res, next) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    if (req.params.id !== undefined && !UUID.test(req.params.id)) return fail(res, 404, 'Case not found.')
    next()
  }]
  api.get('/cases', ...caseAccess, async (req, res) => {
    const out = await cases.list(req.user, req.query)
    if (whatsappSync && out?.whatsappStatus) {
      out.whatsappStatus.realtimeSync = { listening: Boolean(whatsappSync.stats?.pgListening), activeStreams: whatsappSync.stats?.subscribers ?? 0 }
    }
    res.json(out)
  })
  api.post('/cases', ...caseAccess, async (req, res) => {
    const saved = await cases.create(req.user, req.body)
    const { deduplicated, ...payload } = saved
    res.status(deduplicated ? 200 : 201).json(payload)
  })
  api.get('/cases/:id', ...caseAccess, async (req, res) => {
    const kase = await cases.get(req.user, req.params.id)
    return kase ? res.json(kase) : fail(res, 404, 'Case not found.')
  })
  api.patch('/cases/:id', ...caseAccess, async (req, res) => res.json(await cases.update(req.user, req.params.id, req.body)))
  api.post('/cases/:id/assignee', ...caseAccess, async (req, res) => res.json(await cases.changeAssignee(req.user, req.params.id, req.body)))
  api.post('/cases/:id/archive', ...caseAccess, async (req, res) => res.json(await cases.archive(req.user, req.params.id, req.body)))
  api.post('/cases/:id/restore', ...caseAccess, async (req, res) => res.json(await cases.restore(req.user, req.params.id, req.body)))
  api.post('/cases/:id/cancel', ...caseAccess, async (req, res) => res.json(await cases.cancel(req.user, req.params.id, req.body)))
  api.post('/cases/:id/reinstate', ...caseAccess, async (req, res) => res.json(await cases.reinstate(req.user, req.params.id, req.body)))
  api.post('/cases/:id/notes', ...caseAccess, async (req, res) => res.json(await cases.addNote(req.user, req.params.id, req.body)))
  api.patch('/cases/:id/notes/:eventId', ...caseAccess, async (req, res) => res.json(await cases.updateNote(req.user, req.params.id, req.params.eventId, req.body)))
  api.post('/cases/:id/notes/:eventId/withdraw', ...caseAccess, async (req, res) => res.json(await cases.withdrawNote(req.user, req.params.id, req.params.eventId, req.body)))
  api.post('/cases/:id/communications', ...caseAccess, async (req, res) => res.json(await cases.logCommunication(req.user, req.params.id, req.body)))
  api.patch('/cases/:id/communications/:eventId', ...caseAccess, async (req, res) => res.json(await cases.updateCommunication(req.user, req.params.id, req.params.eventId, req.body)))
  api.post('/cases/:id/communications/:eventId/void', ...caseAccess, async (req, res) => res.json(await cases.voidCommunication(req.user, req.params.id, req.params.eventId, req.body)))
  api.post('/cases/:id/stage', ...caseAccess, async (req, res) => res.json(await cases.moveStage(req.user, req.params.id, req.body)))

  // Blockers CRUD
  api.post('/cases/:id/blockers', ...caseAccess, async (req, res) => res.status(201).json(await cases.addBlocker(req.user, req.params.id, req.body)))
  api.patch('/cases/:id/blockers/:blockerId', ...caseAccess, async (req, res) => res.json(await cases.updateBlocker(req.user, req.params.id, req.params.blockerId, req.body)))
  api.post('/cases/:id/blockers/:blockerId/resolve', ...caseAccess, async (req, res) => res.json(await cases.resolveBlocker(req.user, req.params.id, req.params.blockerId, req.body)))
  api.post('/cases/:id/blockers/:blockerId/reopen', ...caseAccess, async (req, res) => res.json(await cases.reopenBlocker(req.user, req.params.id, req.params.blockerId, req.body)))
  api.post('/cases/:id/blockers/:blockerId/withdraw', ...caseAccess, async (req, res) => res.json(await cases.withdrawBlocker(req.user, req.params.id, req.params.blockerId, req.body)))
  api.post('/cases/:id/blockers/:blockerId/reinstate', ...caseAccess, async (req, res) => res.json(await cases.reinstateBlocker(req.user, req.params.id, req.params.blockerId, req.body)))

  // Checkpoints CRUD
  api.post('/cases/:id/checkpoints', ...caseAccess, async (req, res) => res.status(201).json(await cases.addCheckpoint(req.user, req.params.id, req.body)))
  api.patch('/cases/:id/checkpoints/:checkpointId', ...caseAccess, async (req, res) => res.json(await cases.updateCheckpoint(req.user, req.params.id, req.params.checkpointId, req.body)))
  api.post('/cases/:id/checkpoints/:checkpointId/complete', ...caseAccess, async (req, res) => res.json(await cases.completeCheckpoint(req.user, req.params.id, req.params.checkpointId, req.body)))
  api.post('/cases/:id/checkpoints/:checkpointId/withdraw', ...caseAccess, async (req, res) => res.json(await cases.withdrawCheckpoint(req.user, req.params.id, req.params.checkpointId, req.body)))
  api.post('/cases/:id/checkpoints/:checkpointId/reinstate', ...caseAccess, async (req, res) => res.json(await cases.reinstateCheckpoint(req.user, req.params.id, req.params.checkpointId, req.body)))

  // Evidence attachment CRUD (multipart file upload + metadata)
  async function extractUploadedFile(fd) {
    const entry = fd.get('file')
    if (!entry || typeof entry === 'string') return null
    const buf = Buffer.from(await entry.arrayBuffer())
    return { buffer: buf, originalName: entry.name || 'attachment', declaredType: entry.type || '' }
  }
  api.post('/cases/:id/evidence', ...caseAccess, async (req, res) => {
    if (req.is('multipart/form-data')) {
      const fd = await readMultipartFormData(req)
      const file = await extractUploadedFile(fd)
      const body = {
        title: fd.get('title'),
        description: fd.get('description') ?? '',
        type: fd.get('type') || 'Document',
        requiredForClosure: fd.get('requiredForClosure') !== 'false',
        status: fd.get('status') || undefined,
      }
      return res.status(201).json(await cases.addEvidence(req.user, req.params.id, body, file))
    }
    if (req.is('application/json') === false) return fail(res, 415, 'Send JSON or multipart/form-data.')
    return res.status(201).json(await cases.addEvidence(req.user, req.params.id, req.body, null))
  })
  api.post('/cases/:id/evidence/:evidenceId/file', ...caseAccess, async (req, res) => {
    const fd = await readMultipartFormData(req)
    const file = await extractUploadedFile(fd)
    if (!file) return fail(res, 400, 'Select a file to upload.')
    const reason = fd.get('reason') ?? ''
    return res.json(await cases.uploadEvidenceFile(req.user, req.params.id, req.params.evidenceId, file, { reason }))
  })
  api.get('/cases/:id/evidence/:evidenceId/file', ...caseAccess, async (req, res) => {
    const file = await cases.getEvidenceFile(req.user, req.params.id, req.params.evidenceId, req.query.revision ?? null)
    if (!file) return fail(res, 404, 'Evidence attachment not found.')
    const disposition = req.query.disposition === 'inline' ? 'inline' : 'attachment'
    const safeName = String(file.fileName || 'evidence').replace(/["\r\n]/g, '_')
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': `${disposition}; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'",
    })
    res.send(file.data)
  })
  api.patch('/cases/:id/evidence/:evidenceId', ...caseAccess, async (req, res) => res.json(await cases.updateEvidence(req.user, req.params.id, req.params.evidenceId, req.body)))
  api.post('/cases/:id/evidence/:evidenceId/verify', ...caseAccess, async (req, res) => res.json(await cases.verifyEvidence(req.user, req.params.id, req.params.evidenceId, req.body)))
  api.post('/cases/:id/evidence/:evidenceId/withdraw', ...caseAccess, async (req, res) => res.json(await cases.withdrawEvidence(req.user, req.params.id, req.params.evidenceId, req.body)))
  api.post('/cases/:id/evidence/:evidenceId/reinstate', ...caseAccess, async (req, res) => res.json(await cases.reinstateEvidence(req.user, req.params.id, req.params.evidenceId, req.body)))

  // Privacy-safe AI Case Brief (Groq with deterministic fallback)
  api.post('/cases/:id/brief', ...caseAccess, async (req, res) => {
    const brief = await cases.getBriefInput(req.user, req.params.id)
    if (!brief) return fail(res, 404, 'Case not found.')
    const language = ['en', 'zh', 'ms', 'ta'].includes(req.body?.language) ? req.body.language : 'en'
    let aiSummary = null
    let aiPriority = null
    let aiRisks = null
    let aiRecommendations = null
    let aiSource = 'deterministic_fallback'
    let fallbackReason = 'AI service is not configured.'
    if (assistant?.configured && assistant.summarizeCaseBrief) {
      try {
        const aiResult = await assistant.summarizeCaseBrief(brief.sanitizedForAi, { language })
        if (typeof aiResult === 'string') {
          aiSummary = aiResult
        } else if (aiResult) {
          aiSummary = aiResult.summary ?? null
          aiPriority = aiResult.priorityAssessment ?? null
          aiRisks = Array.isArray(aiResult.risks) && aiResult.risks.length ? aiResult.risks : null
          aiRecommendations = Array.isArray(aiResult.recommendations) && aiResult.recommendations.length ? aiResult.recommendations : null
        }
        if (aiSummary) {
          aiSource = 'groq'
          fallbackReason = null
        }
      } catch (err) {
        fallbackReason = err.message || 'AI service unavailable; using deterministic brief.'
      }
    }
    const { sanitizedForAi: _omitted, ...publicBrief } = brief
    res.json({
      ...publicBrief,
      aiSummary,
      aiPriority,
      aiRisks,
      aiRecommendations,
      aiSource,
      model: aiSummary ? GROQ_MODEL : null,
      fallbackReason,
    })
  })

  // Persistent operational notifications
  api.get('/notifications', authenticate, allow('manager', 'member'), async (req, res) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.listNotifications(req.user))
  })
  api.post('/notifications/read', authenticate, allow('manager', 'member'), async (req, res) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.markNotificationsRead(req.user, req.body?.ids))
  })

  // ---- WhatsApp Cloud API, Contacts, Groq Drafting & Communication Intelligence ----
  const whatsappSendLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: whatsappPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, res) => fail(res, 429, 'Too many WhatsApp messages sent in a short window. Wait a few minutes and try again.'),
  })
  const defaultWhatsappStatus = {
    enabled: false,
    outboundConfigured: false,
    templatesConfigured: false,
    wabaConfigured: false,
    webhookConfigured: false,
    webhookReceiving: false,
    webhookUrlConfigured: false,
    displayPhoneNumber: null,
    businessDisplayName: 'EM Services / Town Council Operations Desk',
    aiDraftingEnabled: true,
    allowCustomerRepliesOnly: true,
    allowlistActive: false,
    allowlistCount: 0,
    apiVersion: 'v22.0',
    retentionDays: 180,
    lastWebhookAt: null,
    lastInboundAt: null,
    lastOutboundAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    lastVerifiedAt: null,
    lastVerifyOk: null,
    realtimeSync: null,
  }
  const readWhatsAppStatus = async () => {
    if (cases?.getWhatsAppOrgSettings) {
      return cases.getWhatsAppOrgSettings({ whatsappSync })
    }
    const base = whatsapp ? whatsapp.getPublicStatus() : defaultWhatsappStatus
    return {
      ...defaultWhatsappStatus,
      ...base,
      realtimeSync: whatsappSync ? { listening: Boolean(whatsappSync.stats?.pgListening), activeStreams: whatsappSync.stats?.subscribers ?? 0 } : null,
    }
  }

  api.get('/whatsapp/status', authenticate, allow('admin', 'manager', 'member'), async (_req, res) => {
    res.json(await readWhatsAppStatus())
  })
  api.get('/admin/whatsapp/settings', authenticate, allow('admin'), async (_req, res) => {
    res.json(await readWhatsAppStatus())
  })
  api.patch('/admin/whatsapp/settings', authenticate, allow('admin'), async (req, res) => {
    if (!cases?.updateWhatsAppOrgSettings) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.updateWhatsAppOrgSettings(req.user, req.body, { whatsappSync }))
  })
  api.post('/admin/whatsapp/verify', authenticate, allow('admin'), async (req, res) => {
    if (!cases?.verifyWhatsAppConnection) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.verifyWhatsAppConnection(req.user, { whatsappSync }))
  })
  api.get('/whatsapp/stream', authenticate, allow('manager', 'member'), sseConnectLimit, (req, res) => {
    if (!whatsappSync || !cases) return fail(res, 503, 'Live WhatsApp stream is not available.')
    return whatsappSync.subscribe(req, res)
  })
  api.get('/whatsapp/unmatched', authenticate, allow('manager', 'member'), async (req, res) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.listUnmatchedMessages(req.user))
  })
  api.post('/whatsapp/unmatched/assign', authenticate, allow('manager', 'member'), async (req, res) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.assignUnmatchedConversation(req.user, req.body))
  })
  api.post('/whatsapp/unmatched/:messageId/assign', authenticate, allow('manager', 'member'), async (req, res) => {
    if (!cases) return fail(res, 503, 'The case service is not available.')
    res.json(await cases.assignUnmatchedMessage(req.user, req.params.messageId, req.body))
  })

  api.get('/cases/:id/contacts', ...caseAccess, async (req, res) => {
    const out = await cases.listContacts(req.user, req.params.id)
    if (whatsappSync && out?.whatsappStatus) {
      out.whatsappStatus.realtimeSync = { listening: Boolean(whatsappSync.stats?.pgListening), activeStreams: whatsappSync.stats?.subscribers ?? 0 }
    }
    res.json(out)
  })
  api.post('/cases/:id/contacts', ...caseAccess, async (req, res) => {
    res.status(201).json(await cases.upsertContact(req.user, req.params.id, req.body))
  })
  api.patch('/cases/:id/contacts/:contactId', ...caseAccess, async (req, res) => {
    res.json(await cases.upsertContact(req.user, req.params.id, req.body, req.params.contactId))
  })
  api.post('/cases/:id/contacts/:contactId/phone', ...caseAccess, async (req, res) => {
    res.json(await cases.revealContactPhone(req.user, req.params.id, req.params.contactId))
  })
  api.post('/cases/:id/contacts/:contactId/deactivate', ...caseAccess, async (req, res) => {
    res.json(await cases.deactivateContact(req.user, req.params.id, req.params.contactId, req.body))
  })
  api.post('/cases/:id/contacts/:contactId/reactivate', ...caseAccess, async (req, res) => {
    res.json(await cases.reactivateContact(req.user, req.params.id, req.params.contactId, req.body))
  })
  api.post('/cases/:id/contacts/:contactId/route', ...caseAccess, async (req, res) => {
    res.json(await cases.setConversationRoute(req.user, req.params.id, req.params.contactId, req.body))
  })

  api.get('/cases/:id/whatsapp/messages', ...caseAccess, async (req, res) => {
    const out = await cases.listWhatsAppMessages(req.user, req.params.id, req.query)
    if (whatsappSync && out?.whatsappStatus) {
      out.whatsappStatus.realtimeSync = { listening: Boolean(whatsappSync.stats?.pgListening), activeStreams: whatsappSync.stats?.subscribers ?? 0 }
    }
    res.json(out)
  })
  api.get('/cases/:id/whatsapp/drafts', ...caseAccess, async (req, res) => {
    res.json(await cases.listWhatsAppDrafts(req.user, req.params.id))
  })
  api.put('/cases/:id/whatsapp/drafts/:contactId', ...caseAccess, async (req, res) => {
    res.json(await cases.saveWhatsAppDraft(req.user, req.params.id, req.params.contactId, req.body))
  })
  api.delete('/cases/:id/whatsapp/drafts/:contactId', ...caseAccess, async (req, res) => {
    res.json(await cases.discardWhatsAppDraft(req.user, req.params.id, req.params.contactId))
  })
  api.get('/cases/:id/whatsapp/templates', ...caseAccess, async (req, res) => {
    const kase = await cases.get(req.user, req.params.id)
    if (!kase) return fail(res, 404, 'Case not found.')
    res.json(whatsapp ? await whatsapp.listTemplates({ force: req.query.refresh === '1' }) : { configured: false, templates: [] })
  })
  api.post('/cases/:id/whatsapp/draft-context', ...caseAccess, async (req, res) => {
    const ctx = await cases.buildDraftContext(req.user, req.params.id, req.body)
    res.json({ preview: ctx.preview })
  })
  api.post('/cases/:id/whatsapp/draft', ...caseAccess, assistantLimit, async (req, res) => {
    const status = await readWhatsAppStatus()
    if (status?.aiDraftingEnabled === false) {
      return res.status(409).json({ code: 'ai_drafting_disabled', message: 'AI reply drafting is turned off in organisation WhatsApp settings.' })
    }
    const requestedLang = req.body?.language
    const mode = ['generate', 'rewrite', 'improve', 'professional', 'shorten', 'concise', 'translate', 'progress_update'].includes(req.body?.mode)
      ? req.body.mode
      : 'generate'
    const tone = ['professional', 'friendly', 'concise', 'empathetic'].includes(req.body?.tone) ? req.body.tone : 'professional'
    const ctx = await cases.buildDraftContext(req.user, req.params.id, req.body)
    const language = ['en', 'zh', 'ms', 'ta'].includes(requestedLang)
      ? requestedLang
      : (ctx.detectedLanguage || 'en')

    let fallbackReason = 'AI drafting service is not configured; using verified operational fallback.'
    if (assistant?.configured && assistant.draftCaseReply) {
      try {
        const result = await assistant.draftCaseReply(ctx.sanitizedForAi, {
          language,
          tone,
          mode,
          existingDraft: ctx.existingDraft,
          instruction: ctx.instruction,
        })
        return res.json({
          ...result,
          detectedLanguage: ctx.detectedLanguage,
          effectiveLanguage: language,
          fallbackReason: null,
          preview: ctx.preview,
        })
      } catch (err) {
        if (err.code === 'unsafe_input') throw err
        fallbackReason = err.message || 'AI service unavailable; using verified operational fallback.'
      }
    }
    const fallback = buildDeterministicReply(ctx.sanitizedForAi, {
      language,
      tone,
      mode,
      existingDraft: ctx.existingDraft,
    })
    res.json({
      ...fallback,
      detectedLanguage: ctx.detectedLanguage,
      effectiveLanguage: language,
      fallbackReason,
      preview: ctx.preview,
    })
  })
  api.post('/cases/:id/whatsapp/summarize', ...caseAccess, assistantLimit, async (req, res) => {
    const ctx = await cases.buildDraftContext(req.user, req.params.id, req.body)
    const requestedLang = req.body?.language
    const language = ['en', 'zh', 'ms', 'ta'].includes(requestedLang) ? requestedLang : 'en'

    let fallbackReason = 'AI summarisation service is not configured; using verified operational summary.'
    if (assistant?.configured && assistant.summarizeConversation) {
      try {
        const result = await assistant.summarizeConversation(ctx.sanitizedForAi, { language })
        return res.json({
          ...result,
          detectedLanguage: ctx.detectedLanguage,
          fallbackReason: null,
          preview: ctx.preview,
        })
      } catch (err) {
        if (err.code === 'unsafe_input') throw err
        fallbackReason = err.message || 'AI summary unavailable; using verified operational summary.'
      }
    }
    const fallback = buildDeterministicSummary(ctx.sanitizedForAi, { language })
    res.json({ ...fallback, detectedLanguage: ctx.detectedLanguage, fallbackReason, preview: ctx.preview })
  })
  api.post('/cases/:id/whatsapp/translate', ...caseAccess, assistantLimit, async (req, res) => {
    const targetLanguage = ['en', 'zh', 'ms', 'ta'].includes(req.body?.language) ? req.body.language : 'en'
    let sourceText = ''
    if (req.body?.messageId) {
      const msg = await cases.getMessageForTranslation(req.user, req.params.id, req.body.messageId, req.body?.contactId ?? null)
      if (msg.injectionBlocked) {
        return res.json({
          translation: msg.cleanText,
          targetLanguage,
          aiSource: 'guardrail_blocked',
          model: null,
          fallbackReason: 'Message text contained prompt-like instructions and was omitted for safety.',
        })
      }
      sourceText = msg.cleanText
    } else {
      const kase = await cases.get(req.user, req.params.id)
      if (!kase) return fail(res, 404, 'Case not found.')
      const raw = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
      if (!raw) return fail(res, 400, 'Provide a messageId or text to translate.')
      const clean = sanitizeExternalText(raw)
      if (clean.injectionBlocked) return fail(res, 400, 'Message text cannot be translated safely.')
      sourceText = clean.text
    }

    let fallbackReason = 'AI translation service is not configured.'
    if (assistant?.configured && assistant.translateExternalText) {
      try {
        const result = await assistant.translateExternalText(sourceText, { targetLanguage })
        return res.json({ ...result, fallbackReason: null })
      } catch (err) {
        if (err.code === 'unsafe_input') throw err
        fallbackReason = err.message || 'AI translation unavailable; showing sanitized source text.'
      }
    }
    const fallback = buildDeterministicTranslation(sourceText, { targetLanguage })
    res.json({ ...fallback, fallbackReason })
  })
  api.post('/cases/:id/whatsapp/send', ...caseAccess, whatsappSendLimit, async (req, res) => {
    const result = await cases.sendWhatsAppMessage(req.user, req.params.id, req.body)
    res.status(result.deduplicated ? 200 : 201).json(result)
  })
  api.post('/cases/:id/whatsapp/messages/:messageId/retry', ...caseAccess, whatsappSendLimit, async (req, res) => {
    const result = await cases.retryWhatsAppMessage(req.user, req.params.id, req.params.messageId, req.body)
    res.status(result.deduplicated ? 200 : 201).json(result)
  })
  api.post('/cases/:id/whatsapp/messages/:messageId/reconcile', ...caseAccess, async (req, res) => {
    res.json(await cases.reconcileWhatsAppMessage(req.user, req.params.id, req.params.messageId, req.body))
  })
  api.post('/cases/:id/whatsapp/messages/:messageId/acknowledge', ...caseAccess, async (req, res) => {
    res.json(await cases.acknowledgeWhatsAppMessage(req.user, req.params.id, req.params.messageId, req.body))
  })

  api.post('/cases/:id/communications/analyze', ...caseAccess, assistantLimit, async (req, res) => {
    const language = ['en', 'zh', 'ms', 'ta'].includes(req.body?.language) ? req.body.language : 'en'
    const hasIds = (Array.isArray(req.body?.selectedMessageIds) && req.body.selectedMessageIds.length > 0)
      || (Array.isArray(req.body?.selectedEventIds) && req.body.selectedEventIds.length > 0)
    if (!hasIds && !req.body?.contactId) {
      return fail(res, 400, 'Select at least one communication or conversation to analyse.')
    }
    const ctx = await cases.buildDraftContext(req.user, req.params.id, req.body)
    if (!ctx.sanitizedForAi.untrustedSelectedMessages.length) {
      return fail(res, 404, 'Selected communication records were not found in this case.')
    }

    let fallbackReason = 'AI extraction service is not configured; using conservative rule extraction.'
    if (assistant?.configured && assistant.extractCommunicationActions) {
      try {
        const result = await assistant.extractCommunicationActions(ctx.sanitizedForAi, { language })
        return res.json({ ...result, fallbackReason: null, preview: ctx.preview })
      } catch (err) {
        fallbackReason = err.message || 'AI extraction unavailable; using conservative rule extraction.'
      }
    }
    const fallback = buildDeterministicActions(ctx.sanitizedForAi, { language })
    res.json({ ...fallback, fallbackReason, preview: ctx.preview })
  })
  api.post('/cases/:id/communications/action', ...caseAccess, async (req, res) => {
    res.status(201).json(await cases.logCommunicationAction(req.user, req.params.id, req.body))
  })

  // Approvals and reassignment have no backend workflow yet: refused plainly, never simulated.
  const notYet = (what) => (_req, res) => res.status(501).json({ message: `${what} is not available yet.`, code: 'not_available' })
  api.post('/cases/:id/request/decision', ...caseAccess, notYet('Deciding case requests'))
  api.post('/cases/:id/reassignment', ...caseAccess, notYet('Reassigning cases'))

  const reviewIntake = [authenticate, allow('manager'), (_req, res, next) => {
    if (!emailIntake) return fail(res, 503, 'Email intake is not enabled.')
    next()
  }]
  api.get('/case-intake', ...reviewIntake, async (req, res) => {
    const before = req.query.before ?? null
    if (before !== null && (typeof before !== 'string' || !UUID.test(before))) return fail(res, 400, 'Provide a valid queue cursor.')
    res.json(await emailIntake.list(req.user, before))
  })
  api.get('/case-intake/:id', ...reviewIntake, async (req, res) => {
    const receipt = UUID.test(req.params.id) && await emailIntake.get(req.user, req.params.id)
    return receipt ? res.json(receipt) : fail(res, 404, 'Intake item not found.')
  })

  // A known path with the wrong method is 405 with an Allow header, not 404. Registered after every route.
  for (const [path, methods] of Object.entries(ALLOWED_METHODS)) {
    api.all(path, (_req, res) => {
      res.set('Allow', methods.join(', '))
      fail(res, 405, 'Method not allowed.')
    })
  }

  app.use('/api', api)
  app.use(unauthIpLimit, (_req, res) => fail(res, 404, 'Not found.'))
  app.use((err, req, res, _next) => {
    // Broken team rules carry a code the app translates into the person's language.
    if (err.expose && err.code) return res.status(err.status).json({ message: err.message, code: err.code, ...err.extra })
    // Malformed JSON is the client's mistake; everything else stays vague so internals aren't exposed.
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'The request body is not valid JSON.')
    if (err.type === 'entity.too.large') return fail(res, 413, 'The request body is too large.')
    if (/^\/api\/(?:integrations\/email-intake\/?$|case-intake(?:\/|$))/i.test(req.path)) {
      if (err.status === 415) return fail(res, 415, 'Use uncompressed JSON encoded as UTF-8.')
      if (err.status === 400) return fail(res, 400, 'The request body is invalid.')
      console.error('Email intake request failed.')
      return fail(res, 503, 'Email intake is temporarily unavailable. Retry shortly.')
    }
    if (req.path.startsWith('/api/planning/')) {
      const code = err.code
      const schema = ['42P01', '42703'].includes(code)
      const unavailable = typeof code === 'string' && (code.startsWith('08')
        || ['57P01', '57P02', '57P03', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes(code))
      if (schema || unavailable) {
        console.error('Planning database request failed:', { method: req.method, sqlState: code })
        return res.status(503).json(schema
          ? { code: 'planning_schema_unavailable', message: 'The scheduling database is missing required tables or columns. Ask an administrator to restart the current SyncAI API so it can run its migrations.' }
          : { code: 'planning_database_unavailable', message: 'SyncAI could not connect to the scheduling database. Retry shortly. If it persists, ask an administrator to check PostgreSQL.' })
      }
    }
    if (req.path.startsWith('/api/planning/email-imports')) {
      console.error('Email duty import failed:', emailImportFailure(req, err))
      return fail(res, 503, 'Email duty import is temporarily unavailable. Retry shortly.')
    }
    console.error(err)
    fail(res, 500, 'Something went wrong on our side.')
  })
  return app
}

// PR review (1 Jan 2027): what the server log may say about a failed email import. An import holds the email's text,
// and an error's message, detail or stack can repeat it, so only the request's method and route pattern and the
// error's kind and code are kept.
export function emailImportFailure(req, err) {
  const safe = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : undefined)
  const code = safe(err?.code, /^[A-Za-z0-9_]{1,32}$/)
  return {
    method: req.method,
    route: req.route?.path ? '/api' + req.route.path : '/api/planning/email-imports',
    errorName: safe(err?.name, /^[A-Za-z]{1,40}$/) || 'Error',
    ...(code && { errorCode: code }),
  }
}
