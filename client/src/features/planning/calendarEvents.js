import { PLANNING_ZONE, toPlanningInput } from './planning.js'

export const EVENT_SOURCE = {
  outlook: 'outlook',
  duty: 'syncai-duty',
  accepted: 'accepted-duty',
  proposed: 'proposed-duty',
  exception: 'availability-exception',
  travel: 'field-visit-travel',
}

const sourceRank = {
  [EVENT_SOURCE.outlook]: 0, [EVENT_SOURCE.duty]: 1, [EVENT_SOURCE.exception]: 2,
  [EVENT_SOURCE.travel]: 3, [EVENT_SOURCE.accepted]: 4, [EVENT_SOURCE.proposed]: 5,
}

// Reserve room for the native overflow control on timed events that can share a lane.
export function overlappingEventIds(events) {
  const ranges = events.filter(({ allDay }) => !allDay)
    .map(({ id, start, end }) => ({ id, start: Date.parse(start), end: Date.parse(end) }))
    .sort((a, b) => a.start - b.start)
  const ids = new Set()
  let latest = null
  for (const range of ranges) {
    if (latest && range.start < latest.end) {
      ids.add(latest.id)
      ids.add(range.id)
    }
    if (!latest || range.end > latest.end) latest = range
  }
  return ids
}

// TimeGrid reports only the hidden segments; include visible events intersecting those
// slices too. Month/all-day overflow already supplies the complete day cell.
export function overflowEventIds(events, { allSegs, hiddenSegs, allDay }) {
  const ids = new Set(allSegs.map(({ event }) => event.id))
  for (const { event } of hiddenSegs) ids.add(event.id)
  if (!allDay) {
    for (const input of events) {
      if (!input.allDay && hiddenSegs.some(({ start, end }) =>
        Date.parse(input.start) < +end && Date.parse(input.end) > +start)) ids.add(input.id)
    }
  }
  return events.filter(({ id }) => ids.has(id))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end))
    .map(({ id }) => id)
}

const busyOutlook = new Set(['busy', 'tentative', 'oof', 'workingElsewhere', 'unknown'])
function protectedTime({ input, data }) {
  const source = input.extendedProps.source
  return source === EVENT_SOURCE.duty || source === EVENT_SOURCE.travel || source === EVENT_SOURCE.accepted ||
    (source === EVENT_SOURCE.exception && data.kind === 'unavailable') ||
    (source === EVENT_SOURCE.outlook && busyOutlook.has(data.showAs))
}

// Display an observed overlap with protected time, keeping the scheduling validator authoritative.
export function protectedOverlap(entry, entries, mine) {
  const protectedEntry = protectedTime(entry)
  if (!protectedEntry && entry.input.extendedProps.source !== EVENT_SOURCE.proposed) return false
  const time = ({ start, end, allDay }) => [
    Date.parse(allDay ? start + 'T00:00:00+08:00' : start),
    Date.parse(allDay ? end + 'T00:00:00+08:00' : end),
  ]
  const [start, end] = time(entry.input)
  // An event that starts and ends at the same instant holds no time (Phase 3D.2 Sub-batch 4E).
  if (end <= start) return false
  return entries.some((other) => {
    if (other.input.id === entry.input.id) return false
    if (!mine && (!entry.data.officerId || entry.data.officerId !== other.data.officerId)) return false
    if (!protectedTime(other) && !(protectedEntry && other.input.extendedProps.source === EVENT_SOURCE.proposed)) return false
    const [otherStart, otherEnd] = time(other.input)
    return otherEnd > otherStart && start < otherEnd && end > otherStart
  })
}

// FullCalendar consumes a shared shape. Instance IDs from Outlook keep recurring occurrences distinct.
export function calendarEventMap({ duties, outlook, outlookLabels, accepted = [], proposed = [], exceptions = [], fixedTravel = [], recordedTravel = [] }) {
  const entries = new Map()
  // Phase 3D.2 Sub-batch 4C: travel before a field visit with recorded progress is history. It is shown as recorded
  // travel, whether the server kept it after a change or a block in the plan still holds it, and never moves or returns.
  const recordedVisits = new Set([
    ...accepted.filter(({ progress }) => progress).map(({ assignmentId, startAt }) => assignmentId + '|' + Date.parse(startAt)),
    ...duties.filter(({ blockProgress }) => blockProgress).map(({ id, startAt }) => id + '|' + Date.parse(startAt)),
  ])
  const statusOf = (travel, status) => recordedVisits.has(travel.destinationId + '|' + Date.parse(travel.endAt)) ? 'Recorded' : status

  function add(source, data, input) {
    const id = source + ':' + data.id
    if (entries.has(id)) return
    entries.set(id, {
      data, input: {
        id, ...input, display: 'block', interactive: true, editable: source === EVENT_SOURCE.proposed,
        backgroundColor: 'transparent', borderColor: 'transparent',
        startEditable: source === EVENT_SOURCE.proposed, durationEditable: false, extendedProps: { source, sourceRank: sourceRank[source] },
      },
    })
  }

  for (const duty of duties) {
    add(EVENT_SOURCE.duty, duty, { title: duty.title, start: duty.startAt, end: duty.endAt, allDay: false })
  }
  for (const [source, entriesForSource] of [[EVENT_SOURCE.accepted, accepted], [EVENT_SOURCE.proposed, proposed]]) {
    for (const entry of entriesForSource) {
      add(source, entry, { title: entry.title, start: entry.startAt, end: entry.endAt, allDay: false })
      for (const travel of entry.travel ?? []) addTravel(travel, source === EVENT_SOURCE.accepted ? statusOf(travel, 'Accepted') : 'Proposed')
    }
  }
  for (const travel of recordedTravel) addTravel(travel, 'Recorded')
  for (const travel of fixedTravel) addTravel(travel, statusOf(travel, 'Protected'))
  function addTravel(travel, status) {
    add(EVENT_SOURCE.travel, { ...travel, status }, {
      title: travel.durationMinutes + ' min · ' + travel.title, start: travel.startAt, end: travel.endAt, allDay: false,
    })
  }
  for (const entry of exceptions) {
    const start = toPlanningInput(entry.start)
    const end = toPlanningInput(entry.end)
    const allDay = start.endsWith('T00:00') && end.endsWith('T00:00')
    add(EVENT_SOURCE.exception, entry, {
      title: entry.kind === 'hours' ? 'Temporary working hours' : 'Unavailable',
      start: allDay ? start.slice(0, 10) : entry.start, end: allDay ? end.slice(0, 10) : entry.end, allDay,
    })
  }
  for (const event of outlook) {
    const boundary = (date) => event.allDay ? date.toISOString().slice(0, 10) : date.toISOString()
    add(EVENT_SOURCE.outlook, event, {
      title: event.restricted ? outlookLabels.status?.[event.showAs] ?? outlookLabels.busy : event.subject || outlookLabels.untitled,
      start: boundary(event.start), end: boundary(event.end), allDay: event.allDay,
    })
  }
  return entries
}

// Phase 3D.2 Sub-batch 4B: conflicts for the signed-in officer's existing commitments. The server names conflicts with
// SyncAI data; Outlook is checked here, with the officer's own calendar, and only for their own blocks.
const SERVER_REFS = { fixed: EVENT_SOURCE.duty, entry: EVENT_SOURCE.accepted }
export const conflictEventId = (ref) => SERVER_REFS[ref.slice(0, ref.indexOf(':'))] + ref.slice(ref.indexOf(':'))
const conflictingOutlook = new Set(['busy', 'tentative', 'oof', 'workingElsewhere'])
const dayLabel = new Intl.DateTimeFormat('en-GB', { timeZone: PLANNING_ZONE, weekday: 'short', day: 'numeric', month: 'short' })
const clockLabel = new Intl.DateTimeFormat('en-GB', { timeZone: PLANNING_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const timeSpan = ([start, end]) => clockLabel.format(start) + '–' + clockLabel.format(end)
function eventRange(event) {
  if (!event.allDay) return [+event.start, +event.end]
  const midnight = (date) => Date.parse(date.toISOString().slice(0, 10) + 'T00:00:00+08:00')
  return [midnight(event.start), midnight(event.end)]
}

// What the officer's own Outlook says about one of their blocks: 'verified' when their complete calendar has nothing
// busy then; 'conflict', with the meeting times, when it has; 'unknown' when it could not be read in full or an event
// there has no availability status, so the time cannot be confirmed free. Meeting subjects are never included.
export function outlookCheck({ startAt, endAt }, outlook) {
  if (outlook.phase !== 'ready' || outlook.truncated) {
    return { state: 'unknown', reason: outlook.phase === 'disconnected' ? 'disconnected' : 'unreadable', meetings: [] }
  }
  const [start, end] = [Date.parse(startAt), Date.parse(endAt)]
  const overlapping = (outlook.events ?? []).map((event) => ({ event, range: eventRange(event) }))
    .filter(({ range }) => range[1] > range[0] && range[0] < end && range[1] > start)
  const busy = overlapping.filter(({ event }) => conflictingOutlook.has(event.showAs))
  if (busy.length) return { state: 'conflict', meetings: busy.map(({ range }) => range) }
  const unknown = overlapping.filter(({ event }) => event.showAs === 'unknown')
  if (unknown.length) return { state: 'unknown', reason: 'status', meetings: unknown.map(({ range }) => range) }
  return { state: 'verified', meetings: [] }
}

export function outlookMessage(check) {
  if (check.state === 'verified') return 'Checked: no Outlook meetings at this time.'
  const times = check.meetings.map(timeSpan).join(', ')
  if (check.state === 'conflict') return 'Overlaps ' + (check.meetings.length > 1 ? 'Outlook meetings at ' : 'an Outlook meeting at ') + times + '.'
  if (check.reason === 'status') return 'Can’t be confirmed free: an Outlook event at ' + times + ' has no availability status.'
  return check.reason === 'disconnected' ? 'Not checked: connect Outlook to check this time.' : 'Not checked: your Outlook calendar couldn’t be read in full.'
}

// Phase 3D.2 Sub-batch 4E: every one of the signed-in officer's own unrecorded blocks loaded for the period, whatever the
// calendar's filters show: accepted blocks with the travel reserved before them, and their protected bookings with the
// travel the server reserves before them (`bookingTravel`, Sub-batch 4E.1), matched by booking and start time.
export function ownCommitments({ accepted = [], duties = [], officerId, releasable = () => false, bookingTravel = [] }) {
  return [
    ...accepted.filter(({ progress }) => !progress).map((entry) => ({
      eventId: EVENT_SOURCE.accepted + ':' + entry.id, title: entry.title, startAt: entry.startAt, endAt: entry.endAt,
      travel: entry.travel ?? [], releasable: releasable(entry),
    })),
    ...duties.filter((duty) => duty.officerId === officerId && duty.status === 'protected' && !duty.blockProgress).map((duty) => ({
      eventId: EVENT_SOURCE.duty + ':' + duty.id, title: duty.title, startAt: duty.startAt, endAt: duty.endAt, releasable: false,
      travel: bookingTravel.filter((leg) => leg.destinationId === duty.id && Date.parse(leg.endAt) === Date.parse(duty.startAt)),
    })),
  ]
}

// Phase 3D.2 Sub-batch 4E.1: the travel before the officer's own bookings to draw as protected travel. Outside a draft it is
// the travel the server reserves before their accepted bookings. An open draft lays out its own days, with its proposals,
// so there the draft's travel is drawn instead and the accepted layout only on the days the draft does not cover: a leg is
// never drawn twice. A draft covers its day, or Monday to Sunday of its week, as the server's scheduleRange sets it.
export function fixedTravelShown({ bookingTravel = [], draft = null }) {
  if (!draft) return bookingTravel
  const day = Date.parse(draft.date + 'T00:00:00Z')
  const first = draft.mode === 'week' ? day - ((new Date(day).getUTCDay() || 7) - 1) * 86_400_000 : day
  const covered = new Set(Array.from({ length: draft.mode === 'week' ? 7 : 1 },
    (_, index) => new Date(first + index * 86_400_000).toISOString().slice(0, 10)))
  return [...draft.summary?.fixedTravel ?? [], ...bookingTravel.filter((leg) => !covered.has(toPlanningInput(leg.endAt).slice(0, 10)))]
}

// Server conflicts plus Outlook overlaps for the officer's own blocks, keyed by calendar event. A block whose Outlook
// time cannot be confirmed is not marked as a conflict; its details say it could not be verified. Travel reserved before
// a visit is SyncAI's commitment too, so a meeting during it is named (Phase 3D.2 Sub-batch 4E).
export function blockConflicts({ conflicts = [], blocks = [], outlook, now }) {
  const all = conflicts.map((conflict) => ({ ...conflict, eventIds: conflict.refs.map(conflictEventId) }))
  const span = ({ startAt, endAt }) => dayLabel.format(new Date(startAt)) + ', ' + timeSpan([Date.parse(startAt), Date.parse(endAt)])
  for (const { eventId, title, startAt, endAt, travel = [], releasable } of blocks) {
    if (Date.parse(endAt) <= now) continue
    const check = outlookCheck({ startAt, endAt }, outlook)
    const leg = check.state === 'conflict' ? null : travel.map((item) => ({ item, check: outlookCheck(item, outlook) }))
      .find(({ item, check: legCheck }) => legCheck.state === 'conflict' && Date.parse(item.endAt) > now)
    if (check.state !== 'conflict' && !leg) continue
    const overlaps = outlookMessage(leg?.check ?? check).replace('Overlaps', 'overlaps')
    all.push({
      code: 'outlook_busy', refs: [], date: toPlanningInput(startAt).slice(0, 10),
      eventIds: leg ? [eventId, EVENT_SOURCE.travel + ':' + leg.item.id] : [eventId],
      // A leg is named by the visit it leads to, which for travel an accepted block holds into a later booking is the booking.
      message: leg ? `Travel before ${leg.item.title || title} (${span(leg.item)}) ${overlaps}` : `${title} (${span({ startAt, endAt })}) ${overlaps}`,
      resolution: releasable ? `Return ${title} to Unscheduled Tasks to plan it again.` : `Ask your manager to move or reassign ${title}.`,
      action: releasable ? 'release' : 'manager', actionRef: eventId,
    })
  }
  const byEvent = new Map()
  for (const conflict of all) for (const id of conflict.eventIds) byEvent.set(id, [...byEvent.get(id) ?? [], conflict])
  return { all, byEvent }
}
