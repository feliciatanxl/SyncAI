import { describe, expect, it } from 'vitest'
import { formatDuplicateSlot } from './duplicateReview.js'

describe('duplicate duty scheduling labels', () => {
  it('uses one Singapore date and period for a same-period slot', () => {
    expect(formatDuplicateSlot('2026-12-24T01:00:00Z', '2026-12-24T01:45:00Z')).toBe('24 Dec 2026 · 9:00–9:45 am SGT')
  })
  it('retains both periods and dates where they differ', () => {
    expect(formatDuplicateSlot('2026-12-24T03:30:00Z', '2026-12-24T04:30:00Z')).toBe('24 Dec 2026 · 11:30 am–12:30 pm SGT')
    expect(formatDuplicateSlot('2026-12-24T15:30:00Z', '2026-12-24T16:30:00Z')).toBe('24 Dec 2026 · 11:30 pm – 25 Dec 2026 · 12:30 am SGT')
  })
})
