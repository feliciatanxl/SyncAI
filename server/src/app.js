import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { ACTIONS } from './activity.js'
import { UUID, calendarRange, dutyChange, dutyInput } from './duties.js'
import { emailIntakeReceiver } from './emailIntake.js'
import { progressInput } from './dutyProgress.js'
import { adminContext, cleanCaseContext } from './guardrails.js'
import { exceptionInput, planningInstant, preferencesInput } from './planningAvailability.js'
import { createPlanningAdvisor } from './planningAdvisor.js'
import { PLANNING_AI_FIXTURES } from './planningAiFixtures.js'
import { scheduleRange } from './smartSchedule.js'
import { KINDS, cleanTeamName } from './teams.js'

const ROLES = ['admin', 'manager', 'member']
const STATUSES = ['pending', 'active', 'disabled']

const fail = (res, status, message) => res.status(status).json({ message })

// Ends a streamed Ask SyncAI answer that broke off part-way (a character no answer contains).
export const STREAM_ERROR = '\u0000'

// Every route and its methods; anything else on these paths answers 405.
const ALLOWED_METHODS = {
  '/health': ['GET'],
  '/me': ['GET'],
  '/signin': ['POST'],
  '/signout': ['POST'],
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
  '/planning/assignments/:id': ['PATCH'],
  '/planning/assignments/:id/progress': ['PUT'],
  '/planning/assignments/:id/ai-review': ['POST'],
  '/planning/assignments/:id/ai-approval': ['POST'],
  '/activity': ['GET'],
  '/assistant': ['POST'],
  '/assistant/feedback': ['POST'],
  '/cases': ['GET', 'POST'],
  '/cases/:id': ['GET'],
  '/cases/:id/notes': ['POST'],
  '/cases/:id/communications': ['POST'],
  '/cases/:id/stage': ['POST'],
  '/cases/:id/request/decision': ['POST'],
  '/cases/:id/reassignment': ['POST'],
  '/integrations/email-intake': ['POST'],
  '/case-intake': ['GET'],
  '/case-intake/:id': ['GET'],
}

// `requestsPerWindow` is per IP address over 15 minutes; every API call checks a token and may write to the database.
// `trustProxy` is how many proxies sit in front (Railway: 1), so the rate limit sees each person's real IP.
// `cases` is the Case Action Centre store (see cases.js); without one the case routes answer 503.
// `assistant` answers Ask SyncAI questions (see assistant.js); without one the route answers 503.
export function createApp({ verifyToken, users, duties, cases = null, emailIntake = null, emailIntakePerMinute,
  requestsPerWindow = 300, trustProxy = 0, assistant = null, assistantPerWindow = 30 }) {
  const app = express()
  const planningAdvisor = createPlanningAdvisor({ assistant })
  const planningAiLimit = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (_req, res) => res.status(429).json({ status: 'busy', message: 'AI review is busy. The schedule remains available.' }),
  })
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy)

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
  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: requestsPerWindow,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) => fail(res, 429, 'Too many requests. Wait a few minutes and try again.'),
    }),
  )
  // Integration credentials are checked before parsing the smaller integration payload.
  app.post('/api/integrations/email-intake', ...emailIntakeReceiver(emailIntake, emailIntakePerMinute))
  // Writes only accept JSON: anything else is 415, not silently read as an empty body.
  app.use((req, res, next) => {
    // req.is() is null without a body and false for a body of another type.
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.is('application/json') === false) {
      return fail(res, 415, 'Send the request body as application/json.')
    }
    next()
  })
  app.use(express.json({ limit: '100kb' }))

  // A missed visit record shouldn't lock anyone out; access changes are logged transactionally instead.
  async function recordVisit(user, action, details = {}) {
    try {
      await users.logActivity(user.id, action, user.id, details)
    } catch (err) {
      console.error('Could not record visit', err)
    }
  }

  // Signed in with Microsoft, and known to SyncAI. Sets req.user and req.visit, and logs first sign-ins.
  async function authenticate(req, res, next) {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
    if (!token) return fail(res, 401, 'Sign in to continue.')
    let identity
    try {
      identity = await verifyToken(token)
    } catch {
      return fail(res, 401, 'Your sign-in has expired or is not valid. Sign in again.')
    }
    const { created, firstVisitToday, ...user } = await users.upsertFromToken(identity)
    req.user = user
    req.planningAuth = { officerId: user.id, tenantId: identity.tenantId, assertion: token }
    req.visit = { created, firstVisitToday }
    if (created) await recordVisit(user, 'signed_up', { role: user.role, status: user.status })
    next()
  }

  // Approved, with one of the given roles. Checked on every request from the database, never from the browser.
  const allow = (...roles) => (req, res, next) => {
    if (req.user.status !== 'active') return fail(res, 403, 'Your account is waiting for approval.')
    if (roles.length && !roles.includes(req.user.role)) return fail(res, 403, 'You do not have access to this.')
    next()
  }

  const api = express.Router()

  api.get('/health', async (_req, res) => {
    try {
      await users.ping()
      res.json({ ok: true, db: 'up' })
    } catch {
      res.status(503).json({ ok: false, db: 'down' })
    }
  })

  // Any signed-in person, including pending ones, so the app can show the right screen. Only their own record.
  // The app calls this when it opens while someone is still signed in: logged at most once a day.
  // Their own record plus the teams they're in (and those teams' managers), nothing about anyone else's work.
  const ownRecord = async (user) => ({ ...user, teams: await users.teamsOf(user.id) })

  api.get('/me', authenticate, async (req, res) => {
    if (!req.visit.created && req.visit.firstVisitToday) await recordVisit(req.user, 'opened')
    res.json(await ownRecord(req.user))
  })

  // The app calls this instead of /me straight after someone signs in through Microsoft, so every real sign-in
  // is recorded (a first sign-in is already recorded as signed_up). Returns the same record as /me.
  api.post('/signin', authenticate, async (req, res) => {
    if (!req.visit.created) await recordVisit(req.user, 'signed_in')
    res.json(await ownRecord(req.user))
  })

  // Called by the app when someone clicks Sign out, while their token is still valid. Only explicit sign-outs
  // reach the server (closing the tab sends nothing), so the log shows these, not every session end.
  api.post('/signout', authenticate, async (req, res) => {
    await users.logActivity(req.user.id, 'signed_out', req.user.id, {})
    res.status(204).end()
  })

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

  api.post('/planning/assignments', authenticate, allow('manager'), async (req, res) => {
    res.status(201).json(await duties.create(req.user, dutyInput(req.body)))
  })

  api.patch('/planning/assignments/:id', authenticate, allow('manager'), async (req, res) => {
    if (!UUID.test(req.params.id)) return fail(res, 404, 'Duty assignment not found.')
    res.json(await duties.update(req.user, req.params.id, dutyChange(req.body)))
  })

  api.put('/planning/assignments/:id/progress', authenticate, allow('member', 'manager'), async (req, res) => {
    const entryId = req.body?.entryId ?? null
    if (!UUID.test(req.params.id) || (entryId !== null && (typeof entryId !== 'string' || !UUID.test(entryId)))) {
      return fail(res, 404, 'Scheduled duty not found.')
    }
    res.json(await duties.recordProgress(req.user, req.params.id, entryId, progressInput(req.body ?? {})))
  })

  api.get('/planning/ai/fixtures', authenticate, allow('manager'), (_req, res) => {
    res.json({ fixtures: Object.values(PLANNING_AI_FIXTURES) })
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
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(res, 400, 'date must be in YYYY-MM-DD format.')
    const items = await users.listActivity({ limit: n, before, person, action, date })
    res.json({ items, nextBefore: items.length === n ? items.at(-1).id : null })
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
  api.get('/cases', ...caseAccess, async (req, res) => res.json(await cases.list(req.user)))
  api.post('/cases', ...caseAccess, async (req, res) => res.status(201).json(await cases.create(req.user, req.body)))
  api.get('/cases/:id', ...caseAccess, async (req, res) => {
    const kase = await cases.get(req.user, req.params.id)
    return kase ? res.json(kase) : fail(res, 404, 'Case not found.')
  })
  api.post('/cases/:id/notes', ...caseAccess, async (req, res) => res.json(await cases.addNote(req.user, req.params.id, req.body)))
  api.post('/cases/:id/communications', ...caseAccess, async (req, res) => res.json(await cases.logCommunication(req.user, req.params.id, req.body)))
  api.post('/cases/:id/stage', ...caseAccess, async (req, res) => res.json(await cases.moveStage(req.user, req.params.id, req.body)))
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
  app.use((_req, res) => fail(res, 404, 'Not found.'))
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
    console.error(err)
    fail(res, 500, 'Something went wrong on our side.')
  })
  return app
}
