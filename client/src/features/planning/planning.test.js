import { describe, expect, it } from 'vitest'
import { countEventsOnHiddenDays, dutyEditPayload, dutyPayload, initialDuty, visibleDuties, visibleWeekBounds, workWeekHiddenDays } from './planning.js'

describe('Team Calendar', () => {
  it('uses configured ISO weekdays, including Saturday and Sunday, and leaves the full week visible if preferences are unavailable', () => {
    expect(workWeekHiddenDays({ days: [2, 4, 6, 7] })).toEqual([1, 3, 5])
    expect(workWeekHiddenDays(null)).toEqual([])
    expect(workWeekHiddenDays({ days: [1, 2, 3, 4, 5, 6, 7] })).toEqual([])
  })

  it('formats the visible first and last work days while keeping full-week data boundaries', () => {
    const period = { start: '2026-12-20T16:00:00Z', end: '2026-12-27T16:00:00Z' }
    expect(visibleWeekBounds(period, [0, 6]).map((day) => day.toISOString())).toEqual([
      '2026-12-20T16:00:00.000Z', '2026-12-24T16:00:00.000Z',
    ])
    expect(visibleWeekBounds(period, [1, 3, 5]).map((day) => day.toISOString())).toEqual([
      '2026-12-21T16:00:00.000Z', '2026-12-26T16:00:00.000Z',
    ])
  })

  it('counts events on hidden Singapore calendar days, including all-day and spanning events, once per event', () => {
    const period = { start: '2026-11-22T16:00:00Z', end: '2026-11-29T16:00:00Z' }
    const events = [
      { start: '2026-11-28T02:00:00Z', end: '2026-11-28T03:00:00Z' },
      { start: '2026-11-28', end: '2026-11-30', allDay: true },
      { start: '2026-11-27T15:00:00Z', end: '2026-11-27T16:00:00Z' },
      { start: '2026-11-29T16:00:00Z', end: '2026-11-29T17:00:00Z' },
    ]
    expect(countEventsOnHiddenDays(events, [0, 6], period)).toBe(2)
    expect(countEventsOnHiddenDays(events, [], period)).toBe(0)
  })
  it('unlinks without rounding existing appointment times or resubmitting an unchanged link', () => {
    const duty = { type: 'fixed', startAt: '2026-11-23T02:00:17.000Z', endAt: '2026-11-23T03:00:17.000Z',
      linkedCase: { id: 'case-id' } }
    const form = initialDuty({ duty })
    expect(dutyEditPayload(form, duty).caseId).toBeUndefined()
    expect(dutyEditPayload({ ...form, caseId: null }, duty)).toMatchObject({
      caseId: null, previousCaseId: 'case-id', startAt: duty.startAt, endAt: duty.endAt,
    })
  })
  it('uses the clicked slot in Singapore time even when the browser is elsewhere', () => {
    const slot = new Date('2026-11-23T03:00:00.000Z')
    const form = initialDuty({ officerId: 'a', start: slot })
    expect(form).toMatchObject({ type: 'fixed', startAt: '2026-11-23T11:00', endAt: '2026-11-23T12:00' })
    expect(dutyPayload(form)).toMatchObject({ startAt: slot.toISOString(), endAt: '2026-11-23T04:00:00.000Z' })
  })

  it('clears booking times for a flexible assignment and validates a fixed end time', () => {
    const form = initialDuty({ start: new Date('2026-11-23T03:00:00.000Z') })
    expect(dutyPayload({ ...form, type: 'flexible' })).toMatchObject({ startAt: null, endAt: null })
    expect(() => dutyPayload({ ...form, endAt: form.startAt })).toThrow(/after it/)
  })

  it('preserves a linked case when editing and distinguishes clearing it from omitting it', () => {
    const form = initialDuty({ duty: { linkedCase: { id: 'case-id' } } })
    expect(dutyPayload(form).caseId).toBe('case-id')
    expect(dutyPayload({ ...form, caseId: null }).caseId).toBeNull()
    expect(dutyPayload(initialDuty({})).caseId).toBeUndefined()
  })

  it('intersects the team filters and keeps My Calendar scoped to the signed-in officer', () => {
    const assignments = [
      { id: '1', officerId: 'a', category: 'Inspection' },
      { id: '2', officerId: 'b', category: 'Maintenance' },
      { id: '3', officerId: 'a', category: 'Maintenance' },
    ]
    expect(visibleDuties(assignments, { mine: true, userId: 'a', officers: ['b'], category: '' }).map((d) => d.id)).toEqual(['1', '3'])
    expect(visibleDuties(assignments, { mine: false, officers: ['b'], category: 'Maintenance' }).map((d) => d.id)).toEqual(['2'])
    expect(visibleDuties(assignments, { mine: false, officers: ['a', 'b'], category: 'Maintenance' }).map((d) => d.id)).toEqual(['2', '3'])
  })

  it('submits a flexible appointment window in Singapore time and rejects an undersized window', () => {
    const form = {
      ...initialDuty({}), requiresOutlook: true, durationMinutes: 30,
      windowStart: '2026-11-23T11:00', windowEnd: '2026-11-23T13:00',
    }
    expect(dutyPayload(form)).toMatchObject({
      windowStart: '2026-11-23T03:00:00.000Z', windowEnd: '2026-11-23T05:00:00.000Z', requiresOutlook: false,
    })
    expect(() => dutyPayload({ ...form, durationMinutes: 121 })).toThrow(/window must fit/)
  })

  it('round-trips a manager-configured travel buffer and clears it for office work', () => {
    const form = initialDuty({ duty: { fieldVisit: true, travelMinutes: 25, location: 'Block 101' } })
    expect(dutyPayload(form)).toMatchObject({ fieldVisit: true, travelMinutes: 25, location: 'Block 101' })
    expect(dutyPayload({ ...form, fieldVisit: false })).toMatchObject({ fieldVisit: false, travelMinutes: 0 })
    expect(dutyPayload(initialDuty({}))).toMatchObject({ fieldVisit: false, travelMinutes: 0 })
  })

  it('submits a minimum only for an opted-in flexible office duty', () => {
    const form = { ...initialDuty({}), durationMinutes: '180', splittable: true, minSegmentMinutes: '60' }
    expect(dutyPayload(form)).toMatchObject({ splittable: true, minSegmentMinutes: 60, durationMinutes: 180 })
    expect(dutyPayload({ ...form, fieldVisit: true })).toMatchObject({ splittable: false, minSegmentMinutes: null })
    expect(() => dutyPayload({ ...form, minSegmentMinutes: '181' })).toThrow(/minimum segment/)
  })

  it('refuses a fixed booking without a window that ends after the earlier of its deadline and SLA (4A, Q7)', () => {
    const form = {
      ...initialDuty({}), type: 'fixed', durationMinutes: 60,
      startAt: '2026-11-23T10:00', endAt: '2026-11-23T11:00',
    }
    expect(dutyPayload({ ...form, deadline: '2026-11-23T11:00' })).toMatchObject({ endAt: '2026-11-23T03:00:00.000Z' })
    expect(() => dutyPayload({ ...form, deadline: '2026-11-23T10:59' })).toThrow(/deadline or SLA/)
    expect(() => dutyPayload({ ...form, deadline: '2026-11-24T10:00', slaDue: '2026-11-23T10:30' })).toThrow(/deadline or SLA/)
    expect(dutyPayload({ ...form, type: 'flexible', deadline: '2026-11-23T10:59' })).toMatchObject({ startAt: null })
  })
})
