import { toPlanningInput } from './planning.js'

export const EVENT_SOURCE = {
  outlook: 'outlook',
  duty: 'syncai-duty',
  accepted: 'accepted-duty',
  proposed: 'proposed-duty',
  exception: 'availability-exception',
  travel: 'field-visit-travel',
}

// FullCalendar consumes a shared shape. Instance IDs from Outlook keep recurring occurrences distinct.
export function calendarEventMap({ duties, outlook, outlookLabels, accepted = [], proposed = [], exceptions = [], fixedTravel = [] }) {
  const entries = new Map()

  function add(source, data, input) {
    const id = source + ':' + data.id
    if (entries.has(id)) return
    entries.set(id, {
      data, input: {
        id, ...input, display: 'block', interactive: true, editable: source === EVENT_SOURCE.proposed,
        backgroundColor: 'transparent', borderColor: 'transparent',
        startEditable: source === EVENT_SOURCE.proposed, durationEditable: false, extendedProps: { source },
      },
    })
  }

  for (const duty of duties) {
    add(EVENT_SOURCE.duty, duty, { title: duty.title, start: duty.startAt, end: duty.endAt, allDay: false })
  }
  for (const [source, entriesForSource] of [[EVENT_SOURCE.accepted, accepted], [EVENT_SOURCE.proposed, proposed]]) {
    for (const entry of entriesForSource) {
      add(source, entry, { title: entry.title, start: entry.startAt, end: entry.endAt, allDay: false })
      for (const travel of entry.travel ?? []) addTravel(travel, source === EVENT_SOURCE.accepted ? 'Accepted' : 'Proposed')
    }
  }
  for (const travel of fixedTravel) addTravel(travel, 'Protected')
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
      title: event.restricted ? outlookLabels.busy : event.subject || outlookLabels.untitled,
      start: boundary(event.start), end: boundary(event.end), allDay: event.allDay,
    })
  }
  return entries
}
