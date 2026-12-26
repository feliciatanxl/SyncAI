import { describe, expect, it } from 'vitest'
import { REJECTION_REASON_LIMIT, emailImportState, emailReviewPrefill, importDecisionOutcome, rejectionReasonProblem } from './emailPlanning.js'
import { dutyPayload, initialDuty } from '../features/planning/planning.js'

const extracted = { fields: Object.fromEntries(Object.entries({
  issue: 'Loose and damaged staircase handrail.', location: 'Block 120, Level 3.',
  concern: 'Potential safety risk to elderly residents.', requestedAction: 'Inspect and coordinate repairs.',
  suggestedTitle: 'Damaged handrail at Block 120',
}).map(([key, value]) => [key, { value }])) }

describe('email import review defaults', () => {
  it('keeps a paraphrased staircase railing report as a field visit', () => {
    const followup = { fields: { ...extracted.fields, issue: { value: 'Residents reported an unstable staircase railing on the third floor of Block 120.' }, suggestedTitle: { value: 'Unstable staircase railing at Block 120' } } }
    const { prefill } = emailReviewPrefill(followup, null, 'officer')
    expect(prefill).toMatchObject({ fieldVisit: true, travelMinutes: '' })
  })
  it('supports manual preparation without inferring operational priority, deadlines, or travel duration', () => {
    const { prefill } = emailReviewPrefill(extracted, null, 'officer')
    expect(prefill).toMatchObject({
      title: 'Damaged handrail at Block 120', category: '', priority: '', durationMinutes: '',
      type: 'flexible', fieldVisit: true, travelMinutes: '', splittable: false, officerId: 'officer',
    })
    expect(prefill.description).toContain('initial inspection')
    expect(prefill.description).toContain('Potential safety risk')
    const result = dutyPayload({ ...initialDuty({officerId:'officer'}), ...prefill, category:'Inspection', durationMinutes:45, travelMinutes:20 })
    expect(result).toMatchObject({ type:'flexible', deadline:null, slaDue:null, fieldVisit:true, travelMinutes:20, splittable:false })
  })
  it('preserves reviewed AI edits while keeping inspection travel and effort distinct', () => {
    const advice = { title:'Inspect handrail', category:'Maintenance', priority:'Medium', effortMinutes:30, effortScope:'initial inspection',
      dutyType:'flexible', requiresFocus:true, steps:['Inspect handrail'], operationalConcerns:['Consider temporary signage'] }
    const { prefill } = emailReviewPrefill(extracted, advice, 'officer')
    expect(prefill).toMatchObject({ title:'Inspect handrail', category:'Maintenance', priority:'Medium',
      durationMinutes:30, requiresFocus:true, fieldVisit:true, travelMinutes:'', splittable:false })
    expect(prefill.description).toContain('Suggested steps for review: Inspect handrail')
    expect(prefill.description).toContain('AI concerns for review: Consider temporary signage')
    expect(prefill.description).toContain('Total resolution requires separate assessment')
  })
})

describe('manager rejection of email duty requests', () => {
  it('accepts only a reason the server accepts', () => {
    expect(REJECTION_REASON_LIMIT).toBe(500)
    for (const reason of ['Not for this team.', '  Trimmed  ', 'Line one\r\nLine two\twith a tab', 'x'.repeat(500), 'x'.repeat(500) + '   ']) {
      expect(rejectionReasonProblem(reason)).toBe('')
    }
    for (const reason of ['', '   ', ' \n\t ', undefined, null]) expect(rejectionReasonProblem(reason)).toBe('Enter a reason for the officer.')
    expect(rejectionReasonProblem('x'.repeat(501))).toMatch(/500 characters/)
    for (const reason of ['bell\u0007', 'nul\u0000', 'del\u007f']) expect(rejectionReasonProblem(reason)).toMatch(/unsupported characters/)
  })
  it('tells the officer whether a request is pending, imported, rejected by a manager or rejected as a duplicate', () => {
    expect(emailImportState(null)).toBeNull()
    expect(emailImportState({ id: 'r', imported: false, rejected: false })).toMatchObject({ kind: 'pending', label: 'Pending manager review' })
    expect(emailImportState({ id: 'r', imported: true, assignmentId: null })).toMatchObject({ kind: 'imported', label: 'Imported to My Plan' })
    expect(emailImportState({ id: 'r', rejected: true, rejectionType: 'general', rejectionReason: 'Out of scope' }))
      .toEqual({ kind: 'rejected', label: 'Rejected by manager', color: 'danger', reason: 'Out of scope' })
    expect(emailImportState({ id: 'r', rejected: true, rejectionType: 'duplicate', rejectionReason: 'Covered' }))
      .toEqual({ kind: 'rejected', label: 'Rejected as duplicate', color: 'warning', reason: 'Covered' })
    // A response from before general rejection existed only ever described a duplicate rejection.
    expect(emailImportState({ id: 'r', rejected: true, rejectionReason: 'Covered' })).toMatchObject({ label: 'Rejected as duplicate', reason: 'Covered' })
  })
  it('separates final decisions from a stale duplicate review and retryable failures', () => {
    for (const code of ['import_decided', 'import_approved', 'import_rejected']) expect(importDecisionOutcome({ status: 409, body: { code } })).toBe('closed')
    expect(importDecisionOutcome({ status: 404, body: { code: 'assignment_not_found' } })).toBe('closed')
    expect(importDecisionOutcome({ status: 409, body: { code: 'duplicate_review_required' } })).toBe('stale')
    for (const cause of [{ status: 400, body: { code: 'invalid_rejection_reason' } }, { status: 503, body: null }, { status: 0 }, new Error('offline')]) {
      expect(importDecisionOutcome(cause)).toBe('retry')
    }
  })
})
