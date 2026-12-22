import { timingSafeEqual } from 'node:crypto'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { UUID } from './duties.js'
import { RuleError } from './teams.js'

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
const SECRET = /^[0-9a-f]{64}$/
const FIELDS = new Set(['sourceMailbox', 'messageId', 'subject', 'bodyText', 'receivedAt', 'senderAddress', 'conversationId'])
const UNSAFE_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g
const PAGE_SIZE = 50

export const EMAIL_INTAKE_SCHEMA = `
  CREATE TABLE case_email_intake (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_mailbox TEXT NOT NULL,
    message_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL,
    sender_address TEXT,
    conversation_id TEXT,
    team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
    extraction JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source_mailbox, message_id)
  );
  CREATE INDEX case_email_intake_queue ON case_email_intake (team_id, created_at DESC, id DESC);
  CREATE TABLE case_email_intake_audit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    intake_id UUID NOT NULL REFERENCES case_email_intake (id) ON DELETE CASCADE,
    action TEXT NOT NULL CHECK (action IN ('received', 'opened')),
    actor_id UUID REFERENCES users (id) ON DELETE SET NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX case_email_intake_audit_receipt ON case_email_intake_audit (intake_id);
`

function mailbox(value) {
  const address = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return address.length <= 254 && EMAIL.test(address) ? address : null
}

export function emailIntakeConfig(env) {
  const secret = env.EMAIL_INTAKE_SECRET?.trim()
  if (!secret) return null
  if (!SECRET.test(secret)) throw new Error('EMAIL_INTAKE_SECRET must be a 64-character lowercase hexadecimal secret.')
  let entries
  try {
    const routes = JSON.parse(env.EMAIL_INTAKE_MAILBOXES ?? '{}')
    if (!routes || Array.isArray(routes) || typeof routes !== 'object') throw new Error()
    entries = Object.entries(routes)
  } catch {
    throw new Error('EMAIL_INTAKE_MAILBOXES must be a JSON object of mailbox addresses mapped to team UUIDs or null.')
  }
  const routes = new Map()
  for (const [name, team] of entries) {
    const address = mailbox(name)
    if (!address || routes.has(address) || (team !== null && (typeof team !== 'string' || !UUID.test(team)))) {
      throw new Error('EMAIL_INTAKE_MAILBOXES contains a duplicate mailbox or invalid mailbox or team UUID.')
    }
    routes.set(address, team)
  }
  const triageIds = (env.EMAIL_INTAKE_TRIAGE_MANAGER_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)
  if (!routes.size || triageIds.some((id) => !UUID.test(id))) {
    throw new Error('Configure at least one intake mailbox and use only user UUIDs for intake triage managers.')
  }
  return { secret, routes, triageIds: new Set(triageIds.map((id) => id.toLowerCase())) }
}

const invalid = (field) => { throw new RuleError(400, 'invalid_email_intake', `Provide a valid ${field}.`) }

function inputText(value, field, max) {
  if (typeof value !== 'string' || value.length > max) invalid(field)
  return value.replace(/\r\n?/g, '\n').replace(UNSAFE_TEXT, '').replace(/[\uD800-\uDFFF]/gu, '\uFFFD').trim()
}

function opaqueId(value, field) {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(value)) invalid(field)
  return value
}

function emailInput(data) {
  if (!data || Array.isArray(data) || typeof data !== 'object' || Object.keys(data).some((key) => !FIELDS.has(key))) {
    invalid('email payload')
  }
  const sourceMailbox = mailbox(data.sourceMailbox)
  if (!sourceMailbox) invalid('sourceMailbox')
  const messageId = opaqueId(data.messageId, 'messageId')
  const timestamp = data.receivedAt
  if (typeof timestamp !== 'string'
    || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:[0-5]\d)$/.test(timestamp)
    || !Number.isFinite(Date.parse(timestamp))
    || new Date(timestamp.slice(0, 10) + 'T00:00:00Z').toJSON()?.slice(0, 10) !== timestamp.slice(0, 10)
    || timestamp.startsWith('0000-')) invalid('receivedAt')
  const senderAddress = data.senderAddress == null ? null : mailbox(data.senderAddress)
  if (data.senderAddress != null && !senderAddress) invalid('senderAddress')
  return {
    sourceMailbox, messageId, senderAddress, receivedAt: new Date(timestamp).toISOString(),
    conversationId: data.conversationId == null ? null : opaqueId(data.conversationId, 'conversationId'),
    subject: inputText(data.subject, 'subject', 512).replace(/\s+/g, ' '),
    bodyText: inputText(data.bodyText, 'bodyText', 16000),
  }
}

function extractEmail({ subject, bodyText }) {
  const reportedIssue = /^[ \t]*issue:[ \t]*(\S[^\n]*)/im.exec(bodyText)?.[1]?.trim() ?? null
  const location = /^[ \t]*location:[ \t]*(\S[^\n]*)/im.exec(bodyText)?.[1]?.trim() ?? null
  const concerns = [...new Set(Array.from(
    bodyText.matchAll(/^[ \t]*(?:operational[ \t]+)?concern:[ \t]*(\S[^\n]*)/gim),
    ([, concern]) => concern.trim(),
  ))]
  return {
    method: 'deterministic',
    reported: { subject: subject || null, issue: reportedIssue, location,
      ...(concerns.length > 0 && { operationalConcerns: concerns }) },
    suggested: {
      title: subject ? Array.from(subject).slice(0, 200).join('') : null,
      category: null,
      operationalConcerns: [],
    },
    missingInformation: [
      !subject && 'title', !reportedIssue && 'issue', !location && 'location', 'category',
    ].filter(Boolean),
  }
}

const INTAKE_SCOPE = `EXISTS (
  SELECT 1 FROM users u WHERE u.id = $1 AND u.role = 'manager' AND u.status = 'active'
    AND ((e.team_id IS NULL AND $2::boolean) OR EXISTS (
      SELECT 1 FROM team_memberships m WHERE m.user_id = u.id AND m.team_id = e.team_id AND m.kind = 'manager'
    ))
)`
const SUMMARY = `e.id, e.team_id AS "teamId", e.subject, e.received_at AS "receivedAt",
  e.created_at AS "createdAt", 'pending' AS status`

export function createEmailIntake(pool, config) {
  const canTriage = (actor) => config.triageIds.has(actor.id)
  return {
    secret: config.secret,
    async receive(body) {
      const input = emailInput(body)
      const { sourceMailbox, messageId, subject, bodyText, receivedAt, senderAddress, conversationId } = input
      if (!config.routes.has(sourceMailbox)) throw new RuleError(403, 'mailbox_not_allowed', 'This mailbox is not configured for intake.')
      const params = [sourceMailbox, messageId, subject, bodyText, receivedAt, senderAddress, conversationId,
        config.routes.get(sourceMailbox), extractEmail(input)]
      const { rows: [inserted] } = await pool.query(`
        WITH receipt AS (
          INSERT INTO case_email_intake (source_mailbox, message_id, subject, body_text, received_at,
            sender_address, conversation_id, team_id, extraction)
          VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT id FROM teams WHERE id = $8 FOR KEY SHARE), $9)
          ON CONFLICT (source_mailbox, message_id) DO NOTHING RETURNING id
        )
        INSERT INTO case_email_intake_audit (intake_id, action) SELECT id, 'received' FROM receipt RETURNING intake_id AS id
      `, params)
      if (inserted) return { id: inserted.id, status: 'pending', duplicate: false }
      // A separate statement gets a fresh snapshot after any competing insert commits.
      const { rows: [receipt] } = await pool.query('SELECT id FROM case_email_intake WHERE source_mailbox = $1 AND message_id = $2',
        [sourceMailbox, messageId])
      if (!receipt) throw new RuleError(503, 'email_intake_retry', 'Intake is temporarily unavailable. Retry shortly.')
      return { id: receipt.id, status: 'pending', duplicate: true }
    },

    async list(actor, before) {
      const { rows } = await pool.query(`
        WITH visible AS (SELECT ${SUMMARY} FROM case_email_intake e WHERE ${INTAKE_SCOPE})
        SELECT * FROM visible
        WHERE $3::uuid IS NULL OR ("createdAt", id) < (SELECT "createdAt", id FROM visible WHERE id = $3)
        ORDER BY "createdAt" DESC, id DESC LIMIT $4
      `, [actor.id, canTriage(actor), before, PAGE_SIZE + 1])
      return { items: rows.slice(0, PAGE_SIZE), nextBefore: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null }
    },

    async get(actor, id) {
      const { rows: [receipt] } = await pool.query(`
        WITH visible AS (
          SELECT ${SUMMARY}, e.source_mailbox AS "sourceMailbox", e.message_id AS "messageId",
            e.body_text AS "bodyText", e.sender_address AS "senderAddress",
            e.conversation_id AS "conversationId", e.extraction
          FROM case_email_intake e WHERE e.id = $3 AND ${INTAKE_SCOPE}
        ), audit AS (
          INSERT INTO case_email_intake_audit (intake_id, action, actor_id)
          SELECT id, 'opened', $1 FROM visible RETURNING intake_id
        )
        SELECT visible.* FROM visible JOIN audit ON audit.intake_id = visible.id
      `, [actor.id, canTriage(actor), id])
      return receipt ?? null
    },
  }
}

export function emailIntakeReceiver(intake, limit = 60) {
  const secret = intake ? Buffer.from(intake.secret, 'hex') : null
  return [
    (req, res, next) => {
      if (!secret) return res.status(503).json({ message: 'Email intake is not enabled.' })
      const token = req.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/i)?.[1]
      if (!token || !timingSafeEqual(secret, Buffer.from(token, 'hex'))) {
        return res.status(401).json({ message: 'Email intake credentials are required.' })
      }
      next()
    },
    rateLimit({ windowMs: 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
      keyGenerator: () => 'email-intake', message: { message: 'Too many email deliveries. Retry shortly.' } }),
    (req, res, next) => req.is('application/json')
      ? next()
      : res.status(415).json({ message: 'Send the request body as application/json.' }),
    express.json({ limit: '48kb', inflate: false }),
    async (req, res) => {
      const receipt = await intake.receive(req.body)
      res.status(receipt.duplicate ? 200 : 201).json(receipt)
    },
  ]
}
