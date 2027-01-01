import { freeIntervals, overlaps, singaporeDate } from './planningAvailability.js'

const MINUTE = 60_000
const locationKey = (location) => location?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const conflict = 'There is not enough continuous travel time for this field visit. Choose a different time.'
const interval = (block) => ({ start: Date.parse(block.startAt), end: Date.parse(block.endAt) })

// True when the block lies inside the union of the intervals.
function covered(block, intervals) {
  let cursor = block.start
  for (const item of [...intervals].sort((a, b) => a.start - b.start)) {
    if (item.end <= cursor) continue
    if (item.start > cursor) return false
    cursor = item.end
    if (cursor >= block.end) return true
  }
  return cursor >= block.end
}

// One leg is reserved immediately before each field visit on the day. Between visits it lasts the larger of the two
// configured buffers, and none is needed after a visit at the same location. The day's first or only visit reserves
// its own buffer (Phase 3D.2 Batch 4A: an implementation assumption pending EM Services confirmation). A zero-minute
// buffer reserves nothing. A recorded visit that a change took out of the plan (Sub-batch 4C) keeps the travel recorded
// with it, which is reserved travel: nothing is laid out before it again, but the next visit still needs travel from it.
export function travelLayout(day, entries, visits, reserved, now) {
  const work = entries.map((entry) => ({
    ...entry, id: entry.assignmentId, start: Date.parse(entry.startAt), end: Date.parse(entry.endAt), proposed: true,
  }))
  const fieldVisits = [...visits, ...work].filter(({ fieldVisit, start }) => fieldVisit && singaporeDate(start) === day.date)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
  const blocks = []
  let minutes = 0
  // Protected visits (bookings and accepted visits) whose travel no longer fits, for named warnings (Sub-batch 4B).
  const protectedConflicts = []
  for (let i = 0; i < fieldVisits.length; i++) {
    const previous = fieldVisits[i - 1]
    const next = fieldVisits[i]
    if (next.historical) continue
    const previousLocation = locationKey(previous?.location)
    if (previousLocation && previousLocation === locationKey(next.location)) continue
    const durationMinutes = previous ? Math.max(previous.travelMinutes, next.travelMinutes) : next.travelMinutes
    if (!(durationMinutes > 0)) continue
    const failure = { error: conflict, destinationId: next.id, durationMinutes }
    const anchor = next.proposed ? next : previous?.proposed ? previous : null
    const end = next.start
    const start = end - durationMinutes * MINUTE
    const after = previous?.end ?? -Infinity
    // Legs already reserved into this visit with accepted work. One that is long enough is kept as it is.
    const into = reserved.filter((block) => block.destinationId === next.id && Date.parse(block.endAt) === end
      && Date.parse(block.startAt) >= after).map(interval)
    const existing = into.find((block) => block.start <= start)
    if (existing) {
      const window = { start: existing.start, end }
      const blocked = day.protected.some((item) => item.kind !== 'travel' && overlaps(item, window))
      if (anchor && (blocked || window.start < day.working.start || end > day.working.end)) return failure
      continue
    }
    // A shorter reserved leg is part of the longer one now needed, so its time is usable and is counted only once.
    const fits = after <= start && (!anchor || now <= start) && covered({ start, end }, [...day.confirmedFree, ...into])
    if (!fits && anchor) return failure
    // F-56 (29 Dec 2026): the leg before a booking or accepted visit stays reserved when something now overlaps it (an
    // Outlook meeting, lunch, an absence or other work), and the conflict is named, so the rest of it is never released for
    // other work or dropped from the workload. As before, nothing is reserved outside the officer's working hours, and a
    // leg begins after the previous visit ends. A leg those limits shorten is named with the minutes it has and what
    // limited it, so it is never taken as the full travel the visit needs.
    const block = { start: fits ? start : Math.max(start, after, day.working.start), end }
    if (!fits) {
      protectedConflicts.push({
        destinationId: next.id, durationMinutes, start: next.start,
        reservedMinutes: end > day.working.end ? 0 : Math.max(0, (end - block.start) / MINUTE),
        limitedBy: block.start === start ? null : after >= day.working.start ? 'previous_visit' : 'working_hours',
      })
    }
    if (block.start >= end || (!fits && end > day.working.end)) continue
    if (work.some((item) => overlaps(item, block)) || blocks.some((item) => overlaps(item, block))) return failure
    if (end <= now) continue
    // Only the time no other commitment already holds is added, so a meeting during the leg is counted once.
    const held = [...into, ...day.protected.filter(({ kind }) => kind !== 'exception' && kind !== 'lunch')]
    minutes += Math.floor(freeIntervals(block, held).reduce((sum, slot) => sum + slot.end - slot.start, 0) / MINUTE)
    blocks.push({
      ...block, id: (previous?.id ?? 'start') + ':' + next.id, assignmentId: anchor?.id ?? null,
      ...(previous && { originId: previous.id, originEndAt: new Date(previous.end).toISOString(), originRevision: previous.assignmentRevision }),
      destinationId: next.id, destinationRevision: next.assignmentRevision, title: next.title, durationMinutes: (end - block.start) / MINUTE,
      startAt: new Date(block.start).toISOString(), endAt: new Date(end).toISOString(),
    })
  }
  if (minutes + work.reduce((sum, entry) => sum + entry.durationMinutes, 0) > day.availableMinutes && work.length) {
    return { error: 'This change exceeds the daily workload limit once field-visit travel is included.' }
  }
  return { blocks, minutes, protectedConflict: protectedConflicts.length > 0, protectedConflicts }
}

// The travel reserved before one visit (Phase 3D.2 Sub-batch 4C): the legs stored into it and the leg the rules lay out
// for it, joined into one block that ends as the visit starts, or null when it has none. A recorded visit keeps exactly
// this when a change takes it out of the plan, so travel is never invented for it, moved, shortened or dropped later.
// Laid out in the day's free working time from SyncAI data, as the booking check and conflict detection lay it out.
export function travelBefore(availability, destinationId, startAt) {
  const start = Date.parse(startAt)
  const legs = (availability.travel ?? []).filter((leg) => leg.destinationId === destinationId && Date.parse(leg.endAt) === start)
    .map(interval)
  const day = availability.days.find(({ date }) => date === singaporeDate(start))
  if (day) {
    const free = availability.outlookStatus === 'confirmed' ? day.confirmedFree : day.unverifiedWindows
    const layout = travelLayout({ ...day, confirmedFree: free, availableMinutes: Infinity }, [], availability.visits ?? [], availability.travel ?? [], -Infinity)
    legs.push(...(layout.blocks ?? []).filter((block) => block.destinationId === destinationId && block.end === start))
  }
  if (!legs.length) return null
  const first = Math.min(...legs.map((leg) => leg.start))
  return { startAt: new Date(first).toISOString(), endAt: new Date(start).toISOString(), durationMinutes: (start - first) / MINUTE }
}
