// Phase 3D.2 Sub-batch 4D (B012, F-07, F-47): how the per-day workload the server computes is shown. Nothing here counts
// workload: the server applies the planner's own rules (interval union, travel, recorded work, the daily limit), and this
// only formats its numbers and chooses a presentation.

// A presentation threshold for "approaching the limit", not an EMS rule: 85% or more of a day's limit is in use.
export const NEAR_LIMIT = 0.85

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const clockFormat = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const clock = (value) => clockFormat.format(new Date(value))
const listed = (items) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items.at(-1) : items[0]

export function duration(minutes) {
  const value = Math.max(0, Math.round(minutes ?? 0))
  const hours = Math.floor(value / 60)
  const rest = value % 60
  return hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`
}

// "Mon 28 Dec" for a Singapore date such as 2026-12-28.
export function dayName(date) {
  const day = new Date(date + 'T00:00:00Z')
  return WEEKDAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()]
}

export const usedMinutes = (day) => day.committedMinutes + day.proposedMinutes

export function loadState(day) {
  if (!day.working) return 'off'
  if (day.excessMinutes > 0) return 'over'
  if (usedMinutes(day) >= day.limitMinutes * NEAR_LIMIT) return 'near'
  return 'normal'
}

// The compact header line, its narrow form and the extra detail shown when there is room (the Day view).
export function headerLabels(day) {
  if (!day.working) {
    const off = day.committedMinutes ? ' · ' + duration(day.committedMinutes) : ''
    return { full: 'Non-working' + off, short: 'Off', extra: '' }
  }
  const proposed = day.proposedMinutes ? ' + ' + duration(day.proposedMinutes) : ''
  const extra = [
    day.excessMinutes ? duration(day.excessMinutes) + ' over' : duration(day.remainingMinutes) + ' left',
    day.proposedMinutes && duration(day.proposedMinutes) + ' proposed',
    day.unavailableMinutes >= day.workingMinutes && day.workingMinutes > 0 && 'Unavailable',
    day.hours?.temporary && 'Temporary hours',
    day.outlook !== 'confirmed' && 'Outlook unverified',
  ].filter(Boolean)
  return {
    full: `${duration(day.committedMinutes)}${proposed} / ${duration(day.limitMinutes)}`,
    short: day.excessMinutes ? duration(day.excessMinutes) + ' over' : duration(usedMinutes(day)),
    extra: extra.map((item) => ' · ' + item).join(''),
  }
}

// The whole day in one sentence, for screen readers and the header tooltip.
export function describeDay(day) {
  if (!day.working) {
    return `${dayName(day.date)}: non-working day.` + (day.committedMinutes ? ` ${duration(day.committedMinutes)} committed.` : '')
  }
  const parts = [`${dayName(day.date)}: ${duration(day.committedMinutes)} committed of a ${duration(day.limitMinutes)} daily limit`
    + (day.proposedMinutes ? `, plus ${duration(day.proposedMinutes)} proposed in your draft.` : '.')]
  parts.push(day.excessMinutes ? `${duration(day.excessMinutes)} over the limit.` : `${duration(day.remainingMinutes)} remaining.`)
  const includes = [['recordedMinutes', 'recorded work'], ['travelMinutes', 'travel'], ['outlookMinutes', 'Outlook meetings']]
    .filter(([field]) => day[field] > 0).map(([field, label]) => `${duration(day[field])} ${label}`)
  if (includes.length) parts.push(`Includes ${listed(includes)}.`)
  // F-47: why a day with recorded work can show more time than the effort recorded.
  if (day.recordedMinutes > 0) parts.push(`Recorded work keeps its calendar reservation; actual effort was ${duration(day.actualMinutes)}.`)
  if (day.hours?.temporary) parts.push(`Temporary working hours ${clock(day.hours.startAt)}–${clock(day.hours.endAt)}.`)
  if (day.workingMinutes > 0 && day.unavailableMinutes >= day.workingMinutes) parts.push('Unavailable for the whole working day.')
  parts.push(day.outlook === 'confirmed' ? `${duration(day.freeMinutes)} of confirmed free working time left.`
    : 'Outlook unverified, so meetings may be missing and free time isn’t confirmed.')
  return parts.join(' ')
}

// Meter widths as percentages of the day's limit: committed first, then proposed, together never wider than the meter.
export function meterParts(day) {
  if (!day.working || !day.limitMinutes) return { committed: 0, proposed: 0 }
  const committed = Math.min(100, (day.committedMinutes / day.limitMinutes) * 100)
  return { committed, proposed: Math.min(100 - committed, (day.proposedMinutes / day.limitMinutes) * 100) }
}

// The days a review shows: every working day, and any other day that holds work.
export const reviewDays = (days) => days.filter((day) => day.working || day.committedMinutes > 0 || day.proposedMinutes > 0)

// The live workload for a draft when it covers exactly the draft's days and proposes this revision; otherwise null, and
// the review shows the workload stored with the draft.
export function liveDraftWorkload(workload, draft) {
  const stored = draft?.summary?.days
  if (!workload?.days || !stored || workload.days.length !== stored.length || workload.days.some((day, index) => day.date !== stored[index].date)) return null
  const current = workload.proposal ? workload.proposal.draftId === draft.id && workload.proposal.revision === draft.revision : !draft.entries.length
  return current ? workload : null
}
