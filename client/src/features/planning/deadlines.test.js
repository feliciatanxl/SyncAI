import { describe, expect, it } from 'vitest'
import { effectiveDue, isOverdue } from './deadlines.js'

// Phase 5B (D3c): the effective deadline moved out of Unscheduled Tasks unchanged, so My Tasks uses the same rule.
describe('effective deadline', () => {
  const deadline = '2100-04-09T09:00:00.000Z'
  const slaDue = '2100-04-08T09:00:00.000Z'

  it('is the earlier of the deadline and the SLA due time, and says when that is the SLA', () => {
    expect(effectiveDue({ deadline, slaDue })).toEqual({ due: slaDue, sla: true })
    expect(effectiveDue({ deadline: slaDue, slaDue: deadline })).toEqual({ due: slaDue, sla: false })
    expect(effectiveDue({ deadline, slaDue: null })).toEqual({ due: deadline, sla: false })
    expect(effectiveDue({ deadline: null, slaDue })).toEqual({ due: slaDue, sla: true })
    // The same time for both counts as the SLA, as Unscheduled Tasks has always shown it.
    expect(effectiveDue({ deadline, slaDue: deadline })).toEqual({ due: deadline, sla: true })
    const none = effectiveDue({ deadline: null, slaDue: null })
    expect([none.due, Boolean(none.sla)]).toEqual([undefined, false])
  })

  it('is overdue at the exact deadline and after it, never before or without one', () => {
    expect(Boolean(isOverdue(deadline, new Date(Date.parse(deadline) - 1)))).toBe(false)
    expect(Boolean(isOverdue(deadline, new Date(deadline)))).toBe(true)
    expect(Boolean(isOverdue(deadline, new Date(Date.parse(deadline) + 1)))).toBe(true)
    expect(Boolean(isOverdue(undefined, new Date(deadline)))).toBe(false)
  })
})
