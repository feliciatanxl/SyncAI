import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import monarchPlugin from '@fullcalendar/react/themes/monarch'
import '@fullcalendar/react/skeleton.css'
import '@fullcalendar/react/themes/monarch/theme.css'
import {
  Button, MessageBar, MessageBarBody, Spinner,
} from '@fluentui/react-components'
import { Add20Regular, CalendarLtr24Regular, CalendarPlay20Regular, Settings20Regular, TaskListLtr20Regular } from '@fluentui/react-icons'
import GraphErrorBar from '../../components/GraphErrorBar.jsx'
import PageHeader from '../../components/PageHeader.jsx'
import { apiRequest } from '../../lib/api.js'
import { useLocale, useT } from '../../lib/i18n.js'
import { useNow } from '../../lib/time.js'
import AssignDutyDialog from './AssignDutyDialog.jsx'
import AvailabilityExceptionsDialog from './AvailabilityExceptionsDialog.jsx'
import CalendarEventCard, { CalendarEventLegend } from './CalendarEventCard.jsx'
import CalendarToolbar from './CalendarToolbar.jsx'
import DutyDetails from './DutyDetails.jsx'
import DutyProgressDialog from './DutyProgress.jsx'
import OutlookEventDetails from './OutlookEventDetails.jsx'
import ProposalTimeDialog from './ProposalTimeDialog.jsx'
import SchedulePreferencesDialog from './SchedulePreferencesDialog.jsx'
import ScheduleDraftDialog, { ProposedDutyDialog, TravelDetailsDialog } from './ScheduleDraftDialog.jsx'
import { scheduleError, scheduleRequest } from './scheduleApi.js'
import UnscheduledTasks from './UnscheduledTasks.jsx'
import { calendarEventMap, EVENT_SOURCE } from './calendarEvents.js'
import { DEFAULT_PLANNING_VIEW, PLANNING_ZONE, toPlanningInput, visibleDuties, WORKING_WEEK_VIEW } from './planning.js'
import useOutlookEvents from './useOutlookEvents.js'
import './planning.css'

const PLUGINS = [monarchPlugin, dayGridPlugin, timeGridPlugin, interactionPlugin]
const VIEW_OPTIONS = {
  [DEFAULT_PLANNING_VIEW]: { displayEventEnd: false, navLinks: true, navLinkDayClick: 'timeGridDay' },
  [WORKING_WEEK_VIEW]: { type: DEFAULT_PLANNING_VIEW, weekends: false },
}
const isWeekView = (view) => view === DEFAULT_PLANNING_VIEW || view === WORKING_WEEK_VIEW
const isWeekend = (day) => day === 0 || day === 6
const dayTone = ({ isToday, dow }) => isToday ? 'planning-lane-today' : isWeekend(dow) ? 'planning-lane-weekend' : ''
const EMPTY = { assignments: [], officers: [], categories: [], priorityFactors: [] }
const SIDEBAR_QUERY = '(min-width: 70rem)'
const hasSidebarSpace = () => window.matchMedia(SIDEBAR_QUERY).matches
function subscribeSidebarSpace(onChange) {
  const media = window.matchMedia(SIDEBAR_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function hourWindow(events) {
  let start = 8
  let end = 18
  for (const { start: startsAt, end: endsAt, allDay } of events) {
    if (allDay) continue
    const [startDay, startTime] = toPlanningInput(startsAt).split('T')
    const [endDay, endTime] = toPlanningInput(endsAt).split('T')
    start = Math.min(start, startDay === endDay ? Number(startTime.slice(0, 2)) : 0)
    const endHour = Number(endTime.slice(0, 2)) + Number(endTime.slice(3) !== '00' || Date.parse(endsAt) % 60_000 !== 0)
    end = Math.max(end, startDay === endDay ? endHour : 24)
  }
  return [start, end].map((hour) => String(hour).padStart(2, '0') + ':00')
}

export default function TeamCalendar({ me, getToken }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const manager = me.role === 'manager'
  const calendar = useRef(null)
  const tasksButton = useRef(null)
  const wide = useSyncExternalStore(subscribeSidebarSpace, hasSidebarSpace, () => false)
  const [{ mine, scopeRevision }, setScope] = useState({ mine: true, scopeRevision: 0 })
  const [period, setPeriod] = useState(null)
  const [selectedOfficers, setSelectedOfficers] = useState([])
  const [category, setCategory] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [edit, setEdit] = useState(null)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [exceptionsOpen, setExceptionsOpen] = useState(false)
  const [draftOpen, setDraftOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [draftLoadError, setDraftLoadError] = useState('')
  const [scheduleDetails, setScheduleDetails] = useState(null)
  const [progressTarget, setProgressTarget] = useState(null)
  const [travelDetails, setTravelDetails] = useState(null)
  const [proposalEdit, setProposalEdit] = useState(null)
  const [undo, setUndo] = useState(null)
  const [proposalError, setProposalError] = useState('')
  const editingProposal = useRef(false)
  const [details, setDetails] = useState(null)
  const [outlookDetails, setOutlookDetails] = useState(null)
  const [notice, setNotice] = useState('')
  const [backlogPreference, setBacklogPreference] = useState(null)
  const [allHours, setAllHours] = useState(false)
  const formatter = useMemo(() => new Intl.DateTimeFormat(locale, {
    timeZone: PLANNING_ZONE, dateStyle: 'medium', timeStyle: 'short',
  }), [locale])
  const weekFormatter = useMemo(() => new Intl.DateTimeFormat(locale, {
    timeZone: PLANNING_ZONE, month: 'short', day: 'numeric', year: 'numeric',
  }), [locale])
  const weekdays = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: PLANNING_ZONE, weekday: 'short' }), [locale])
  const days = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: PLANNING_ZONE, day: 'numeric' }), [locale])
  const deadlineFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: PLANNING_ZONE, month: 'short', day: 'numeric' }), [locale])
  const formatTime = (value) => formatter.format(new Date(value)) + ' SGT'
  const allDayFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium' }), [locale])
  const formatAllDay = ({ start, end }) => allDayFormatter.formatRange(start, new Date(+end - 1))
  const outlook = useOutlookEvents(mine && me.status === 'active', period, scopeRevision)

  useEffect(() => {
    const controller = new AbortController()
    scheduleRequest({ getToken, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) setDraft(result.draft ?? null) },
      (error) => { if (!controller.signal.aborted) setDraftLoadError(scheduleError(error)) },
    )
    return () => controller.abort()
  }, [getToken])

  const datesSet = useCallback(({ start, end, view: current }) => {
    const range = { start: start.toISOString(), end: end.toISOString() }
    const query = new URLSearchParams(range).toString()
    const title = isWeekView(current.type) ? weekFormatter.formatRange(start, new Date(+end - 1)) : current.title
    setPeriod((previous) => previous?.query === query && previous.title === title && previous.view === current.type
      ? previous : { ...range, query, title, view: current.type, revision: (previous?.revision ?? 0) + 1 })
  }, [weekFormatter])
  const query = period?.query
  const view = period?.view ?? DEFAULT_PLANNING_VIEW
  useEffect(() => {
    if (!query) return undefined
    const controller = new AbortController()
    apiRequest('/planning/calendar?' + query, { getToken, signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ query, refresh, data }) },
      (error) => {
        if (!controller.signal.aborted) setResult({ query, refresh, error: error.message, status: error.status })
      },
    )
    return () => controller.abort()
  }, [query, refresh, getToken])

  const current = result?.query === query && result?.refresh === refresh ? result : null
  const loading = !current
  const { assignments } = current?.data ?? EMPTY
  const { officers, categories, priorityFactors } = current?.data ?? (loading ? result?.data : null) ?? EMPTY
  const eligible = manager ? officers.filter(({ id }) => id !== me.id) : []
  const selections = selectedOfficers.filter((id) => officers.some((officer) => officer.id === id))
  const visibility = { mine, userId: me.id, officers: selections, category }
  const shown = visibleDuties(assignments, visibility)
  const fixed = [...shown.filter(({ status }) => status === 'protected'),
    ...(mine ? (current?.data?.fixedHistory ?? []).filter((item) => !category || item.category === category) : [])]
  const proposedIds = new Set(mine ? draft?.entries.map(({ assignmentId }) => assignmentId) : [])
  const incomplete = new Map(mine ? draft?.summary.unscheduled
    .filter(({ incomplete }) => incomplete).map(({ id, unscheduledMinutes }) => [id, unscheduledMinutes]) : [])
  const isBacklog = ({ id, status }) => status === 'review' || (status === 'unscheduled' && (!proposedIds.has(id) || incomplete.has(id)))
  const backlog = shown.filter(isBacklog).map((duty) => ({ ...duty, missingEffort: incomplete.get(duty.id) }))
  const previousBacklog = loading && result?.data
    ? visibleDuties(result.data.assignments, visibility).filter(isBacklog).length : 0
  const taskCount = loading ? previousBacklog : backlog.length
  const backlogOpen = backlogPreference ?? (wide && taskCount > 0)
  const canAssign = eligible.length > 0
  const hasTeam = me.teams?.some(({ kind }) => kind === me.role)
  const accessDenied = current?.status === 401 || current?.status === 403
  const assignmentHint = loading ? 'Loading the team roster…'
    : accessDenied ? 'Your account does not have access to duty assignments.'
      : current?.error ? 'Reload the calendar to check which officers can be assigned.'
        : hasTeam === false ? 'Ask an administrator to assign you a team to manage.' : 'No active officers are available on the teams you manage.'
  const visibleIds = new Set(shown.map(({ id }) => id))
  const accepted = mine ? (current?.data?.accepted ?? []).filter(({ assignmentId, progress }) =>
    visibleIds.has(assignmentId) || (progress && !category)) : []
  const dutyById = new Map(shown.map((duty) => [duty.id, duty]))
  const proposed = mine ? (draft?.entries ?? []).filter(({ assignmentId }) => !category || visibleIds.has(assignmentId)) : []
  const fixedTravel = mine ? (draft?.summary.fixedTravel ?? []).filter(({ destinationId }) => !category || visibleIds.has(destinationId)) : []
  const eventMap = calendarEventMap({ duties: fixed, accepted, proposed, fixedTravel, exceptions: mine ? current?.data?.exceptions ?? [] : [],
    outlook: mine ? outlook.events ?? [] : [], outlookLabels: {
    busy: t('cal.show.busy'), untitled: t('cal.untitled'),
  } })
  const events = [...eventMap.values()].map(({ input }) => input)
  const [startHour, endHour] = hourWindow(events)
  const needsAllHours = startHour === '00:00' && endHour === '24:00'
  const fullDay = allHours || needsAllHours
  const outlookStatus = {
    hidden: 'Outlook · My Calendar only', loading: 'Loading Outlook', disconnected: 'Outlook not connected',
    error: 'Outlook availability unknown', ready: outlook.truncated ? 'Outlook incomplete' : 'Outlook loaded',
  }[outlook.phase]
  const showConnect = mine && outlook.phase === 'disconnected' && !outlook.error
  const outlookComplete = !mine || (outlook.phase === 'ready' && !outlook.truncated)
  const emptyMessage = !current?.data || events.length || !outlookComplete ? ''
    : !mine && hasTeam === false ? (manager ? 'You don’t manage a team yet.' : 'You haven’t been assigned to a team.')
      : category || (!mine && selections.length) ? 'No events match this view.' : 'No events in this period.'

  function closeBacklog() {
    setBacklogPreference(false)
    if (wide) tasksButton.current?.focus()
  }

  async function changeProposal(entry, startAt, remember = true) {
    if (!draft || editingProposal.current) throw new Error('Wait for the current draft change to finish.')
    editingProposal.current = true
    setProposalError('')
    try {
      const result = await scheduleRequest({
        id: draft.id, assignmentId: entry.assignmentId, getToken, method: 'PUT',
        body: { startAt, revision: draft.revision, segmentIndex: entry.segmentIndex ?? 1 },
      })
      setDraft(result.draft)
      setUndo(remember ? entry : null)
      setNotice(startAt ? 'Draft updated.' : entry.segmentCount > 1 ? 'Segment removed from the draft.' : 'Duty returned to the backlog.')
    } finally {
      editingProposal.current = false
    }
  }

  async function confirmProgress(completedMinutes) {
    const { assignmentId, entryId, assignmentRevision } = progressTarget
    await apiRequest('/planning/assignments/' + assignmentId + '/progress', {
      getToken, method: 'PUT', body: { entryId, assignmentRevision, completedMinutes },
    })
    setProgressTarget(null)
    setUndo(null)
    setNotice('Actual progress recorded.')
    setRefresh((value) => value + 1)
  }

  function recommendationApproved() {
    setDetails(null)
    setScheduleDetails(null)
    setUndo(null)
    setNotice('Recommendation approved. Regenerate any open draft before accepting it.')
    setRefresh((value) => value + 1)
  }

  function selectScope(nextMine) {
    setScope((old) => old.mine === nextMine ? old : { mine: nextMine, scopeRevision: old.scopeRevision + 1 })
  }

  function openAssignment(start = null) {
    if (!canAssign) return
    setNotice('')
    const selected = selections.length === 1 && eligible.some(({ id }) => id === selections[0]) ? selections[0] : ''
    setEdit({ officerId: selected || (eligible.length === 1 ? eligible[0].id : ''), start })
  }

  async function save(duty, input) {
    await apiRequest('/planning/assignments' + (duty ? '/' + duty.id : ''), {
      getToken,
      method: duty ? 'PATCH' : 'POST',
      body: duty ? { ...input, revision: duty.revision } : input,
    })
    setEdit(null)
    setRefresh((value) => value + 1)
    setNotice(duty ? 'Duty assignment updated.' : input.type === 'fixed'
      ? 'Protected duty assigned.' : 'Duty assigned to the officer’s Unscheduled Tasks.')
  }

  async function cancel(duty) {
    await apiRequest('/planning/assignments/' + duty.id, {
      getToken, method: 'PATCH', body: { revision: duty.revision, cancel: true },
    })
    setDetails(null)
    setRefresh((value) => value + 1)
    setNotice('Duty assignment cancelled.')
  }

  return (
    <div className="planning-page">
      <PageHeader
        icon={<CalendarLtr24Regular />}
        title={locale === 'en-SG' ? 'My Plan' : t('nav.plan')}
        description="Your schedule and operational duties."
      >
        {mine && (
          <Button appearance="primary" className="planning-primary-action" icon={<CalendarPlay20Regular />} onClick={() => setDraftOpen(true)}>
            {draft ? 'Review schedule draft' : 'Generate schedule'}
          </Button>
        )}
        <Button appearance="secondary" icon={<Settings20Regular />} onClick={() => setPreferencesOpen(true)}>
          Schedule preferences
        </Button>
        <Button ref={tasksButton} icon={<TaskListLtr20Regular />} appearance="secondary"
          aria-label={'Unscheduled Tasks, ' + taskCount} aria-expanded={backlogOpen} aria-controls="planning-backlog"
          aria-haspopup={wide ? undefined : 'dialog'} onClick={() => setBacklogPreference(!backlogOpen)}>
          <span><span className="planning-task-prefix">Unscheduled </span>Tasks</span>
          <span className="planning-task-count" aria-hidden="true">{taskCount}</span>
        </Button>
        {manager && (
          <Button appearance="secondary" icon={<Add20Regular />} onClick={() => openAssignment()}
            disabledFocusable={!canAssign} aria-describedby={canAssign ? undefined : 'planning-assignment-hint'}>
            Assign duty
          </Button>
        )}
      </PageHeader>
      {manager && !canAssign && <p id="planning-assignment-hint" className="planning-assignment-hint">{assignmentHint}</p>}

      {(notice || proposalError || draftLoadError || current?.error || outlook.error || outlook.truncated || showConnect) && (
        <div className="planning-messages">
          {notice && <MessageBar intent="success"><MessageBarBody>{notice}{undo && mine && (
            <Button size="small" appearance="subtle" onClick={() => changeProposal(undo, undo.startAt ?? null, false)
              .catch((error) => setProposalError(scheduleError(error)))}>Undo draft change</Button>
          )}</MessageBarBody></MessageBar>}
          {proposalError && <MessageBar intent="error"><MessageBarBody>{proposalError}</MessageBarBody></MessageBar>}
          {draftLoadError && <MessageBar intent="error"><MessageBarBody>Couldn’t load the saved draft. {draftLoadError}</MessageBarBody></MessageBar>}
          {outlook.error && <GraphErrorBar error={outlook.error} />}
          {outlook.truncated && <MessageBar intent="warning"><MessageBarBody>Outlook data is incomplete for this period. Availability is unknown.</MessageBarBody></MessageBar>}
          {showConnect && (
            <div className="planning-connect">
              <span>Connect Outlook to check availability and see meetings in your calendar.</span>
              <Button size="small" appearance="subtle" onClick={() => outlook.refresh(true)}>Connect Outlook</Button>
            </div>
          )}
          {current?.error && (
            <MessageBar intent={accessDenied ? 'warning' : 'error'}>
              <MessageBarBody>
                <strong>{accessDenied ? 'Calendar access restricted.' : 'Couldn’t load duties.'}</strong> {current.error}{' '}
                <Button size="small" onClick={() => setRefresh((value) => value + 1)}>{t('app.retry')}</Button>
              </MessageBarBody>
            </MessageBar>
          )}
        </div>
      )}

      <div className="planning-layout" data-sidebar-open={wide && backlogOpen}>
        <section className="planning-calendar" aria-labelledby="planning-calendar-period" aria-busy={loading}>
          <CalendarToolbar calendar={calendar} period={period} mine={mine} onScope={selectScope}
            filters={{ officers, selections, onOfficers: setSelectedOfficers, categories, category, onCategory: setCategory }}
            hours={{ fullDay, required: needsAllHours, toggle: () => setAllHours((show) => !show) }}
            outlook={outlook} outlookStatus={outlookStatus} />
          <div className="planning-calendar-grid" data-view={view}>
            <FullCalendar
              ref={calendar}
              plugins={PLUGINS}
              timeZone={PLANNING_ZONE}
              initialView={DEFAULT_PLANNING_VIEW}
              headerToolbar={false}
              firstDay={1}
              editable={false}
              height="auto"
              allDaySlot={events.some((event) => event.allDay)}
              slotDuration="00:30"
              slotMinHeight={28}
              slotHeaderInterval="01:00"
              slotHeaderFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
              slotHeaderInnerClass="planning-slot-time"
              slotMinTime={fullDay ? '00:00' : startHour}
              slotMaxTime={fullDay ? '24:00' : endHour}
              eventMinHeight={1}
              slotEventOverlap={false}
              eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
              views={VIEW_OPTIONS}
              nowIndicator
              nowIndicatorSnap={false}
              dayMaxEvents={3}
              dayLaneClass={dayTone}
              dayCellClass={dayTone}
              dayHeaderContent={({ date, dow, isToday, view: calendarView, text }) => calendarView.type === 'dayGridMonth' ? text : (
                <span className="planning-day" data-today={isToday} data-weekend={isWeekend(dow)}>
                  <span>{weekdays.format(date)}</span><strong>{days.format(date)}</strong>
                </span>
              )}
              datesSet={datesSet}
              dateClick={({ date }) => openAssignment(date)}
              events={events}
              eventDrop={({ event, revert }) => {
                const entry = eventMap.get(event.id)
                const requestedStart = event.start?.toISOString()
                revert()
                if (!entry || event.extendedProps.source !== EVENT_SOURCE.proposed || !requestedStart) return
                void changeProposal(entry.data, requestedStart)
                  .catch((conflict) => setProposalEdit({ entry: entry.data, requestedStart, conflict }))
              }}
              eventClick={({ event }) => {
                const entry = eventMap.get(event.id)
                if (!entry) return
                if (event.extendedProps.source === EVENT_SOURCE.outlook) setOutlookDetails(entry)
                else if (event.extendedProps.source === EVENT_SOURCE.exception) setExceptionsOpen(true)
                else if (event.extendedProps.source === EVENT_SOURCE.travel) setTravelDetails(entry.data)
                else if (event.extendedProps.source === EVENT_SOURCE.proposed || event.extendedProps.source === EVENT_SOURCE.accepted) {
                  const accepted = event.extendedProps.source === EVENT_SOURCE.accepted
                  const scheduledEffort = accepted ? entry.data.requiredMinutes : draft?.entries
                    .filter(({ assignmentId }) => assignmentId === entry.data.assignmentId)
                    .reduce((sum, { durationMinutes }) => sum + durationMinutes, 0)
                  const parent = dutyById.get(entry.data.assignmentId)
                  setScheduleDetails({ ...entry.data, accepted, scheduledEffort,
                    dutyProgress: parent?.progress, progressHistory: parent?.progressHistory, linkedCase: parent?.linkedCase })
                }
                else setDetails(entry.data)
              }}
              eventContent={({ event, view: eventView }) => {
                const entry = eventMap.get(event.id)
                if (!entry) return null
                return (
                  <CalendarEventCard event={event} data={entry.data} viewType={eventView.type}
                    officer={mine ? null : entry.data.officerName} formatTime={formatTime} formatAllDay={formatAllDay} />
                )
              }}
            />
          </div>
          <div className="planning-calendar-footer">
            {loading ? <Spinner size="tiny" label="Loading duties" /> : emptyMessage && <span role="status">{emptyMessage}</span>}
            <CalendarEventLegend />
            <span className="planning-zone-caption" title="Singapore time">SGT</span>
          </div>
        </section>

        <UnscheduledTasks wide={wide} open={backlogOpen} onClose={closeBacklog} tasks={backlog}
          loading={loading} error={current?.error} accessDenied={accessDenied} filtered={Boolean(category || (!mine && selections.length))}
          mine={mine} priorityFactors={priorityFactors} now={now}
          deadlineLabel={(date) => deadlineFormatter.format(new Date(date))}
          viewDuty={(duty) => { if (!wide) closeBacklog(); setDetails(duty) }} />
      </div>
      {mine && outlookDetails && (
        <OutlookEventDetails event={outlookDetails.data} title={outlookDetails.input.title} formatTime={formatTime}
          formatAllDay={formatAllDay}
          onClose={() => setOutlookDetails(null)} />
      )}
      {details && (
        <DutyDetails duty={details} priorityFactors={priorityFactors} formatTime={formatTime}
          advice={!details.cancelledAt && (details.officerId === me.id || details.canManage)
            ? { getToken, onApproved: recommendationApproved } : undefined}
          onClose={() => setDetails(null)} onCancel={cancel}
          onPlace={mine && draft && details.status === 'unscheduled' && isBacklog(details) ? () => {
            const omitted = draft.omittedSegments?.filter(({ assignmentId }) => assignmentId === details.id)
              .sort((a, b) => a.segmentIndex - b.segmentIndex)[0]
            setProposalEdit(omitted
              ? { entry: { ...omitted, startAt: null }, requestedStart: omitted.startAt }
              : { entry: { ...details, assignmentId: details.id,
                durationMinutes: details.progress?.unscheduledMinutes ?? details.durationMinutes } })
            setDetails(null)
          } : undefined}
          onRecord={mine && details.progressRevision && !details.blockProgress && details.progress?.remainingMinutes > 0 ? () => {
            setProgressTarget({ assignmentId: details.id, assignmentRevision: details.progressRevision,
              title: details.title, maximum: details.progress.remainingMinutes, reviewRequired: true })
            setDetails(null)
          } : undefined}
          onEdit={(duty) => { setDetails(null); setEdit({ duty }); setNotice('') }} />
      )}
      {draftOpen && (
        <ScheduleDraftDialog draft={draft} now={now} getToken={getToken} onClose={() => setDraftOpen(false)}
          onGenerated={(next) => {
            setDraft(next)
            setUndo(null)
            setDraftLoadError('')
            setNotice('')
            setDraftOpen(next.summary.outlookStatus === 'unknown')
            calendar.current?.getApi().changeView(next.mode === 'week' ? DEFAULT_PLANNING_VIEW : 'timeGridDay', next.date)
          }}
          onResolved={(action) => {
            setDraft(null)
            setUndo(null)
            setDraftOpen(false)
            setNotice(action === 'accept' ? 'Schedule accepted.' : 'Draft discarded.')
            if (action === 'accept') setRefresh((value) => value + 1)
          }} />
      )}
      {mine && scheduleDetails && (
        <ProposedDutyDialog entry={scheduleDetails} formatTime={formatTime} priorityFactors={priorityFactors}
          advice={dutyById.has(scheduleDetails.assignmentId) ? { getToken, onApproved: recommendationApproved } : undefined}
          onEdit={() => { setProposalEdit({ entry: scheduleDetails }); setScheduleDetails(null) }}
          onRecord={scheduleDetails.accepted && !scheduleDetails.progress && scheduleDetails.dutyProgress?.remainingMinutes > 0 ? () => {
            setProgressTarget({ assignmentId: scheduleDetails.assignmentId, entryId: scheduleDetails.id, title: scheduleDetails.title,
              maximum: Math.min(scheduleDetails.durationMinutes, scheduleDetails.dutyProgress.remainingMinutes),
              reviewRequired: scheduleDetails.fieldVisit })
            setScheduleDetails(null)
          } : undefined}
          onClose={() => setScheduleDetails(null)} />
      )}
      {progressTarget && <DutyProgressDialog {...progressTarget} onSave={confirmProgress} onClose={() => setProgressTarget(null)} />}
      {mine && travelDetails && <TravelDetailsDialog entry={travelDetails} formatTime={formatTime}
        onClose={() => setTravelDetails(null)} />}
      {preferencesOpen && (
        <SchedulePreferencesDialog getToken={getToken} onClose={() => setPreferencesOpen(false)}
          onManageExceptions={() => { setPreferencesOpen(false); setExceptionsOpen(true) }} onSaved={() => {
          setPreferencesOpen(false)
          setNotice('Schedule preferences saved.')
        }} />
      )}
      {exceptionsOpen && <AvailabilityExceptionsDialog getToken={getToken} formatTime={formatTime}
        onClose={() => setExceptionsOpen(false)} onChanged={() => setRefresh((value) => value + 1)} />}
      {mine && draft && proposalEdit && <ProposalTimeDialog {...proposalEdit} draftDate={draft.date}
        formatTime={formatTime} onClose={() => setProposalEdit(null)}
        onSave={(startAt) => changeProposal(proposalEdit.entry, startAt)} />}
      {edit && (
        <AssignDutyDialog options={edit} officers={edit.duty ? eligible.filter(({ teamId }) => teamId === edit.duty.teamId) : eligible}
          categories={categories} priorityFactors={priorityFactors} getToken={getToken}
          onClose={() => setEdit(null)} onSave={save} />
      )}
    </div>
  )
}

