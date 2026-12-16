import { useEffect, useRef, useState } from 'react'
import { Tooltip } from '@fluentui/react-components'
import {
  ArrowCounterclockwise16Regular, CalendarCancel16Regular, CalendarLtr16Regular, CheckmarkCircle16Filled, CheckmarkCircle16Regular,
  Clock16Regular, LockClosed16Regular, VehicleCar16Regular,
} from '@fluentui/react-icons'
import { EVENT_SOURCE } from './calendarEvents.js'
import { PLANNING_ZONE } from './planning.js'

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

export default function CalendarEventCard({ event, data, viewType, officer, formatTime, formatAllDay }) {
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
  const timed = !event.allDay && viewType !== 'dayGridMonth'
  const minutes = (event.end - event.start) / 60_000
  const title = travel ? 'Travel · ' + data.durationMinutes + ' min' : event.title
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
    fullTime, officer, travel ? data.status : '',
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
      <span ref={card} className="planning-event" data-source={source} data-timed={timed}
        data-stacked={timed && minutes >= 45 && !travel} data-brief={timed && minutes < 15}>
        <span className="visually-hidden">{description}</span>
        <span className="planning-event-content" aria-hidden="true">
          <span className="planning-event-main">
            <StateIcon className="planning-event-icon" />
            <span className="planning-event-name">{title}</span>
            {split && <span className="planning-event-part">{data.segmentIndex}/{data.segmentCount}</span>}
            {data.carryOver && !progress && <ArrowCounterclockwise16Regular className="planning-event-icon" />}
          </span>
          {(compactTime || officer || split) && (
            <span className="planning-event-meta">
              {compactTime && <span>{compactTime}</span>}
              {split && <span>{data.durationMinutes} min</span>}
              {officer && <span>{officer}</span>}
            </span>
          )}
        </span>
      </span>
    </Tooltip>
  )
}

export function CalendarEventLegend() {
  return (
    <ul className="planning-event-legend" aria-label="Calendar event legend">
      {Object.entries(eventTypes).map(([source, { label, Icon }]) => (
        <li key={source} data-source={source}>
          <span className="planning-event-swatch"><Icon aria-hidden="true" /></span>{label}
        </li>
      ))}
    </ul>
  )
}
