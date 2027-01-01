import { useEffect, useRef, useState } from 'react'
import { Button, Popover, PopoverSurface, Tooltip } from '@fluentui/react-components'
import {
  ArrowCounterclockwise16Regular, CalendarCancel16Regular, CalendarLtr16Regular, CheckmarkCircle16Filled, CheckmarkCircle16Regular,
  Clock16Regular, Dismiss20Regular, LockClosed16Regular, VehicleCar16Regular, Warning12Filled,
} from '@fluentui/react-icons'
import { EVENT_SOURCE, protectedOverlap } from './calendarEvents.js'
import { PLANNING_ZONE, toPlanningInput } from './planning.js'

const eventTypes = {
  [EVENT_SOURCE.accepted]: { label: 'Accepted', Icon: CheckmarkCircle16Regular },
  [EVENT_SOURCE.proposed]: { label: 'Proposed', Icon: Clock16Regular },
  [EVENT_SOURCE.outlook]: { label: 'Outlook', Icon: CalendarLtr16Regular },
  [EVENT_SOURCE.duty]: { label: 'Fixed appointment', Icon: LockClosed16Regular },
  [EVENT_SOURCE.travel]: { label: 'Travel', Icon: VehicleCar16Regular },
  [EVENT_SOURCE.exception]: { label: 'Availability exception', Icon: CalendarCancel16Regular },
}

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: PLANNING_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export default function CalendarEventCard({ event, data, viewType, officer, formatTime, formatAllDay, overlapping, conflicts = [] }) {
  const card = useRef(null)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const source = event.extendedProps.source
  const { label, Icon } = eventTypes[source]
  const progress = source === EVENT_SOURCE.accepted ? data.progress : data.blockProgress
  const completed = progress && progress.completedMinutes === progress.plannedMinutes
  const StateIcon = completed ? CheckmarkCircle16Filled : progress ? ArrowCounterclockwise16Regular : Icon
  const stateLabel = completed ? 'Completed block' : progress ? 'Unfinished block' : label
  const travel = source === EVENT_SOURCE.travel
  const split = data.segmentCount > 1
  const timed = !event.allDay && viewType.startsWith('timeGrid')
  const short = timed && event.end - event.start <= 15 * 60_000
  const title = travel ? 'Travel · ' + data.durationMinutes + ' min' : event.title
  // In the Team Calendar (an officer is given) the card names its officer on the time line, wherever that line shows, as
  // before Sub-batch 4B. The location, or else the category, follows as secondary detail where the card has room.
  const secondary = data.location || data.category
  const compactTime = !event.allDay && event.start && event.end
    ? clock.format(event.start) + '–' + clock.format(event.end) : ''
  const fullTime = event.start && event.end
    ? event.allDay ? formatAllDay(event) : formatTime(event.start) + ' to ' + formatTime(event.end)
    : event.start ? formatTime(event.start) : ''
  const description = [
    stateLabel + ': ' + event.title,
    progress ? progress.completedMinutes + ' of ' + progress.plannedMinutes + ' min confirmed' : '',
    data.carryOver ? 'Carry-over' : '',
    split ? 'Part ' + data.segmentIndex + ' of ' + data.segmentCount + ', ' + data.durationMinutes + ' min' : '',
    fullTime, officer, data.category, data.location, travel ? data.status : '',
    // Phase 3D.2 Sub-batch 4B: a named conflict is read out with the block; the card itself shows a small marker.
    conflicts.length ? 'Conflict: ' + conflicts.map(({ message }) => message).join(' ') : '',
  ].filter(Boolean).join(' · ')

  useEffect(() => {
    // FullCalendar owns the focusable event button. Keep a single tab stop.
    const button = card.current?.closest('[role="button"]')
    if (!button) return
    const onFocus = () => { if (button.matches(':focus-visible')) setTooltipOpen(true) }
    const onBlur = () => setTooltipOpen(false)
    const onKey = (event) => { if (event.key === 'Escape') setTooltipOpen(false) }
    button.addEventListener('focus', onFocus)
    button.addEventListener('blur', onBlur)
    button.addEventListener('keydown', onKey)
    return () => {
      button.removeEventListener('focus', onFocus)
      button.removeEventListener('blur', onBlur)
      button.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <Tooltip content={description} relationship="inaccessible" visible={tooltipOpen}
      onVisibleChange={(_, { visible }) => setTooltipOpen(visible)} positioning="above">
      <span ref={card} className="planning-event" data-source={source} data-timed={timed} data-short={short} data-overlapping={overlapping}
        data-conflict={conflicts.length > 0 || undefined} data-recorded={(travel && data.status === 'Recorded') || undefined}>
        <span className="visually-hidden">{description}</span>
        <span className="planning-event-content" aria-hidden="true">
          <span className="planning-event-main">
            <StateIcon className="planning-event-icon" />
            <span className="planning-event-name">{title}</span>
            {conflicts.length > 0 && <Warning12Filled className="planning-event-conflict" />}
            {split && <span className="planning-event-part">{data.segmentIndex}/{data.segmentCount}</span>}
            {data.carryOver && !progress && <ArrowCounterclockwise16Regular className="planning-event-icon" />}
          </span>
          {(compactTime || officer || secondary || split) && (
            <span className="planning-event-meta">
              {compactTime && <span>{compactTime}</span>}
              {officer && <span className="planning-event-officer">{officer}</span>}
              {split && <span>{data.durationMinutes} min</span>}
              {secondary && <span className="planning-event-secondary">{secondary}</span>}
            </span>
          )}
        </span>
      </span>
    </Tooltip>
  )
}

const outlookStatuses = { busy: 'Busy', tentative: 'Tentative', oof: 'Away', free: 'Free', workingElsewhere: 'Working elsewhere', unknown: 'Availability unknown' }

function overflowStatus(source, data) {
  const progress = source === EVENT_SOURCE.accepted ? data.progress : data.blockProgress
  if (progress) return progress.completedMinutes === progress.plannedMinutes ? 'Completed' : 'Unfinished'
  if (source === EVENT_SOURCE.outlook) return 'Outlook · ' + (outlookStatuses[data.showAs] ?? 'Availability unknown')
  if (source === EVENT_SOURCE.travel) return data.status + ' travel'
  if (source === EVENT_SOURCE.duty) return 'Protected appointment'
  if (source === EVENT_SOURCE.exception) return data.kind === 'hours' ? 'Working hours override' : 'Unavailable'
  return eventTypes[source].label
}

export function CalendarOverlapPopover({ anchor, date, timed, entries, allEntries, mine, onClose, onSelect, formatTime, formatAllDay, formatDate }) {
  if (!entries.length) return null
  return (
    <Popover open positioning={{ target: anchor?.querySelector('.planning-more-label') ?? anchor, position: 'below', align: 'end' }} closeOnScroll
      onOpenChange={(_, data) => { if (!data.open) onClose() }}>
      <PopoverSurface className="planning-overlap-popover" aria-label={'Events on ' + formatDate(date)}>
        <div className="planning-overlap-header">
          <div><h3>{formatDate(date)}</h3><span>{entries.length} {timed ? 'overlapping events' : 'events'}</span></div>
          <Button appearance="subtle" size="small" icon={<Dismiss20Regular />} aria-label="Close event list" onClick={onClose} />
        </div>
        <ul className="planning-overlap-list">
          {entries.map((entry) => {
            const { input, data } = entry
            const source = input.extendedProps.source
            const { Icon } = eventTypes[source]
            const start = new Date(input.start)
            const end = new Date(input.end)
            const timing = input.allDay ? formatAllDay({ start, end })
              : toPlanningInput(start).slice(0, 10) === toPlanningInput(end).slice(0, 10)
                ? clock.format(start) + '–' + clock.format(end) + ' SGT'
                : formatTime(start) + ' – ' + formatTime(end)
            const conflict = protectedOverlap(entry, allEntries, mine)
            return (
              <li key={input.id}>
                <button type="button" className="planning-event planning-overlap-row" data-source={source}
                  onClick={() => onSelect(input.id)}>
                  <span className="planning-overlap-title"><Icon aria-hidden="true" /><strong>{input.title}</strong></span>
                  <span className="planning-overlap-meta"><span>{timing}</span><span>{overflowStatus(source, data)}</span></span>
                  {(!mine && data.officerName) && <span className="planning-overlap-meta">{data.officerName}</span>}
                  {conflict && <span className="planning-overlap-conflict">Overlaps protected time</span>}
                </button>
              </li>
            )
          })}
        </ul>
      </PopoverSurface>
    </Popover>
  )
}

export function CalendarEventLegend() {
  return (
    <details className="planning-legend-details">
      <summary>Event colours</summary>
      <ul className="planning-event-legend" aria-label="Calendar event legend">
        {Object.entries(eventTypes).map(([source, { label, Icon }]) => (
          <li key={source} data-source={source}>
            <span className="planning-event-swatch"><Icon aria-hidden="true" /></span>{label}
          </li>
        ))}
      </ul>
    </details>
  )
}
