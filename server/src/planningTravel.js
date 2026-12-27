import { overlaps, singaporeDate } from './planningAvailability.js'

const MINUTE = 60_000
const locationKey = (location) => location?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const conflict = 'There is not enough continuous travel time between these field visits. Choose a different time.'

export function travelLayout(day, entries, visits, reserved, now) {
  const work = entries.map((entry) => ({
    ...entry, id: entry.assignmentId, start: Date.parse(entry.startAt), end: Date.parse(entry.endAt), proposed: true,
  }))
  const fieldVisits = [...visits, ...work].filter(({ fieldVisit, start }) => fieldVisit && singaporeDate(start) === day.date)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
  const blocks = []
  let protectedConflict = false
  for (let i = 1; i < fieldVisits.length; i++) {
    const previous = fieldVisits[i - 1]
    const next = fieldVisits[i]
    const previousLocation = locationKey(previous.location)
    if (previousLocation && previousLocation === locationKey(next.location)) continue
    const durationMinutes = Math.max(previous.travelMinutes, next.travelMinutes)
    if (!durationMinutes) continue
    const anchor = next.proposed ? next : previous.proposed ? previous : null
    const end = next.start
    const start = end - durationMinutes * MINUTE
    const existing = reserved.find((block) => block.destinationId === next.id
      && Date.parse(block.startAt) >= previous.end && Date.parse(block.startAt) <= start && Date.parse(block.endAt) === end)
    if (existing) {
      const window = { start: Date.parse(existing.startAt), end }
      const blocked = day.protected.some((item) => item.kind !== 'travel' && overlaps(item, window))
      if (anchor && (blocked || window.start < day.working.start || end > day.working.end)) return { error: conflict }
      continue
    }
    const block = { start, end }
    const fits = previous.end <= start && (!anchor || now <= start)
      && day.confirmedFree.some((slot) => slot.start <= start && end <= slot.end)
    if (!fits) {
      if (anchor) return { error: conflict }
      protectedConflict = true
      continue
    }
    if (work.some((item) => overlaps(item, block)) || blocks.some((item) => overlaps(item, block))) return { error: conflict }
    if (end <= now) continue
    blocks.push({
      ...block, id: previous.id + ':' + next.id, assignmentId: anchor?.id ?? null,
      originId: previous.id, originEndAt: new Date(previous.end).toISOString(),
      originRevision: previous.assignmentRevision, destinationId: next.id,
      destinationRevision: next.assignmentRevision, title: next.title, durationMinutes,
      startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(),
    })
  }
  const minutes = blocks.reduce((sum, block) => sum + block.durationMinutes, 0)
  if (minutes + work.reduce((sum, entry) => sum + entry.durationMinutes, 0) > day.availableMinutes && work.length) {
    return { error: 'This change exceeds the daily workload limit once field-visit travel is included.' }
  }
  return { blocks, minutes, protectedConflict }
}
