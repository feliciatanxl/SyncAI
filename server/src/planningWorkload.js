import { committedMinutes, freeIntervals, overlaps, singaporeDate } from './planningAvailability.js'
import { travelLayout } from './planningTravel.js'

const MINUTE = 60_000
const DAY = 86_400_000
const minutesOf = (intervals) => Math.floor(intervals.reduce((sum, { start, end }) => sum + end - start, 0) / MINUTE)
const interval = ({ startAt, endAt }) => ({ start: Date.parse(startAt), end: Date.parse(endAt) })

// The Singapore dates that [start, end) touches.
function datesIn({ start, end }) {
  const dates = []
  for (let day = Date.parse(singaporeDate(start) + 'T00:00:00+08:00'); day < Date.parse(end); day += DAY) dates.push(singaporeDate(day))
  return dates
}

// The order a minute is attributed in when commitments overlap, so the parts add up to the committed total and nothing is
// counted twice: recorded work first, then travel, bookings, accepted blocks and Outlook meetings.
const PARTS = ['recordedMinutes', 'travelMinutes', 'bookedMinutes', 'plannedMinutes', 'outlookMinutes']

// Phase 3D.2 Sub-batch 4D (B012, F-07, F-47): each Singapore day's workload in `range`, counted with the planner's own rules
// so the number shown is the number enforced. `entries` are a draft's proposed blocks, kept apart from what is committed.
//
// - Committed: the union of every commitment that counts toward the daily limit (bookings, accepted blocks, recorded work,
//   reserved and recorded travel, the travel laid out before field visits, and Outlook busy time the availability carries),
//   as committedMinutes counts it for the planner, the booking check and the 4B conflicts. Recorded work keeps its whole
//   calendar duration (Batch 2's time-based model); actual effort is reported beside it and never replaces it.
// - Proposed: what the draft adds, with its own travel. Remaining is what is left under that day's limit, never below
//   zero; excess is how far the day is over. No day borrows capacity from another.
// - Free: confirmed free working time from `now` that the draft leaves (null when Outlook could not be verified). Lunch,
//   unavailable periods, meetings and temporary hours limit it, so it can be smaller than the remaining capacity, and the
//   planner places at most the smaller of the two.
// Travel is laid out as the 4B conflict check lays it out: in confirmed free time, or in unverified working time when
// Outlook could not be checked, in which case the day also says so.
export function dailyWorkload({ availability, range, entries = [], actual = {}, now = Date.now() }) {
  const confirmed = availability.outlookStatus === 'confirmed'
  const byDate = new Map(availability.days.map((day) => [day.date, day]))
  const visits = availability.visits ?? []
  const reserved = availability.travel ?? []
  const workload = availability.commitments.filter(({ kind }) => kind !== 'exception' && kind !== 'lunch')
  const ofKind = (...kinds) => workload.filter(({ kind }) => kinds.includes(kind))
  const recorded = [...ofKind('completed'), ...(availability.recordedWork ?? [])]
  // Travel kept with, held into or laid out before a field visit whose work is recorded (Sub-batches 4C and 4C.1).
  // A leg ends as its visit starts.
  const recordedVisit = (id, start) => visits.some((visit) => visit.id === id && visit.start === start && (visit.recorded || visit.progress))
  const recordedReserved = reserved.filter((leg) => leg.recorded || recordedVisit(leg.destinationId, Date.parse(leg.endAt))).map(interval)
  return datesIn(range).map((date) => {
    const day = byDate.get(date)
    const proposals = entries.filter((entry) => singaporeDate(entry.startAt) === date)
    const blocks = proposals.map((entry) => ({ ...interval(entry), kind: 'proposed' }))
    let legs = []
    let proposedLegs = []
    if (day) {
      const view = { ...day, confirmedFree: confirmed ? day.confirmedFree : day.unverifiedWindows, availableMinutes: Infinity }
      const base = travelLayout(view, [], visits, reserved, -Infinity)
      const planned = proposals.length ? travelLayout(view, proposals, visits, reserved, -Infinity) : base
      legs = (base.blocks ?? []).map(({ start, end, destinationId }) => ({ start, end, destinationId, kind: 'travel' }))
      // A draft that no longer fits (it changed after it was made) shows its blocks without new travel.
      proposedLegs = ((planned.error ? base : planned).blocks ?? []).map(({ start, end }) => ({ start, end, kind: 'travel' }))
    }
    const layers = [recorded, [...ofKind('travel'), ...legs], ofKind('fixed'), ofKind('accepted'), ofKind('outlook')]
    const parts = {}
    const counted = []
    let committed = 0
    layers.forEach((layer, index) => {
      counted.push(...layer)
      const total = committedMinutes(date, counted)
      parts[PARTS[index]] = total - committed
      committed = total
    })
    const recordedLegs = [...recordedReserved, ...legs.filter((leg) => recordedVisit(leg.destinationId, leg.end))]
    const recordedTravelMinutes = Math.min(parts.travelMinutes, committedMinutes(date, [...recorded, ...recordedLegs]) - parts.recordedMinutes)
    const withDraft = committedMinutes(date, [...workload, ...proposedLegs, ...blocks])
    const proposedTravel = committedMinutes(date, [...workload, ...proposedLegs])
    const common = {
      date, ...parts, committedMinutes: committed, recordedTravelMinutes,
      proposedMinutes: Math.max(0, withDraft - committed), proposedTravelMinutes: Math.max(0, proposedTravel - committed),
      actualMinutes: actual[date] ?? 0, outlook: confirmed ? 'confirmed' : 'unknown',
    }
    if (!day) return { ...common, working: false, hours: null, workingMinutes: 0, unavailableMinutes: 0, limitMinutes: null, remainingMinutes: null, excessMinutes: 0, freeMinutes: null }
    const lunch = day.protected.filter(({ kind }) => kind === 'lunch')
    const hours = freeIntervals(day.working, lunch)
    const absent = day.protected.filter(({ kind }) => kind === 'exception')
    const free = day.confirmedFree.map((slot) => ({ start: Math.max(slot.start, now), end: slot.end })).filter(({ start, end }) => start < end)
      .flatMap((slot) => freeIntervals(slot, [...proposedLegs, ...blocks]))
    return {
      ...common, working: true,
      hours: { startAt: new Date(day.working.start).toISOString(), endAt: new Date(day.working.end).toISOString(), temporary: day.temporary === true },
      workingMinutes: minutesOf(hours),
      unavailableMinutes: minutesOf(hours) - minutesOf(hours.flatMap((window) => freeIntervals(window, absent))),
      limitMinutes: day.maxMinutes,
      remainingMinutes: Math.max(0, day.maxMinutes - withDraft),
      excessMinutes: Math.max(0, withDraft - day.maxMinutes),
      freeMinutes: confirmed ? minutesOf(free) : null,
    }
  })
}

// The period's totals from its days. Remaining capacity adds each working day's remaining minutes, which are never below
// zero, and excess is reported day by day, so a quiet day never hides an overloaded one (Sub-batch 4D).
export function workloadTotals(days) {
  const working = days.filter((day) => day.working)
  const sum = (list, field) => list.reduce((total, day) => total + (day[field] ?? 0), 0)
  return {
    workingDays: working.length,
    limitMinutes: sum(working, 'limitMinutes'),
    committedMinutes: sum(days, 'committedMinutes'),
    proposedMinutes: sum(days, 'proposedMinutes'),
    remainingMinutes: sum(working, 'remainingMinutes'),
    excessMinutes: sum(working, 'excessMinutes'),
    overLimit: working.filter((day) => day.excessMinutes > 0).map(({ date, excessMinutes }) => ({ date, excessMinutes })),
    freeMinutes: working.some((day) => day.freeMinutes === null) ? null : sum(working, 'freeMinutes'),
    actualMinutes: sum(days, 'actualMinutes'),
    outlook: days.some((day) => day.outlook !== 'confirmed') ? 'unknown' : 'confirmed',
  }
}

// The draft entries in [start, end): the blocks a workload view adds as proposed.
export const entriesWithin = (entries, { start, end }) => entries.filter((entry) =>
  overlaps(interval(entry), { start: Date.parse(start), end: Date.parse(end) }))
