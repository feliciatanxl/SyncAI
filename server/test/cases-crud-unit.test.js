import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  caseStage, checkArchive, checkCancel, checkReinstate, checkTransition, closureGaps, wouldCreateCheckpointCycle,
} from '../src/caseRules.js'
import { createApp } from '../src/app.js'
import { ACTIONS } from '../src/activity.js'
import { CASE_SCHEMA_V7, CASE_SCHEMA_V8, CASE_SCHEMA_V9, createCaseStore } from '../src/cases.js'
import {
  CASE_EMAIL_INTAKE_FOUNDATION_SQL, MIGRATIONS, PLANNING_DUTY_CASE_LINK_SQL,
  findMigrationConflicts, getMigrationStatus, migrate, validateMigrationRegistry, verifySchema,
} from '../src/db.js'

const baseCase = (over = {}) => ({
  id: '00000000-0000-4000-8000-000000000101',
  number: 'CAS-2026-0101',
  stage: 'open',
  urgency: 'medium',
  archivedAt: null,
  cancelledAt: null,
  pendingRequest: null,
  blockers: [],
  checkpoints: [],
  evidence: [],
  ...over,
})

test('caseRules: cancel, reinstate, archive, and closure invariants protect safety obligations', () => {
  // Member cannot cancel or reinstate
  assert.equal(checkCancel(baseCase(), 'member').status, 403)
  assert.equal(checkReinstate(baseCase({ cancelledAt: '2026-01-01T00:00:00Z', stage: 'cancelled' }), 'member').status, 403)

  // Mandatory incomplete inspection or manager checkpoint blocks cancel
  const withInspection = baseCase({
    checkpoints: [{ id: 'cp1', kind: 'inspection', requiredForClosure: true, requiresManager: false, completed: false }],
  })
  const insRes = checkCancel(withInspection, 'manager')
  assert.equal(insRes.status, 409)
  assert.equal(insRes.code, 'statutory_obligation')

  // Critical safety case with active work or mandatory items blocks cancel
  const critActive = baseCase({ urgency: 'critical', stage: 'in_progress' })
  const critRes = checkCancel(critActive, 'manager')
  assert.equal(critRes.status, 409)
  assert.equal(critRes.code, 'critical_safety_obligation')

  // Fresh duplicate non-safety-active case succeeds
  assert.equal(checkCancel(baseCase(), 'manager').status, 200)

  // Cancelled stage behavior
  const cancelledCase = baseCase({ stage: 'cancelled', cancelledAt: '2026-01-02T00:00:00Z' })
  assert.equal(caseStage(cancelledCase), 'cancelled')
  assert.equal(checkTransition(cancelledCase, 'in_progress', 'manager').status, 409)
  assert.equal(checkArchive(cancelledCase, 'manager').status, 409)
  assert.equal(checkReinstate(cancelledCase, 'manager').status, 200)
  assert.equal(checkTransition(baseCase(), 'cancelled', 'manager').status, 400)

  // Withdrawn blockers/checkpoints/evidence excluded from closureGaps
  const withdrawnItems = baseCase({
    blockers: [{ id: 'b1', title: 'Old', resolved: false, withdrawnAt: '2026-01-01T00:00:00Z' }],
    checkpoints: [{ id: 'c1', title: 'Old', requiredForClosure: true, completed: false, withdrawnAt: '2026-01-01T00:00:00Z' }],
    evidence: [{ id: 'e1', title: 'Old', requiredForClosure: true, status: 'missing', withdrawnAt: '2026-01-01T00:00:00Z' }],
  })
  assert.deepEqual(closureGaps(withdrawnItems), [])

  // Circular checkpoint detection ignores withdrawn prerequisites
  assert.equal(wouldCreateCheckpointCycle([
    { id: 'a', dependsOnId: 'b', withdrawnAt: '2026-01-01T00:00:00Z' },
    { id: 'b', dependsOnId: null },
  ], 'b', 'a'), false)
})

test('activity ACTIONS list contains all new auditable V5 operational constants', () => {
  for (const key of [
    'case_cancelled', 'case_reinstated', 'case_note_updated', 'case_note_withdrawn',
    'case_communication_updated', 'case_communication_voided', 'case_blocker_reopened', 'case_blocker_reinstated',
    'case_checkpoint_reinstated', 'case_evidence_replaced', 'case_evidence_reinstated',
    'case_contact_deactivated', 'case_contact_reactivated', 'case_contact_phone_revealed',
    'case_whatsapp_retried', 'case_whatsapp_draft_saved', 'case_whatsapp_draft_discarded',
  ]) {
    assert.ok(ACTIONS.includes(key), `missing action ${key}`)
  }
})

test('createApp HTTP layer routes all V5 CRUD endpoints with RBAC, Method Not Allowed (405), and security headers', async () => {
  const caseId = '00000000-0000-4000-8000-000000000201'
  const itemId = '00000000-0000-4000-8000-000000000202'
  const calls = []
  const usersByToken = {
    mgr: { id: '00000000-0000-4000-8000-000000000001', role: 'manager', status: 'active', displayName: 'Manager' },
    off: { id: '00000000-0000-4000-8000-000000000002', role: 'member', status: 'active', displayName: 'Officer' },
    adm: { id: '00000000-0000-4000-8000-000000000003', role: 'admin', status: 'active', displayName: 'Admin' },
  }
  const fakeCases = new Proxy({
    async getEvidenceFile(_user, _id, _eid, revision) {
      calls.push(['getEvidenceFile', revision])
      return { fileName: 'proof.png', contentType: 'image/png', sizeBytes: 4, data: Buffer.from([1, 2, 3, 4]) }
    },
    async uploadEvidenceFile(_user, _id, _eid, file, body) {
      calls.push(['uploadEvidenceFile', file.originalName, body?.reason])
      return { ok: true }
    },
    async retryWhatsAppMessage(_user, _id, msgId, body) {
      calls.push(['retryWhatsAppMessage', msgId, body])
      return { deduplicated: false, message: { id: randomUUID(), status: 'accepted' } }
    },
    async saveWhatsAppDraft(_user, _id, contactId, body) {
      calls.push(['saveWhatsAppDraft', contactId, body])
      return { draft: { contactId, ...body } }
    },
    async discardWhatsAppDraft(_user, _id, contactId) {
      calls.push(['discardWhatsAppDraft', contactId])
      return { ok: true, deleted: true }
    },
  }, {
    get(target, prop) {
      if (prop in target) return target[prop]
      return async (...args) => {
        calls.push([String(prop), ...args.slice(1)])
        return { ok: true, prop: String(prop) }
      }
    },
  })

  const app = createApp({
    verifyToken: async (tok) => ({ oid: tok }),
    users: {
      upsertFromToken: async ({ oid }) => usersByToken[oid],
      teamsOf: async () => [],
      ping: async () => {},
    },
    cases: fakeCases,
  })
  const server = app.listen(0)
  try {
    const base = `http://localhost:${server.address().port}/api`
    const req = async (tok, method, path, body) => {
      const headers = tok ? { authorization: `Bearer ${tok}` } : {}
      let payload
      if (body instanceof FormData) payload = body
      else if (body !== undefined) {
        headers['content-type'] = 'application/json'
        payload = JSON.stringify(body)
      }
      const res = await fetch(`${base}${path}`, { method, headers, body: payload })
      return { status: res.status, headers: res.headers, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() }
    }

    // Admin cannot touch case endpoints, 405 works on method mismatch, no DELETE on history
    assert.equal((await req('adm', 'POST', `/cases/${caseId}/cancel`, { reason: 'x' })).status, 403)
    const method405 = await req('mgr', 'DELETE', `/cases/${caseId}/cancel`)
    assert.equal(method405.status, 405)
    assert.equal(method405.headers.get('allow'), 'POST')
    assert.equal((await req('mgr', 'DELETE', `/cases/${caseId}/history`)).status, 404)

    // New routes dispatch cleanly
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/cancel`, { reason: 'Dup' })).status, 200)
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/reinstate`, { reason: 'Reopen' })).status, 200)
    assert.equal((await req('off', 'PATCH', `/cases/${caseId}/notes/42`, { text: 'Edited' })).status, 200)
    assert.equal((await req('off', 'POST', `/cases/${caseId}/notes/42/withdraw`, { reason: 'Typo' })).status, 200)
    assert.equal((await req('off', 'PATCH', `/cases/${caseId}/communications/99`, { summary: 'Fix', reason: 'Fix' })).status, 200)
    assert.equal((await req('off', 'POST', `/cases/${caseId}/communications/99/void`, { reason: 'Wrong' })).status, 200)
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/blockers/${itemId}/reopen`, { reason: 'Again' })).status, 200)
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/blockers/${itemId}/reinstate`, { reason: 'Still open' })).status, 200)
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/checkpoints/${itemId}/reinstate`, { reason: 'Needed' })).status, 200)
    assert.equal((await req('mgr', 'POST', `/cases/${caseId}/evidence/${itemId}/reinstate`, { reason: 'Valid' })).status, 200)
    assert.equal((await req('off', 'POST', `/cases/${caseId}/contacts/${itemId}/deactivate`, { reason: 'Left' })).status, 200)
    assert.equal((await req('off', 'POST', `/cases/${caseId}/contacts/${itemId}/reactivate`, { reason: 'Returned' })).status, 200)
    assert.equal((await req('off', 'GET', `/cases/${caseId}/whatsapp/drafts`)).status, 200)
    assert.equal((await req('off', 'PUT', `/cases/${caseId}/whatsapp/drafts/${itemId}`, { body: 'Hi resident' })).status, 200)
    assert.equal((await req('off', 'DELETE', `/cases/${caseId}/whatsapp/drafts/${itemId}`)).status, 200)
    assert.equal((await req('off', 'POST', `/cases/${caseId}/whatsapp/messages/${itemId}/retry`, { confirmed: true, requestId: itemId })).status, 201)

    const inlineEv = await req('off', 'GET', `/cases/${caseId}/evidence/${itemId}/file?disposition=inline&revision=2`)
    assert.equal(inlineEv.status, 200)
    assert.equal(inlineEv.headers.get('content-disposition'), 'inline; filename="proof.png"')
    assert.equal(inlineEv.headers.get('content-security-policy'), "default-src 'none'")
    assert.ok(calls.some((c) => c[0] === 'getEvidenceFile' && c[1] === '2'))

    const fd = new FormData()
    fd.append('reason', 'Better retake')
    fd.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])], { type: 'image/png' }), 'retake.png')
    assert.equal((await req('off', 'POST', `/cases/${caseId}/evidence/${itemId}/file`, fd)).status, 200)
    assert.ok(calls.some((c) => c[0] === 'uploadEvidenceFile' && c[1] === 'retake.png' && c[2] === 'Better retake'))
  } finally {
    server.close()
  }
})

test('createCaseStore enforces retry safety, consent isolation, note authorship, and verified evidence replacement rules', async () => {
  const queries = []
  const cid = '00000000-0000-4000-8000-000000000301'
  const contactId = '00000000-0000-4000-8000-000000000302'
  const msgId = '00000000-0000-4000-8000-000000000303'
  const evId = '00000000-0000-4000-8000-000000000304'
  const mgr = { id: '00000000-0000-4000-8000-000000000001', role: 'manager', status: 'active', displayName: 'Mgr' }
  const off2 = { id: '00000000-0000-4000-8000-000000000099', role: 'member', status: 'active', displayName: 'Off2' }

  let mode = 'default'
  const fakeClient = {
    async query(sql, params = []) {
      queries.push({ sql, params })
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] }
      if (sql.includes('FROM cases c') && sql.includes('FOR UPDATE OF c')) {
        return {
          rows: [{
            id: cid, number: 'CAS-2026-0301', title: 'Lift fault', category: 'Maintenance', stage: 'in_progress',
            teamId: 't1', ownerId: off2.id, estate: 'Zone A', block: '10', unit: '#01-01', urgency: 'high',
            description: 'Test', deadline: null, followUpDue: null, version: 1, archivedAt: null, cancelledAt: null,
          }],
        }
      }
      if (sql.includes('FROM case_contacts WHERE case_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_blockers WHERE case_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_checkpoints WHERE case_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_evidence e')) {
        return {
          rows: [{
            id: evId, caseId: cid, title: 'Proof', status: 'verified', requiredForClosure: true,
            currentRevision: 1, hasFile: true, fileName: 'a.png',
          }],
        }
      }
      if (sql.includes('FROM case_evidence_revisions WHERE evidence_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_whatsapp_messages WHERE case_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_events WHERE case_id = ANY')) {
        return {
          rows: [{
            id: '55', caseId: cid, at: '2026-01-01T00:00:00Z', kind: 'timeline', type: 'update',
            title: 'Progress note', summary: 'First note', source: 'Manual note', actorId: mgr.id, actor: 'Mgr', revisionCount: 1,
          }],
        }
      }
      if (sql.includes('FROM case_event_revisions WHERE event_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_history WHERE case_id = ANY')) return { rows: [] }
      if (sql.includes('FROM case_whatsapp_messages m') && sql.includes('client_request_id')) return { rows: [] }
      if (sql.includes('FROM case_whatsapp_messages WHERE id = $1')) {
        if (mode === 'already_delivered') return { rows: [{ id: msgId, direction: 'outbound', match_status: 'matched', status: 'delivered' }] }
        if (mode === 'uncertain') return { rows: [{ id: msgId, direction: 'outbound', match_status: 'matched', status: 'delivery_unknown' }] }
        if (mode === 'failed_with_retry') return { rows: [{ id: msgId, direction: 'outbound', match_status: 'matched', status: 'failed' }] }
      }
      if (sql.includes('retry_of_message_id = $1')) return { rows: [{ id: 'prior', status: 'accepted' }] }
      if (sql.includes('FROM case_contacts WHERE id = $1')) {
        return { rows: [{ id: contactId, contactType: 'resident', active: false }] }
      }
      return { rows: [{ id: cid }] }
    },
    release() {},
  }
  const fakePool = {
    connect: async () => fakeClient,
    query: (sql, params) => fakeClient.query(sql, params),
  }
  const store = createCaseStore(fakePool, {
    whatsapp: {
      getPublicStatus: () => ({ enabled: true, outboundConfigured: true, retentionDays: 180 }),
      isRecipientAllowed: () => true,
      sendMessage: async () => { throw new Error('Should not call Meta when blocked') },
    },
  })

  // Reactivate contact sets active = true & whatsapp_eligible = false (never auto-grants consent)
  await store.reactivateContact(mgr, cid, contactId, { reason: 'Returned' })
  const reactSql = queries.find((q) => q.sql.includes('SET active = true, whatsapp_eligible = false'))
  assert.ok(reactSql, 'reactivation SQL must explicitly force whatsapp_eligible = false')

  // Note author isolation and manager reason requirement
  await assert.rejects(store.updateNote(off2, cid, '55', { text: 'Hack' }), (e) => e.code === 'not_note_author')
  await assert.rejects(
    store.uploadEvidenceFile(mgr, cid, evId, {
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
      originalName: 'new.png',
      declaredType: 'image/png',
    }, {}),
    (e) => e.code === 'reason_required',
  )

  // Retry refuses already delivered, uncertain, or previously retried outbound messages BEFORE calling Meta
  mode = 'already_delivered'
  await assert.rejects(store.retryWhatsAppMessage(mgr, cid, msgId, { confirmed: true, requestId: randomUUID() }), (e) => e.code === 'already_sent')
  mode = 'uncertain'
  await assert.rejects(store.retryWhatsAppMessage(mgr, cid, msgId, { confirmed: true, requestId: randomUUID() }), (e) => e.code === 'send_outcome_uncertain')
  mode = 'failed_with_retry'
  await assert.rejects(store.retryWhatsAppMessage(mgr, cid, msgId, { confirmed: true, requestId: randomUUID() }), (e) => e.code === 'already_retried')
})

test('MIGRATIONS preserves V5 planning, V6 email intake, and moves V3 complete CRUD to V7 with all required objects', () => {
  validateMigrationRegistry(MIGRATIONS)
  assert.deepEqual(MIGRATIONS.map(({ version, name }) => ({ version, name })), [
    { version: 1, name: 'case_action_centre_v1' },
    { version: 2, name: 'activity_event_idempotency' },
    { version: 3, name: 'case_action_centre_v2_crud' },
    { version: 4, name: 'whatsapp_communication_intelligence' },
    { version: 5, name: 'planning_duty_case_link' },
    { version: 6, name: 'case_email_intake_foundation' },
    { version: 7, name: 'case_action_centre_v3_complete_crud' },
    { version: 8, name: 'whatsapp_persistent_conversation_routing' },
    { version: 9, name: 'whatsapp_shared_collaboration_v9' },
    { version: 10, name: 'planning_duty_case_link_repair' },
    { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
    { version: 12, name: 'planning_email_imports' },
    { version: 13, name: 'planning_email_duplicate_review' },
    { version: 14, name: 'planning_progress_travel_snapshot' },
  ])
  assert.equal(MIGRATIONS[6].sql, CASE_SCHEMA_V7)
  assert.equal(MIGRATIONS[7].sql, CASE_SCHEMA_V8)
  assert.equal(MIGRATIONS[8].sql, CASE_SCHEMA_V9)
  assert.equal(MIGRATIONS[9].sql, PLANNING_DUTY_CASE_LINK_SQL)
  for (const needle of ['whatsapp_conversation_routes', 'notify_whatsapp_sync', 'business_phone_number_id']) {
    assert.ok(CASE_SCHEMA_V8.includes(needle), `CASE_SCHEMA_V8 must include ${needle}`)
  }
  for (const needle of ['case_whatsapp_message_reads', 'whatsapp_org_settings', 'sender_role', 'send_method']) {
    assert.ok(CASE_SCHEMA_V9.includes(needle), `CASE_SCHEMA_V9 must include ${needle}`)
  }
  assert.match(PLANNING_DUTY_CASE_LINK_SQL, /duties.*case_id/s)
  assert.match(CASE_EMAIL_INTAKE_FOUNDATION_SQL, /case_email_intake_audit/)
  for (const needle of [
    'case_evidence_revisions',
    'case_event_revisions',
    'case_whatsapp_drafts',
    'cancelled_at',
    'responsible_party',
    'current_revision',
    'withdrawn_at',
    'active',
    'retry_of_message_id',
  ]) {
    assert.ok(CASE_SCHEMA_V7.includes(needle), `CASE_SCHEMA_V7 must include ${needle}`)
  }
})

test('migration validation detects duplicate registry definitions and version-name conflicts without silently skipping', async () => {
  assert.throws(
    () => validateMigrationRegistry([
      { version: 1, name: 'a', sql: 'SELECT 1' },
      { version: 1, name: 'b', sql: 'SELECT 1' },
    ]),
    /Duplicate migration version 1/,
  )
  assert.throws(
    () => validateMigrationRegistry([
      { version: 1, name: 'dup', sql: 'SELECT 1' },
      { version: 2, name: 'dup', sql: 'SELECT 1' },
    ]),
    /Duplicate migration name "dup"/,
  )

  // Version 5 recorded in DB as planning_duty_case_link collides against a wrong registry expecting CRUD at V5
  const oldBrokenRegistry = [
    ...MIGRATIONS.slice(0, 4),
    { version: 5, name: 'case_action_centre_v3_complete_crud', sql: CASE_SCHEMA_V7 },
  ]
  const dbRecordedV6 = [
    { version: 1, name: 'case_action_centre_v1' },
    { version: 2, name: 'activity_event_idempotency' },
    { version: 3, name: 'case_action_centre_v2_crud' },
    { version: 4, name: 'whatsapp_communication_intelligence' },
    { version: 5, name: 'planning_duty_case_link' },
    { version: 6, name: 'case_email_intake_foundation' },
  ]
  const conflicts = findMigrationConflicts(dbRecordedV6, oldBrokenRegistry)
  assert.equal(conflicts.length, 1)
  assert.match(conflicts[0], /version 5.*planning_duty_case_link.*case_action_centre_v3_complete_crud/s)

  // Reconciled V1..V7 registry has ZERO conflicts with Railway's V1..V6 ledger!
  assert.deepEqual(findMigrationConflicts(dbRecordedV6, MIGRATIONS), [])

  // Mock pool test: migrate() must reject on conflict instead of silently skipping, and verifySchema() surfaces it too
  let ddlExecuted = false
  const makeMockPool = (recorded) => {
    const client = {
      async query(sql, params) {
        const s = String(sql)
        if (s.includes('FROM schema_migrations')) return { rows: recorded }
        if (s.includes('INSERT INTO schema_migrations')) return { rows: [] }
        if (s.includes('BEGIN') || s.includes('COMMIT') || s.includes('ROLLBACK') || s.includes('advisory')) return { rows: [] }
        if (s.includes('CREATE TABLE IF NOT EXISTS schema_migrations')) return { rows: [] }
        ddlExecuted = true
        return { rows: [] }
      },
      release() {},
    }
    return {
      async connect() { return client },
      async query(sql) {
        const s = String(sql)
        if (s.includes('schema_migrations') && s.includes('to_regclass')) return { rows: [{ exists: true }] }
        if (s.includes('FROM schema_migrations')) return { rows: recorded }
        return { rows: [] }
      },
    }
  }

  await assert.rejects(
    migrate(makeMockPool(dbRecordedV6), { maxRetries: 1, retryDelayMs: 0, registry: oldBrokenRegistry }),
    /Migration version conflict detected: version 5/,
  )
  assert.equal(ddlExecuted, false, 'no migration DDL may execute when version conflicts exist')

  await assert.rejects(
    verifySchema(makeMockPool(dbRecordedV6), oldBrokenRegistry),
    /Migration conflicts: version 5/,
  )

  const status = await getMigrationStatus(makeMockPool(dbRecordedV6), MIGRATIONS)
  assert.deepEqual(status.conflicts, [])
  assert.equal(status.applied.length, 6)
  assert.deepEqual(status.pending, [
    { version: 7, name: 'case_action_centre_v3_complete_crud' },
    { version: 8, name: 'whatsapp_persistent_conversation_routing' },
    { version: 9, name: 'whatsapp_shared_collaboration_v9' },
    { version: 10, name: 'planning_duty_case_link_repair' },
    { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
    { version: 12, name: 'planning_email_imports' },
    { version: 13, name: 'planning_email_duplicate_review' },
    { version: 14, name: 'planning_progress_travel_snapshot' },
  ])

  // Upgrading a V1..V6 database with reconciled MIGRATIONS skips V1..V6 and applies V7 + V8 + V9 cleanly
  ddlExecuted = false
  const executedSql = []
  const upgradeClient = {
    async query(sql) {
      const s = String(sql).trim()
      if (s.includes('FROM schema_migrations')) return { rows: dbRecordedV6 }
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('pg_advisory') || s.startsWith('CREATE TABLE IF NOT EXISTS schema_migrations')) {
        return { rows: [] }
      }
      executedSql.push(s)
      return { rows: [] }
    },
    release() {},
  }
  const upgradePool = {
    async connect() { return upgradeClient },
    async query() { return { rows: [] } },
  }
  const res = await migrate(upgradePool, { maxRetries: 1, retryDelayMs: 0, registry: MIGRATIONS })
  assert.deepEqual(res.applied, [
    { version: 7, name: 'case_action_centre_v3_complete_crud' },
    { version: 8, name: 'whatsapp_persistent_conversation_routing' },
    { version: 9, name: 'whatsapp_shared_collaboration_v9' },
    { version: 10, name: 'planning_duty_case_link_repair' },
    { version: 11, name: 'whatsapp_message_ordering_and_attribution_v11' },
    { version: 12, name: 'planning_email_imports' },
    { version: 13, name: 'planning_email_duplicate_review' },
    { version: 14, name: 'planning_progress_travel_snapshot' },
  ])
  assert.equal(res.skipped.length, 6)
  assert.ok(executedSql.some((s) => s.includes('case_evidence_revisions')))
  assert.ok(executedSql.some((s) => s.includes('whatsapp_conversation_routes')))
  assert.ok(executedSql.some((s) => s.includes('case_whatsapp_message_reads')))
})
