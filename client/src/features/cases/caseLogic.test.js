import { describe, expect, it } from 'vitest'
import { memberSections } from '../../lib/sections.js'
import {
  byPriority, canUseCaseCentre, caseBrief, shiftCounts, caseStage, caseSummary, checkTransition, closureReadiness, deadlineCountdown, detectFollowUps, findUnresolvedAiPlaceholders, formatDuration, resolveLocalWhatsAppPlaceholders, STAGES, visibleCases,
} from './caseLogic.js'
import { demoCases } from './demoCases.js'

const now = new Date('2026-11-17T09:00:00+08:00')
const member = { id: 'u1', status: 'active', role: 'member', displayName: 'Officer One' }
const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager' }
const base = (over = {}) => ({
  id: 'c1', number: 'C-1', title: 'Case', stage: 'in_progress', ownerId: 'u1', urgency: 'high', deadline: null,
  blockers: [], checkpoints: [], evidence: [], timeline: [], history: [], communications: [], pendingRequest: null, ...over,
})
const hours = (h) => new Date(now.getTime() + h * 3_600_000).toISOString()

describe('case access and visibility', () => {
  it('lets only active members and managers in', () => {
    expect(canUseCaseCentre(member)).toBe(true)
    expect(canUseCaseCentre(manager)).toBe(true)
    expect(canUseCaseCentre({ status: 'active', role: 'admin' })).toBe(false)
    expect(canUseCaseCentre({ status: 'pending', role: 'member' })).toBe(false)
    expect(canUseCaseCentre({ status: 'disabled', role: 'manager' })).toBe(false)
  })

  it('adds the sidebar section only for active accounts', () => {
    expect(memberSections(member)).toContain('cases')
    expect(memberSections(manager)).toContain('cases')
    for (const status of ['pending', 'disabled']) expect(memberSections({ status, role: 'member' })).not.toContain('cases')
    expect(memberSections(member)).toEqual(['overview', 'assistant', 'cases', 'tasks', 'plan', 'settings'])
  })

  it('shows members their own cases and managers their teams’', () => {
    const cases = [base({ id: 'a', ownerId: 'u1' }), base({ id: 'b', ownerId: 'u2' }), base({ id: 'c', ownerId: 'x' })]
    expect(visibleCases(cases, member).map((c) => c.id)).toEqual(['a'])
    expect(visibleCases(cases, manager, ['u1', 'u2']).map((c) => c.id)).toEqual(['a', 'b'])
    expect(visibleCases(cases, { ...member, role: 'admin' })).toEqual([])
  })
})

describe('caseStage (Kanban)', () => {
  it('puts every case in exactly one column, blockers winning over in-progress', () => {
    expect(caseStage(base({ stage: 'in_progress', blockers: [{ id: 'b', title: 'x', resolved: false }] }))).toBe('pending_external')
    expect(caseStage(base({ stage: 'in_progress', blockers: [{ id: 'b', title: 'x', resolved: true }] }))).toBe('in_progress')
    expect(caseStage(base({ stage: 'closed', blockers: [{ id: 'b', title: 'x', resolved: false }] }))).toBe('closed')
    expect(caseStage(base({ stage: 'weird' }))).toBe('open')
    for (const c of demoCases(member, now)) expect(STAGES.filter((s) => caseStage(c) === s)).toHaveLength(1)
  })
})

describe('deadlineCountdown', () => {
  it('classifies overdue, soon, ok and none', () => {
    expect(deadlineCountdown(hours(-2), now)).toEqual({ tone: 'overdue', minutes: -120 })
    expect(deadlineCountdown(hours(5), now).tone).toBe('soon')
    expect(deadlineCountdown(hours(30), now).tone).toBe('ok')
    expect(deadlineCountdown(null, now).tone).toBe('none')
  })
  it('formats durations', () => {
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(-200)).toBe('3 h 20 min')
    expect(formatDuration(120)).toBe('2 h')
    expect(formatDuration(3 * 1440 + 60)).toBe('3 d 1 h')
  })
})

describe('detectFollowUps', () => {
  it('flags each rule from the record it came from', () => {
    const c = base({
      blockers: [{ id: 'b1', title: 'Quote', partyType: 'contractor', responsibleParty: 'Acme', resolved: false }],
      checkpoints: [
        { id: 'r', kind: 'resident', title: 'Call resident', completed: false, due: hours(-1) },
        { id: 'i', kind: 'inspection', title: 'Inspect', completed: false, due: hours(-1) },
        { id: 'a', kind: 'appointment', title: 'Visit', completed: false, due: hours(3) },
      ],
      evidence: [{ id: 'e', title: 'Notice', status: 'missing', requiredForClosure: true }],
      timeline: [{ id: 't', at: hours(-72), title: 'Reported' }],
    })
    const found = detectFollowUps(c, now)
    // No stale_case: the active blocker makes this "awaiting external", where silence is expected.
    expect(found.map((f) => f.ruleId).sort()).toEqual(['appointment_unconfirmed', 'contractor_pending', 'inspection_outcome', 'missing_evidence', 'resident_callback'])
    expect(detectFollowUps(base({ timeline: [{ id: 't', at: hours(-72), title: 'Reported' }] }), now).map((f) => f.ruleId)).toEqual(['stale_case'])
    for (const f of found) {
      expect(f.record.id).toBeTruthy()
      expect(f.reason).toBeTruthy()
      expect(f.nextStep).toBeTruthy()
    }
    expect(found.find((f) => f.ruleId === 'contractor_pending').reason).toContain('Acme')
  })

  it('does not flag completed, future or closed work', () => {
    const quiet = base({
      checkpoints: [
        { id: 'r', kind: 'resident', title: 'Call', completed: true },
        { id: 'i', kind: 'inspection', title: 'Inspect', completed: false, due: hours(10) },
        { id: 'a', kind: 'appointment', title: 'Visit', completed: false, due: hours(48) },
      ],
      evidence: [{ id: 'e', title: 'Photo', status: 'missing', requiredForClosure: false }],
      timeline: [{ id: 't', at: hours(-1), title: 'Note' }],
    })
    expect(detectFollowUps(quiet, now)).toEqual([])
    expect(detectFollowUps(base({ stage: 'closed', checkpoints: [{ id: 'r', kind: 'resident', title: 'x', completed: false }] }), now)).toEqual([])
  })
})

describe('closure and transitions', () => {
  const ready = base({ stage: 'ready_for_closure', checkpoints: [{ id: 'k', title: 'Done', completed: true, requiredForClosure: true }], evidence: [{ id: 'e', title: 'Photo', status: 'verified', requiredForClosure: true }] })

  it('lists what blocks closure', () => {
    const r = closureReadiness(base({ evidence: [{ id: 'e', title: 'Photo', status: 'pending_review', requiredForClosure: true }], blockers: [{ id: 'b', title: 'Wait', resolved: false }] }))
    expect(r.ready).toBe(false)
    expect(r.items).toEqual(['Resolve blocker: Wait', 'Verify evidence: Photo'])
    expect(closureReadiness(ready).ready).toBe(true)
    const awaitingReply = closureReadiness({ ...ready, whatsappAwaitingReplyCount: 1 })
    expect(awaitingReply.ready).toBe(false)
    expect(awaitingReply.items).toContain('Reply to awaiting resident WhatsApp message')
  })

  it('blocks out-of-scope and admin changes', () => {
    expect(checkTransition(base({ ownerId: 'other' }), 'open', member).allowed).toBe(false)
    expect(checkTransition(base({ ownerId: 'other' }), 'open', manager, []).allowed).toBe(false)
    expect(checkTransition(base(), 'open', { ...manager, role: 'admin' }).allowed).toBe(false)
    expect(checkTransition(base({ ownerId: 'u1' }), 'open', manager, ['u1']).allowed).toBe(true)
  })

  it('enforces blocker, checklist and approval rules', () => {
    const blocked = base({ stage: 'pending_external', blockers: [{ id: 'b', title: 'Wait', resolved: false }] })
    expect(checkTransition(blocked, 'in_progress', member).allowed).toBe(false)
    expect(checkTransition(base(), 'pending_external', member)).toMatchObject({ allowed: true, needsReason: true })
    expect(checkTransition(base({ evidence: [{ id: 'e', title: 'x', status: 'missing', requiredForClosure: true }] }), 'ready_for_closure', member).allowed).toBe(false)
    expect(checkTransition(ready, 'closed', member)).toMatchObject({ allowed: true, needsApproval: true })
    expect(checkTransition(ready, 'closed', manager, ['u1'])).toMatchObject({ allowed: true })
    expect(checkTransition(ready, 'closed', manager, ['u1']).needsApproval).toBeFalsy()
    expect(checkTransition(base(), 'closed', manager, ['u1']).allowed).toBe(false)
    expect(checkTransition({ ...ready, pendingRequest: { type: 'closure' } }, 'in_progress', member).allowed).toBe(false)
    expect(checkTransition(base({ stage: 'closed' }), 'in_progress', member).allowed).toBe(false)
    expect(checkTransition(base({ stage: 'closed' }), 'in_progress', manager, ['u1'])).toMatchObject({ allowed: true, needsReason: true })
  })
})

describe('summary and brief', () => {
  it('counts the summary cards from the same rules', () => {
    const cases = demoCases(member, now)
    const s = caseSummary(cases, now)
    expect(s.open).toBe(cases.filter((c) => c.stage !== 'closed').length)
    expect(s.blocked).toBe(cases.filter((c) => caseStage(c) === 'pending_external').length)
    expect(s.ready).toBe(1)
    expect(s.followUps).toBe(cases.reduce((n, c) => n + detectFollowUps(c, now).length, 0))
  })

  it('builds the brief only from the case records', () => {
    const c = demoCases(member, now)[0]
    const b = caseBrief(c, now)
    expect(b.summary).toContain(c.number)
    expect(b.completed).toEqual(c.checkpoints.filter((cp) => cp.completed).map((cp) => cp.title))
    expect(b.missing).toEqual(['Joint inspection notice copy'])
    for (const s of b.sources) expect(s).toMatch(/^(Checkpoint|Evidence|Timeline): /)
  })
})

describe('shift ordering', () => {
  it('puts overdue, then due-soon, then urgency first and closed cases last', () => {
    const list = [
      base({ id: 'closed', stage: 'closed', urgency: 'critical', deadline: hours(-5) }),
      base({ id: 'later-critical', urgency: 'critical', deadline: hours(48) }),
      base({ id: 'soon-low', urgency: 'low', deadline: hours(3) }),
      base({ id: 'overdue-low', urgency: 'low', deadline: hours(-1) }),
      base({ id: 'later-high', urgency: 'high', deadline: hours(30) }),
    ]
    expect(byPriority(list, now).map((c) => c.id)).toEqual(['overdue-low', 'soon-low', 'later-critical', 'later-high', 'closed'])
    expect(shiftCounts(list, now)).toEqual({ overdue: 1, dueSoon: 1 })
  })
})

describe('caseInsights', () => {
  it('sends counts only, and unnamed per-officer workload to managers', async () => {
    const { caseInsights } = await import('./caseLogic.js')
    const { demoCases } = await import('./demoCases.js')
    const now = new Date('2026-11-20T09:00:00+08:00')
    const me = { id: 'me', role: 'manager', status: 'active', displayName: 'Me' }
    const cases = demoCases(me, now)
    const ctx = caseInsights(cases, me, now)
    expect(ctx.cases.open + ctx.cases.closed).toBe(cases.length)
    expect(ctx.officers.length).toBeGreaterThan(0)
    const json = JSON.stringify(ctx)
    for (const c of cases) expect(json).not.toContain(c.title)
    expect(json).not.toMatch(/Mdm|Marcus|demo-officer/)
    expect(caseInsights(cases, { ...me, role: 'member' }, now).officers).toBeUndefined()
  })
})

describe('v2 CRUD, archive, cycles, and drafting helpers', () => {
  it('excludes withdrawn blockers, checkpoints, and evidence from readiness and counts', async () => {
    const logic = await import('./caseLogic.js')
    const c = base({
      blockers: [
        { id: 'b1', title: 'Live blocker', resolved: false },
        { id: 'b2', title: 'Withdrawn', resolved: false, withdrawnAt: now.toISOString() },
      ],
      checkpoints: [
        { id: 'cp1', title: 'Live', completed: true, requiredForClosure: true },
        { id: 'cp2', title: 'Withdrawn', completed: false, requiredForClosure: true, withdrawnAt: now.toISOString() },
      ],
      evidence: [
        { id: 'e1', title: 'Verified', status: 'verified', requiredForClosure: true },
        { id: 'e2', title: 'Withdrawn', status: 'missing', requiredForClosure: true, withdrawnAt: now.toISOString() },
      ],
    })
    expect(logic.activeBlockers(c)).toHaveLength(1)
    expect(logic.activeCheckpoints(c)).toHaveLength(1)
    expect(logic.activeEvidence(c)).toHaveLength(1)
    expect(closureReadiness({ ...c, blockers: [{ ...c.blockers[0], resolved: true }, c.blockers[1]] })).toMatchObject({ ready: true, items: [] })
  })

  it('enforces archive rules and excludes archived cases from active KPIs and follow-ups', async () => {
    const logic = await import('./caseLogic.js')
    const readyClosed = base({
      stage: 'closed',
      checkpoints: [{ id: 'k', title: 'Done', completed: true, requiredForClosure: true }],
      evidence: [{ id: 'e', title: 'Photo', status: 'verified', requiredForClosure: true }],
    })
    expect(logic.checkArchive(readyClosed, member).allowed).toBe(false)
    expect(logic.checkArchive(base({ stage: 'in_progress' }), manager).allowed).toBe(false)
    expect(logic.checkArchive(readyClosed, manager).allowed).toBe(true)

    const archived = { ...readyClosed, archivedAt: now.toISOString(), deadline: hours(-4) }
    expect(checkTransition(archived, 'open', manager, ['u1']).allowed).toBe(false)
    expect(detectFollowUps(archived, now)).toEqual([])
    expect(caseSummary([archived], now)).toEqual({ open: 0, critical: 0, overdue: 0, followUps: 0, blocked: 0, ready: 0 })
    expect(shiftCounts([archived], now)).toEqual({ overdue: 0, dueSoon: 0 })
  })

  it('detects circular checkpoint and task dependencies and drafts message-to-task items', async () => {
    const logic = await import('./caseLogic.js')
    const cps = [
      { id: 'a', title: 'A', dependsOnId: 'b' },
      { id: 'b', title: 'B', dependsOnId: null },
    ]
    expect(logic.wouldCreateCheckpointCycle(cps, 'b', 'a')).toBe(true)
    expect(logic.wouldCreateCheckpointCycle(cps, 'c', 'a')).toBe(false)
    expect(logic.wouldCreateTaskCycle([{ id: 't1', dependsOn: ['t2'] }, { id: 't2', dependsOn: [] }], 't2', 't1')).toBe(true)

    const draft = logic.extractTaskDraft('Contractor quotation delayed for roof repair', base({ id: 'c1', number: 'CAS-9', teamId: 'tm1' }), [{ id: 'tm1', officers: [{ id: 'u1', name: 'A' }] }], now)
    expect(draft.title).toContain('CAS-9')
    expect(draft.urgency).toBe('high')
    expect(draft.teamId).toBe('tm1')
  })

  it('produces case-specific fallback summaries and prioritised recommendations when AI is unavailable', async () => {
    const logic = await import('./caseLogic.js')
    const sample = base({
      number: 'CAS-2026-0004',
      urgency: 'critical',
      deadline: hours(-3),
      blockers: [{ id: 'b1', title: 'Contractor quote pending', responsibleParty: 'Acme', resolved: false }],
      evidence: [{ id: 'e1', title: 'Ceiling photo', status: 'pending_review', requiredForClosure: true, fileName: 'photo.png' }],
      checkpoints: [{ id: 'cp1', title: 'Site inspection', completed: false, requiredForClosure: true }],
    })
    const summary = logic.caseDeterministicSummary(sample, now)
    expect(summary).toContain('CAS-2026-0004')
    expect(summary).toContain('overdue')
    expect(summary).toContain('Contractor quote pending')
    const recs = logic.caseRecommendations(sample, now)
    expect(recs.some((r) => r.tab === 'evidence' && r.action.includes('Ceiling photo') && r.why && r.basedOn && r.impact && r.source === 'rule')).toBe(true)
    expect(recs.some((r) => r.tab === 'closure' && r.action.includes('Site inspection'))).toBe(true)
    expect(recs.some((r) => r.tab === 'blockers' && r.priority === 'high')).toBe(true)
    expect(logic.casePriorityAssessment(sample, now).level).toBe('immediate')
    expect(logic.caseRiskSignals(sample, now).length).toBeGreaterThan(0)
  })
})

describe('WhatsApp AI placeholder protection (QA-01)', () => {
  it('resolves known tokens locally from authorised case context without touching unresolved time/custom slots', () => {
    const out = resolveLocalWhatsAppPlaceholders(
      'Dear [Recipient], regarding [Case Number], inspection is scheduled at [Time]. Regards, [Your Name] ([Officer Name]).',
      { contactName: 'Mrs Tan', caseNumber: 'CAS-2026-401', senderName: 'Officer One' },
    )
    expect(out).toBe('Dear Mrs Tan, regarding CAS-2026-401, inspection is scheduled at [Time]. Regards, Officer One (Officer One).')
    expect(findUnresolvedAiPlaceholders(out)).toEqual(['[Time]'])
  })

  it('flags template placeholders while allowing ordinary operational square-bracket text', () => {
    expect(findUnresolvedAiPlaceholders('Hi [Recipient], please confirm [Date] or {{slot}} and <insert note>')).toEqual([
      '[Recipient]',
      '[Date]',
      '{{slot}}',
      '<insert note>',
    ])
    expect(findUnresolvedAiPlaceholders('[URGENT] Check lift at [Blk 12] [#02-11] [2pm update] [1/2] completed.')).toEqual([])
  })
})
