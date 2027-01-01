import { committedMinutes, overlaps, singaporeDate } from './planningAvailability.js'
import { travelLayout } from './planningTravel.js'
import { RuleError } from './teams.js'

const MINUTE = 60_000
const DAY = 86_400_000
const SINGAPORE_OFFSET = 8 * 3_600_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// The order conflicts are reported in. The first one is the refusal's code.
const ORDER = ['non_working_day', 'outside_hours', 'unavailable', 'lunch', 'outlook_busy', 'protected_overlap', 'travel_gap',
  'travel_overlap', 'daily_limit']

const clock = (value) => new Date(+value + SINGAPORE_OFFSET).toISOString().slice(11, 16)
function dayName(date) {
  const day = new Date(date + 'T00:00:00Z')
  return WEEKDAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()]
}
function datesOf({ start, end }) {
  const dates = [singaporeDate(start)]
  while (dates.at(-1) < singaporeDate(end - 1)) dates.push(new Date(Date.parse(dates.at(-1)) + DAY).toISOString().slice(0, 10))
  return dates
}

// Checks a manager's fixed booking against the assigned officer's availability with the planner's own rules
// (Phase 3D.2 Batch 4A): working days and hours (including temporary hours), lunch, unavailable periods, existing
// SyncAI commitments, recorded work, the daily workload limit and field-visit travel. The availability must exclude the
// booking's own current reservation. Returns every conflict found, most fundamental first; an empty list means the
// booking fits. Outlook is part of the check only when the availability carries trusted Outlook coverage.
export function assessFixedBooking({ booking, availability, maxMinutes }) {
  const span = { start: Date.parse(booking.startAt), end: Date.parse(booking.endAt) }
  const conflicts = []
  const add = (code, message) => {
    if (!conflicts.some((item) => item.code === code)) conflicts.push({ code, message })
  }
  const date = singaporeDate(span.start)
  const day = availability.days.find((item) => item.date === date)
  const withinHours = availability.days.some(({ working }) => working.start <= span.start && span.end <= working.end)
  if (!day) add('non_working_day', dayName(date) + ' is not one of the officer’s working days.')
  else if (!withinHours) {
    add('outside_hours', `This time is outside the officer’s working hours on ${dayName(date)} (${clock(day.working.start)}–${clock(day.working.end)}).`)
  }
  for (const block of availability.commitments.filter((item) => overlaps(item, span))) {
    if (block.kind === 'exception') add('unavailable', 'This time overlaps a period when the officer is unavailable.')
    else if (block.kind === 'outlook') add('outlook_busy', 'This time overlaps a busy period in the officer’s Outlook calendar.')
    else add('protected_overlap', 'This time overlaps another booking, accepted work, recorded work or travel in the officer’s calendar.')
  }
  for (const item of availability.days) {
    const lunch = item.protected.find((block) => block.kind === 'lunch' && overlaps(block, span))
    if (lunch) add('lunch', `This time overlaps the officer’s lunch break (${clock(lunch.start)}–${clock(lunch.end)}).`)
  }
  // Travel is checked only for a time the officer works. Legs are placed as the planner places them, in free working
  // time, and include legs that other visits on the day need.
  let travel = []
  if (day && withinHours) {
    const free = availability.outlookStatus === 'confirmed' ? day.confirmedFree : day.unverifiedWindows
    const entry = {
      assignmentId: booking.id, title: booking.title, startAt: booking.startAt, endAt: booking.endAt,
      durationMinutes: Math.round((span.end - span.start) / MINUTE), fieldVisit: booking.fieldVisit,
      travelMinutes: booking.travelMinutes, location: booking.location,
    }
    const layout = travelLayout({ ...day, confirmedFree: free, availableMinutes: Infinity }, [entry],
      availability.visits ?? [], availability.travel ?? [], -Infinity)
    if (layout.error && !booking.fieldVisit) add('travel_overlap', 'This time overlaps travel time the officer needs before a field visit.')
    else if (layout.error && layout.destinationId === booking.id) {
      add('travel_gap', `There isn’t ${layout.durationMinutes} minutes of free working time immediately before this field visit for travel.`)
    } else if (layout.error) add('travel_gap', 'This field visit leaves too little travel time before the officer’s next field visit.')
    else travel = layout.blocks.map(({ start, end }) => ({ start, end, kind: 'travel' }))
  }
  const blocks = [...availability.commitments, { ...span, kind: 'fixed' }, ...travel]
  for (const each of datesOf(span)) {
    const committed = committedMinutes(each, blocks)
    if (committed > maxMinutes) {
      add('daily_limit', `This would bring the officer’s committed work on ${dayName(each)} to ${committed} minutes, over their ${maxMinutes}-minute daily limit.`)
    }
  }
  return conflicts.sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code))
}

const DEFAULT_NAMES = { fixed: 'Booked appointment', accepted: 'Planned block' }
const OTHER_WORK = { fixed: 'another booking', accepted: 'planned work', completed: 'recorded work', travel: 'travel time' }
const blockRef = (block) => block.kind === 'fixed' ? 'fixed:' + block.assignmentId : 'entry:' + (block.entryId ?? block.assignmentId)
const span = ({ start, end }) => singaporeDate(start) === singaporeDate(end - 1)
  ? `${clock(start)}–${clock(end)}` : `${dayName(singaporeDate(start))} ${clock(start)} to ${dayName(singaporeDate(end - 1))} ${clock(end)}`
const listed = (items) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items.at(-1) : items[0]

// Finds the officer's existing commitments that no longer fit their availability (Phase 3D.2 Sub-batch 4B): bookings
// and accepted blocks that have not ended and have no recorded progress, checked against working days and hours
// (including temporary hours), lunch, unavailable periods, Outlook busy time the availability carries, other
// commitments, field-visit travel and the daily limit. These are the rules assessFixedBooking applies to a new booking
// and the planner applies to a proposal, so a commitment that became invalid after a later change is reported the
// same way. Nothing is changed: each conflict names the commitment, its day and time and the constraint, with what an
// authorised person can do about it. `own` words it for the officer; otherwise for their manager, who sees no Outlook
// details and only the bookings `visible` allows by name. One conflict is reported for each underlying problem.
export function commitmentConflicts({ availability, now = Date.now(), own = true, visible = () => true }) {
  const your = own ? 'your' : 'the officer’s'
  const subjects = (availability.bookings ?? []).filter((block) => block.end > now && !block.recorded)
  const named = (block) => !own && !visible(block) ? OTHER_WORK[block.kind] : block.title || DEFAULT_NAMES[block.kind]
  const when = (block) => `${named(block)} (${dayName(singaporeDate(block.start))}, ${span(block)})`
  const conflicts = []
  const seen = new Set()

  function resolution(blocks, date) {
    const releasable = own && blocks.find((block) => block.kind === 'accepted' && block.start > now)
    if (releasable) return { action: 'release', actionRef: blockRef(releasable), resolution: `Return ${named(releasable)} to Unscheduled Tasks to plan it again.` }
    const booking = blocks.find((block) => block.kind === 'fixed' && visible(block))
    if (booking) {
      return own ? { action: 'manager', actionRef: blockRef(booking), resolution: `Ask your manager to move or reassign ${named(booking)}.` }
        : { action: 'edit', actionRef: blockRef(booking), resolution: 'Edit or reassign the booking.' }
    }
    if (blocks.length) return null
    const onDay = subjects.filter((block) => singaporeDate(block.start) === date)
    if (own && onDay.some((block) => block.kind === 'accepted' && block.start > now)) {
      return { action: 'release', resolution: 'Return a planned block to Unscheduled Tasks' + (onDay.some(({ kind }) => kind === 'fixed') ? ', or ask your manager to move a booking.' : '.') }
    }
    return { action: own ? 'manager' : 'edit', resolution: own ? 'Ask your manager to move or reassign a booking on this day.' : 'Edit or reassign a booking on this day.' }
  }

  function add(code, blocks, message, date) {
    const refs = blocks.map(blockRef)
    const key = code + ':' + (refs.length ? [...refs].sort().join('|') : date)
    if (seen.has(key)) return
    seen.add(key)
    conflicts.push({ code, date, refs, message, ...resolution(blocks, date) })
  }

  const days = new Map(availability.days.map((day) => [day.date, day]))
  // Each commitment against the officer's working time, lunch, unavailable periods, Outlook and other commitments.
  for (const block of subjects) {
    const date = singaporeDate(block.start)
    const day = days.get(date)
    if (!day) add('non_working_day', [block], `${when(block)} is on one of ${your} non-working days.`, date)
    else if (!(day.working.start <= block.start && block.end <= day.working.end)) {
      add('outside_hours', [block], `${when(block)} is outside ${your} working hours (${span(day.working)}).`, date)
    }
    const clashes = availability.commitments.filter((item) => overlaps(item, block))
    const absence = clashes.find(({ kind }) => kind === 'exception')
    if (absence) {
      add('unavailable', [block], own ? `${when(block)} overlaps a period when you’re unavailable (${span(absence)}).`
        : `${when(block)} overlaps a period when the officer is unavailable.`, date)
    }
    const lunch = day?.protected.find((item) => item.kind === 'lunch' && overlaps(item, block))
    if (lunch) add('lunch', [block], `${when(block)} overlaps ${your} lunch break (${span(lunch)}).`, date)
    const meetings = clashes.filter(({ kind }) => kind === 'outlook')
    if (own && meetings.length) {
      add('outlook_busy', [block], `${when(block)} overlaps ${meetings.length > 1 ? 'Outlook meetings at' : 'an Outlook meeting at'} ${listed(meetings.map(span))}.`, date)
    }
    // Recorded work: blocks kept from progress history, travel kept with a recorded visit (Sub-batch 4C), and a visit
    // still in the plan with its progress recorded.
    const recorded = clashes.find(({ kind, recorded: kept }) => kind === 'completed' || (kind === 'travel' && kept))
      ?? (availability.bookings ?? []).find((item) => item.recorded && overlaps(item, block))
    if (recorded) {
      add('protected_overlap', [block], `${when(block)} overlaps recorded ${recorded.kind === 'travel' ? 'field-visit travel' : 'work'} (${span(recorded)}).`, date)
    }
    for (const other of subjects.filter((item) => item !== block && overlaps(item, block))) {
      // A booking is named first: it is the fixed side of the overlap.
      const pair = [block, other].sort((a, b) => (a.kind === 'fixed' ? 0 : 1) - (b.kind === 'fixed' ? 0 : 1) || a.start - b.start)
      add('protected_overlap', pair, `${when(pair[0])} overlaps ${when(pair[1])}.`, date)
    }
  }

  // Field-visit travel: a reserved leg that no longer fits, or a visit that has too little free time for its leg. Legs are
  // laid out as the planner lays them out, in free working time (unverified when Outlook could not be checked).
  // A visit that is itself outside the officer's time is reported for that, not again for its travel.
  const misplaced = new Set(conflicts.filter(({ code }) => ['non_working_day', 'outside_hours', 'unavailable', 'lunch'].includes(code))
    .map(({ refs }) => refs[0]))
  // A leg belongs to the visit it ends at. Matching the start as well keeps a recorded visit's travel (Sub-batch 4C) from
  // being reported against a later booking of the same duty.
  const subjectFor = (id, start) => subjects.find((block) => block.assignmentId === id && block.start === start && !misplaced.has(blockRef(block)))
  for (const leg of availability.travel ?? []) {
    const block = { start: Date.parse(leg.startAt), end: Date.parse(leg.endAt) }
    const visit = subjectFor(leg.destinationId, block.end)
    if (!visit || block.end <= now) continue
    const day = days.get(singaporeDate(block.start))
    // A leg ends as its visit starts and begins after the previous one ends, so any other overlap is a conflict.
    const blocked = !day || block.start < day.working.start || block.end > day.working.end
      || day.protected.some((item) => item.kind !== 'travel' && overlaps(item, block))
    if (blocked) {
      add('travel_gap', [visit], `The ${leg.durationMinutes}-minute travel time reserved before ${when(visit)} no longer fits ${your} available working time.`, singaporeDate(visit.start))
    }
  }
  const layouts = new Map()
  for (const day of availability.days) {
    const free = availability.outlookStatus === 'confirmed' ? day.confirmedFree : day.unverifiedWindows
    const layout = travelLayout({ ...day, confirmedFree: free, availableMinutes: Infinity }, [], availability.visits ?? [], availability.travel ?? [], -Infinity)
    layouts.set(day.date, layout)
    for (const { destinationId, durationMinutes, reservedMinutes, limitedBy, start } of layout.protectedConflicts ?? []) {
      const visit = subjectFor(destinationId, start)
      if (!visit) continue
      // F-56: a leg that working hours or the previous visit shortens says how much of the travel it still has.
      const limit = limitedBy === 'previous_visit' ? 'fit after the previous field visit ends' : `fall within ${your} working hours`
      const share = reservedMinutes > 0 ? `Only ${reservedMinutes} of the` : 'None of the'
      add('travel_gap', [visit], limitedBy ? `${share} ${durationMinutes} minutes of travel needed before ${when(visit)} ${limit}.`
        : `There isn’t enough free working time for the ${durationMinutes}-minute travel buffer before ${when(visit)}.`, day.date)
    }
  }

  // The daily limit, counted as the planner and the booking check count it: commitments, recorded work and travel once.
  for (const day of availability.days) {
    if (!subjects.some((block) => singaporeDate(block.start) === day.date && (own || visible(block)))) continue
    const travel = (layouts.get(day.date).blocks ?? []).map(({ start, end }) => ({ start, end, kind: 'travel' }))
    const committed = committedMinutes(day.date, [...availability.commitments, ...travel])
    if (committed > availability.maxMinutes) {
      add('daily_limit', [], `${dayName(day.date)}: ${your} committed work totals ${committed} minutes, ${committed - availability.maxMinutes} over ${own ? 'your' : 'their'} ${availability.maxMinutes}-minute daily limit.`, day.date)
    }
  }
  const visibleRefs = new Set(subjects.filter(visible).map(blockRef))
  return conflicts.filter(({ refs }) => own || !refs.length || refs.some((ref) => visibleRefs.has(ref)))
    .sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.code) - ORDER.indexOf(b.code))
}

// Refuses a booking that does not fit, listing every conflict so the manager can fix them together. A booking that must
// have verified Outlook availability is refused unless trusted coverage confirmed it; SyncAI never reads another
// officer's mailbox, so for a manager's booking this is refused rather than silently treated as Outlook-free.
export function requireBookingFits({ booking, availability, maxMinutes, requiresOutlook = false }) {
  const conflicts = assessFixedBooking({ booking, availability, maxMinutes })
  if (conflicts.length) throw new RuleError(409, conflicts[0].code, conflicts.map(({ message }) => message).join(' '), { conflicts })
  if (requiresOutlook && availability.outlookStatus !== 'confirmed') {
    throw new RuleError(409, 'outlook_unverified', 'SyncAI can’t verify this officer’s Outlook calendar from your account, so this booking can’t be confirmed as free of Outlook conflicts. To keep Outlook verification, save an appointment window as flexible work so the officer schedules it against their own Outlook.')
  }
}
