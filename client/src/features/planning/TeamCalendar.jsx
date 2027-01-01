import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import listPlugin from '@fullcalendar/react/list'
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
import AddTaskDialog from './AddTaskDialog.jsx'
import AssignDutyDialog from './AssignDutyDialog.jsx'
import AvailabilityExceptionsDialog from './AvailabilityExceptionsDialog.jsx'
import CalendarEventCard, { CalendarEventLegend, CalendarOverlapPopover } from './CalendarEventCard.jsx'
import CalendarToolbar from './CalendarToolbar.jsx'
import { DayLoad } from './DailyWorkload.jsx'
import DutyDetails from './DutyDetails.jsx'
import DutyProgressDialog from './DutyProgress.jsx'
import OutlookEventDetails from './OutlookEventDetails.jsx'
import ProposalTimeDialog from './ProposalTimeDialog.jsx'
import SchedulePreferencesDialog from './SchedulePreferencesDialog.jsx'
import ScheduleDraftDialog, { ProposedDutyDialog, TravelDetailsDialog } from './ScheduleDraftDialog.jsx'
import { scheduleError, scheduleRequest } from './scheduleApi.js'
import UnscheduledTasks from './UnscheduledTasks.jsx'
import { blockConflicts, calendarEventMap, conflictEventId, EVENT_SOURCE, fixedTravelShown, outlookCheck, outlookMessage, overlappingEventIds, ownCommitments,
  overflowEventIds } from './calendarEvents.js'
import { ConflictSummary } from './PlanningConflicts.jsx'
import { countEventsOnHiddenDays, DEFAULT_PLANNING_VIEW, PLANNING_ZONE, toPlanningInput, visibleDuties,
  visibleWeekBounds, WORKING_WEEK_VIEW, workWeekHiddenDays } from './planning.js'
import useOutlookEvents from './useOutlookEvents.js'
import './planning.css'

const PLUGINS = [monarchPlugin, dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]
// Keep the former Comfortable scale; old saved density preferences are ignored.
const SLOT_MIN_HEIGHT = 44
const VIEW_OPTIONS = {
  [DEFAULT_PLANNING_VIEW]: { displayEventEnd: false, navLinks: true, navLinkDayClick: 'timeGridDay', eventMaxStack: 1 },
  timeGridDay: { eventMaxStack: 2 },
}
const OUTLOOK_STATUSES = ['busy', 'tentative', 'oof', 'free', 'workingElsewhere', 'unknown']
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

export default function TeamCalendar({ me, getToken, deepLink }) {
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
  // Phase 5A (A001): the officer's own task being added or edited ({ task } to edit one).
  const [taskEdit, setTaskEdit] = useState(null)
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
  const openedImportLink = useRef(false)
  const [outlookDetails, setOutlookDetails] = useState(null)
  const [overlapList, setOverlapList] = useState(null)
  const [notice, setNotice] = useState('')
  const [backlogPreference, setBacklogPreference] = useState(false)
  const [workingPreferences, setWorkingPreferences] = useState(null)
  const [preferencesError, setPreferencesError] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [focusBacklog, setFocusBacklog] = useState(false)
  const [allHours, setAllHours] = useState(false)
  const [initialView] = useState(() => window.matchMedia('(max-width: 40rem)').matches ? 'timeGridDay' : WORKING_WEEK_VIEW)
  const hiddenDays = useMemo(() => workWeekHiddenDays(workingPreferences), [workingPreferences])
  const viewOptions = useMemo(() => ({
    ...VIEW_OPTIONS,
    [WORKING_WEEK_VIEW]: { type: DEFAULT_PLANNING_VIEW, hiddenDays },
  }), [hiddenDays])
  const sidebar = wide && !focusMode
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
    apiRequest('/planning/preferences', { getToken, signal: controller.signal }).then(
      (preferences) => { if (!controller.signal.aborted) { setWorkingPreferences(preferences); setPreferencesError(false) } },
      () => { if (!controller.signal.aborted) setPreferencesError(true) },
    )
    return () => controller.abort()
  }, [getToken])

  useEffect(() => {
    const controller = new AbortController()
    scheduleRequest({ getToken, signal: controller.signal }).then(
      (result) => { if (!controller.signal.aborted) setDraft(result.draft ?? null) },
      (error) => { if (!controller.signal.aborted) setDraftLoadError(scheduleError(error)) },
    )
    return () => controller.abort()
  }, [getToken])

  const datesSet = useCallback(({ start, end, view: current }) => {
    if (current.type === WORKING_WEEK_VIEW) {
      start = current.currentStart
      end = current.currentEnd
    }
    const range = { start: start.toISOString(), end: end.toISOString() }
    const query = new URLSearchParams(range).toString()
    const title = isWeekView(current.type) ? weekFormatter.formatRange(start, new Date(+end - 1)) : current.title
    setPeriod((previous) => previous?.query === query && previous.title === title && previous.view === current.type
      ? previous : { ...range, query, title, view: current.type, revision: (previous?.revision ?? 0) + 1 })
  }, [weekFormatter])
  const query = period?.query
  const view = period?.view ?? initialView
  const visibleBounds = period && view === WORKING_WEEK_VIEW ? visibleWeekBounds(period, hiddenDays) : null
  const displayPeriod = visibleBounds ? { ...period, title: weekFormatter.formatRange(...visibleBounds) } : period
  useEffect(() => {
    if (!query) return undefined
    const controller = new AbortController()
    apiRequest('/planning/calendar?' + query, { getToken, signal: controller.signal }).then(
      (data) => {
        if (controller.signal.aborted) return
        setResult({ query, refresh, data })
        if (deepLink?.assignmentId && !openedImportLink.current) {
          openedImportLink.current = true
          const duty = data.assignments.find((item) => item.id === deepLink.assignmentId && item.officerId === me.id)
          if (duty) setDetails(duty)
          else setNotice('The linked duty is no longer available in your calendar.')
        }
      },
      (error) => {
        if (!controller.signal.aborted) setResult({ query, refresh, error: error.message, status: error.status })
      },
    )
    return () => controller.abort()
  }, [query, refresh, getToken, deepLink, me.id])

  // Phase 3D.2 Sub-batch 4D (B012, Q6): each visible day's workload from the server, for accepted weeks and drafts alike, in
  // the officer's own time-grid views. It reloads whenever the period, the draft or anything the calendar reloads for
  // changes (progress, a returned block, acceptance, preferences, exceptions or a booking change).
  const showLoad = mine && me.status === 'active' && view.startsWith('timeGrid')
  const loadKey = showLoad && query ? [query, refresh, draft?.id ?? '', draft?.revision ?? ''].join('|') : null
  const [workload, setWorkload] = useState(null)
  useEffect(() => {
    if (!loadKey) return undefined
    const controller = new AbortController()
    apiRequest('/planning/availability?' + query, { getToken, signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setWorkload({ key: loadKey, query, ...data.workload }) },
      () => { if (!controller.signal.aborted) setWorkload({ key: loadKey, query, error: true }) },
    )
    return () => controller.abort()
  }, [loadKey, query, getToken])
  // While a reload for the same period is pending, the last figures stay rather than flicker.
  const shownWorkload = showLoad && query && workload?.query === query && !workload.error ? workload : null
  const loadByDate = new Map((shownWorkload?.days ?? []).map((day) => [day.date, day]))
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
  const backlogOpen = focusMode ? focusBacklog : backlogPreference
  const setBacklogOpen = focusMode ? setFocusBacklog : setBacklogPreference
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
  // Phase 3D.2 Sub-batch 4E.1: the travel the server reserves before the officer's accepted bookings, drawn outside a draft
  // too, and checked against Outlook below whatever is filtered. It is drawn with its booking.
  const bookingTravel = mine ? current?.data?.bookingTravel ?? [] : []
  const fixedTravel = mine ? fixedTravelShown({ bookingTravel, draft }).filter(({ destinationId }) => !category || visibleIds.has(destinationId)) : []
  // Phase 3D.2 Sub-batch 4C: travel kept with the officer's recorded field visits, shown like their recorded blocks.
  const recordedTravel = mine ? (current?.data?.recordedTravel ?? []).filter(({ destinationId }) => !category || visibleIds.has(destinationId)) : []
  const eventMap = calendarEventMap({ duties: fixed, accepted, proposed, fixedTravel, recordedTravel, exceptions: mine ? current?.data?.exceptions ?? [] : [],
    outlook: mine ? outlook.events ?? [] : [], outlookLabels: {
    busy: t('cal.show.busy'), untitled: t('cal.untitled'),
    status: Object.fromEntries(OUTLOOK_STATUSES.map((status) => [status, t('cal.show.' + status)])),
  } })
  const events = [...eventMap.values()].map(({ input }) => input)
  // Phase 3D.2 Sub-batch 4B: commitments that later changes left invalid. In My Calendar, the officer's own (all upcoming
  // ones from the server, and Outlook overlaps for the blocks loaded here); in the team view, the bookings a manager
  // manages. They are marked and explained; nothing is moved.
  // Phase 3D.2 Sub-batch 4E: Outlook is checked for all of the officer's own blocks loaded for the period, with the travel
  // before them, whatever the category filter shows, as the server's own conflicts already are.
  const allDuties = new Map(assignments.map((duty) => [duty.id, duty]))
  const releasable = (data) => !data.progress && Date.parse(data.startAt) > +now && !allDuties.get(data.assignmentId)?.progress?.reviewRequired
  const ownBlocks = mine ? ownCommitments({ accepted: current?.data?.accepted ?? [], duties: assignments, officerId: me.id, releasable, bookingTravel }) : []
  const relevantConflicts = (current?.data?.conflicts ?? []).filter(({ officerId, refs }) => mine ? officerId === me.id
    : officerId !== me.id && (refs.length ? refs.some((ref) => eventMap.has(conflictEventId(ref))) : !selections.length || selections.includes(officerId)))
  const { all: conflicts, byEvent: conflictsByEvent } = blockConflicts({ conflicts: relevantConflicts, blocks: ownBlocks, outlook, now: +now })
  const outlookFor = (block, officerId) => {
    if (officerId !== me.id) return null
    return mine ? outlookMessage(outlookCheck(block, outlook)) : 'Not checked in the team view. Switch to My Calendar to check your Outlook.'
  }
  const overlapEntries = overlapList?.ids.map((id) => eventMap.get(id)).filter(Boolean) ?? []
  const overlapping = isWeekView(view) ? overlappingEventIds(events) : new Set()
  const offDayEvents = view === WORKING_WEEK_VIEW ? countEventsOnHiddenDays(events, hiddenDays, period) : 0
  const [startHour, endHour] = hourWindow(events)
  const needsAllHours = startHour === '00:00' && endHour === '24:00'
  const fullDay = allHours || needsAllHours
  const outlookStatus = {
    hidden: 'Outlook · My Calendar only', loading: 'Loading Outlook', disconnected: 'Outlook not connected',
    error: 'Outlook availability unknown', ready: outlook.truncated ? 'Outlook incomplete' : 'Outlook loaded',
  }[outlook.phase]
  const showConnect = mine && outlook.phase === 'disconnected' && !outlook.error
  // Phase 3D.2 Sub-batch 4E: reading Outlook again also reloads what the server derives from it (the day workload, which
  // reads the same calendar on the server) and the commitments it is checked against, so they never disagree.
  const outlookControls = outlook.refresh ? { ...outlook, refresh: (interactive = false) => {
    outlook.refresh(interactive)
    setRefresh((value) => value + 1)
  } } : outlook
  const outlookComplete = !mine || (outlook.phase === 'ready' && !outlook.truncated)
  const emptyMessage = !current?.data || events.length || !outlookComplete ? ''
    : !mine && hasTeam === false ? (manager ? 'You don’t manage a team yet.' : 'You haven’t been assigned to a team.')
      : category || (!mine && selections.length) ? 'No events match this view.' : 'No events in this period.'

  function closeBacklog() {
    setBacklogOpen(false)
    if (sidebar) tasksButton.current?.focus()
  }

  function toggleFocus() {
    setFocusBacklog(false)
    setFocusMode((value) => !value)
  }

  function closeOverlap() {
    if (overlapList?.anchor?.isConnected) {
      overlapList.anchor.setAttribute('aria-expanded', 'false')
      overlapList.anchor.focus({ preventScroll: true })
    }
    setOverlapList(null)
  }

  function showEvent(id) {
    const entry = eventMap.get(id)
    if (!entry) return
    const source = entry.input.extendedProps.source
    if (source === EVENT_SOURCE.outlook) setOutlookDetails(entry)
    else if (source === EVENT_SOURCE.exception) setExceptionsOpen(true)
    else if (source === EVENT_SOURCE.travel) setTravelDetails(entry.data)
    else if (source === EVENT_SOURCE.proposed || source === EVENT_SOURCE.accepted) {
      const accepted = source === EVENT_SOURCE.accepted
      const scheduledEffort = accepted ? entry.data.requiredMinutes : draft?.entries
        .filter(({ assignmentId }) => assignmentId === entry.data.assignmentId)
        .reduce((sum, { durationMinutes }) => sum + durationMinutes, 0)
      const parent = dutyById.get(entry.data.assignmentId)
      setScheduleDetails({ ...entry.data, eventId: id, accepted, scheduledEffort,
        dutyProgress: parent?.progress, progressHistory: parent?.progressHistory, linkedCase: parent?.linkedCase })
    } else setDetails(entry.data)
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

  function backlogEntry(duty) {
    const omitted = draft?.omittedSegments?.filter(({ assignmentId }) => assignmentId === duty.id)
      .sort((a, b) => a.segmentIndex - b.segmentIndex)[0]
    return omitted ? { ...omitted, startAt: null } : {
      ...duty, assignmentId: duty.id, durationMinutes: duty.progress?.unscheduledMinutes ?? duty.durationMinutes,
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

  // Phase 3D.2 Sub-batch 4B: return an accepted block to Unscheduled Tasks. An open draft is now out of date.
  async function releaseBlock(entry) {
    await apiRequest('/planning/assignments/' + entry.assignmentId + '/release', {
      getToken, method: 'POST', body: { entryId: entry.id },
    })
    setScheduleDetails(null)
    setUndo(null)
    setNotice('Block returned to Unscheduled Tasks.' + (draft ? ' Regenerate your open draft before accepting it.' : ''))
    setRefresh((value) => value + 1)
  }

  function showConflict(conflict) {
    const id = conflict.eventIds.find((eventId) => eventMap.has(eventId))
    if (id) showEvent(id)
    else calendar.current?.getApi().gotoDate(conflict.date)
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

  // Phase 5A (A001 Quick Task Capture): an officer's own tasks go straight to their Unscheduled Tasks. Nothing is scheduled,
  // and an open draft must be regenerated to include them.
  async function saveTask(task, body) {
    const result = await apiRequest('/planning/tasks' + (task ? '/' + task.id : ''), {
      getToken, method: task ? 'PATCH' : 'POST', body: task ? { ...body, revision: task.taskRevision } : body,
    })
    const count = task ? 1 : result.tasks.length
    setTaskEdit(null)
    setUndo(null)
    setRefresh((value) => value + 1)
    if (!task) setBacklogOpen(true)
    setNotice((task ? 'Task updated.' : (count === 1 ? 'Task' : count + ' tasks') + ' added to your Unscheduled Tasks.')
      + (draft ? ' Regenerate your open draft to include ' + (count === 1 ? 'it.' : 'them.') : ''))
  }

  async function deleteTask(duty) {
    await apiRequest('/planning/tasks/' + duty.id, { getToken, method: 'PATCH', body: { revision: duty.taskRevision, cancel: true } })
    setDetails(null)
    setUndo(null)
    setRefresh((value) => value + 1)
    setNotice('Task deleted.' + (draft ? ' Regenerate your open draft before accepting it.' : ''))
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
    <div className="planning-page" data-focus={focusMode}>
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
          aria-haspopup={sidebar ? undefined : 'dialog'} onClick={() => setBacklogOpen(!backlogOpen)}>
          <span><span className="planning-task-prefix">Unscheduled </span>Tasks</span>
          <span className="planning-task-count" aria-hidden="true">{taskCount}</span>
        </Button>
        {manager && (
          <Button appearance="secondary" icon={<Add20Regular />} onClick={() => openAssignment()}
            disabledFocusable={!canAssign} aria-describedby={canAssign ? undefined : 'planning-assignment-hint'}>
            Assign duty
          </Button>
        )}
        {!manager && (
          <Button appearance="secondary" icon={<Add20Regular />} onClick={() => { setNotice(''); setTaskEdit({}) }}
            disabledFocusable={hasTeam === false} aria-describedby={hasTeam === false ? 'planning-task-hint' : undefined}>
            Add task
          </Button>
        )}
      </PageHeader>
      {manager && !canAssign && <p id="planning-assignment-hint" className="planning-assignment-hint">{assignmentHint}</p>}
      {!manager && hasTeam === false && <p id="planning-task-hint" className="planning-assignment-hint">You need to be on a team to add tasks to your plan.</p>}

      {(notice || proposalError || draftLoadError || current?.error || outlook.error || outlook.truncated || showConnect || conflicts.length > 0) && (
        <div className="planning-messages">
          {notice && <MessageBar intent="success"><MessageBarBody>{notice}{undo && mine && (
            <Button size="small" appearance="subtle" onClick={() => changeProposal(undo, undo.startAt ?? null, false)
              .catch((error) => setProposalError(scheduleError(error)))}>Undo draft change</Button>
          )}</MessageBarBody></MessageBar>}
          {proposalError && <MessageBar intent="error"><MessageBarBody>{proposalError}</MessageBarBody></MessageBar>}
          {draftLoadError && <MessageBar intent="error"><MessageBarBody>Couldn’t load the saved draft. {draftLoadError}</MessageBarBody></MessageBar>}
          <ConflictSummary conflicts={conflicts} team={!mine} onShow={showConflict} />
          {outlook.error && <GraphErrorBar error={outlook.error} />}
          {outlook.truncated && <MessageBar intent="warning"><MessageBarBody>Outlook data is incomplete for this period. Availability is unknown.</MessageBarBody></MessageBar>}
          {showConnect && (
            <div className="planning-connect">
              <span>Connect Outlook to check availability and see meetings in your calendar.</span>
              <Button size="small" appearance="subtle" onClick={() => outlookControls.refresh(true)}>Connect Outlook</Button>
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

      <div className="planning-layout" data-sidebar-open={sidebar && backlogOpen}>
        <section className="planning-calendar" aria-labelledby="planning-calendar-period" aria-busy={loading}>
          <CalendarToolbar calendar={calendar} period={displayPeriod} mine={mine} onScope={selectScope}
            filters={{ officers, selections, onOfficers: setSelectedOfficers, categories, category, onCategory: setCategory }}
            hours={{ fullDay, required: needsAllHours, toggle: () => setAllHours((show) => !show) }}
            outlook={outlookControls} outlookStatus={outlookStatus}
            focusMode={focusMode} onFocus={toggleFocus}
            offDayEvents={offDayEvents} preferencesError={view === WORKING_WEEK_VIEW && preferencesError} />
          <div className="planning-calendar-grid" data-view={view}>
            <FullCalendar
              ref={calendar}
              plugins={PLUGINS}
              timeZone={PLANNING_ZONE}
              initialView={initialView}
              initialDate={deepLink?.startAt ?? undefined}
              headerToolbar={false}
              firstDay={1}
              editable={false}
              droppable={mine && Boolean(draft) && view.startsWith('timeGrid')}
              dropAccept="[data-drag-duty]"
              drop={({ draggedEl, date, allDay }) => {
                const duty = backlog.find(({ id, status }) => id === draggedEl.dataset.dragDuty && status === 'unscheduled')
                if (!mine || !draft || !duty || allDay) return
                const entry = backlogEntry(duty)
                const requestedStart = date.toISOString()
                void changeProposal(entry, requestedStart)
                  .catch((conflict) => setProposalEdit({ entry, requestedStart, conflict }))
              }}
              height="auto"
              allDaySlot={events.some((event) => event.allDay)}
              slotDuration="00:30"
              slotMinHeight={SLOT_MIN_HEIGHT}
              slotHeaderInterval="01:00"
              slotHeaderFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
              slotHeaderInnerClass="planning-slot-time"
              slotMinTime={fullDay ? '00:00' : startHour}
              slotMaxTime={fullDay ? '24:00' : endHour}
              eventMinHeight={1}
              slotEventOverlap={false}
              eventOrder="start,sourceRank,-duration,title"
              eventOrderStrict
              moreLinkClick={(info) => {
                const anchor = info.jsEvent.currentTarget
                anchor?.setAttribute('aria-expanded', 'true')
                setOverlapList({ ids: overflowEventIds(events, info), date: info.date, timed: !info.allDay, anchor })
                // FullCalendar 7 uses a falsy result to open its built-in (hidden-only) list.
                // A handled action leaves the custom, anchored all-events popover in control.
                return true
              }}
              moreLinkContent={({ num, view: moreView, text }) => moreView.type === 'dayGridMonth' ? text : (
                <span className="planning-more-label">+{num}<span className="planning-more-word"> more</span></span>
              )}
              moreLinkClass="planning-more-events"
              moreLinkDidMount={({ el, num }) => { el.title = 'Show ' + num + ' overlapping events' }}
              eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
              views={viewOptions}
              nowIndicator
              nowIndicatorSnap={false}
              dayMaxEvents={3}
              dayLaneClass={(info) => 'planning-day-lane ' + dayTone(info)}
              dayCellClass={dayTone}
              dayHeaderClass="planning-day-header"
              dayHeaderContent={({ date, dow, isToday, view: calendarView, text }) => calendarView.type === 'dayGridMonth' ? text : (
                <span className="planning-day" data-today={isToday} data-weekend={isWeekend(dow)}>
                  <span>{weekdays.format(date)}</span><strong>{days.format(date)}</strong>
                  {calendarView.type.startsWith('timeGrid') && loadByDate.has(toPlanningInput(date).slice(0, 10))
                    && <DayLoad day={loadByDate.get(toPlanningInput(date).slice(0, 10))} />}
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
              eventClick={({ event }) => showEvent(event.id)}
              eventContent={({ event, view: eventView }) => {
                const entry = eventMap.get(event.id)
                if (!entry) return null
                return (
                  <CalendarEventCard event={event} data={entry.data} viewType={eventView.type} overlapping={overlapping.has(event.id)}
                    conflicts={conflictsByEvent.get(event.id)}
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

        <UnscheduledTasks wide={sidebar} open={backlogOpen} onClose={closeBacklog} tasks={backlog}
          loading={loading} error={current?.error} accessDenied={accessDenied} filtered={Boolean(category || (!mine && selections.length))}
          mine={mine} priorityFactors={priorityFactors} now={now}
          canDrag={mine && Boolean(draft) && view.startsWith('timeGrid') && !loading && !current?.error && backlog.length > 0}
          deadlineLabel={(date) => deadlineFormatter.format(new Date(date))}
          viewDuty={(duty) => { if (!sidebar) closeBacklog(); setDetails(duty) }} />
      </div>
      {overlapList && <CalendarOverlapPopover anchor={overlapList.anchor} date={overlapList.date} timed={overlapList.timed}
        entries={overlapEntries} allEntries={[...eventMap.values()]} mine={mine}
        onClose={closeOverlap} onSelect={(id) => { closeOverlap(); showEvent(id) }}
        formatTime={formatTime} formatAllDay={formatAllDay} formatDate={(value) => weekFormatter.format(value)} />}
      {mine && outlookDetails && (
        <OutlookEventDetails event={outlookDetails.data} title={outlookDetails.input.title} formatTime={formatTime}
          formatAllDay={formatAllDay}
          onClose={() => setOutlookDetails(null)} />
      )}
      {details && (
        <DutyDetails duty={details} priorityFactors={priorityFactors} formatTime={formatTime}
          conflicts={conflictsByEvent.get(EVENT_SOURCE.duty + ':' + details.id)}
          outlook={details.type !== 'fixed' || !details.startAt || details.blockProgress ? null
            : details.officerId === me.id ? outlookFor(details, me.id)
              : details.canManage ? (details.requiresOutlook ? 'Verification required but not verified: ' : 'Not checked: ')
                + 'SyncAI can’t read another officer’s Outlook calendar.' : null}
          guidance={details.officerId === me.id && details.type === 'fixed' && conflictsByEvent.has(EVENT_SOURCE.duty + ':' + details.id)
            ? 'Fixed appointments stay in your calendar until your manager moves or reassigns them.' : undefined}
          advice={!details.cancelledAt && (details.officerId === me.id || details.canManage)
            ? { getToken, onApproved: recommendationApproved } : undefined}
          onClose={() => setDetails(null)} onCancel={cancel}
          onPlace={mine && draft && details.status === 'unscheduled' && isBacklog(details) ? () => {
            const entry = backlogEntry(details)
            const omitted = draft.omittedSegments?.find(({ assignmentId, segmentIndex }) =>
              assignmentId === entry.assignmentId && segmentIndex === entry.segmentIndex)
            setProposalEdit({ entry, requestedStart: omitted?.startAt })
            setDetails(null)
          } : undefined}
          onRecord={mine && details.progressRevision && !details.blockProgress && details.progress?.remainingMinutes > 0 ? () => {
            setProgressTarget({ assignmentId: details.id, assignmentRevision: details.progressRevision,
              title: details.title, maximum: details.progress.remainingMinutes, reviewRequired: true })
            setDetails(null)
          } : undefined}
          onEdit={(duty) => { setDetails(null); setEdit({ duty }); setNotice('') }}
          onEditTask={(duty) => { setDetails(null); setTaskEdit({ task: duty }); setNotice('') }} onDeleteTask={deleteTask} />
      )}
      {draftOpen && (
        <ScheduleDraftDialog draft={draft} now={now} getToken={getToken} workload={shownWorkload} onClose={() => setDraftOpen(false)}
          onGenerated={(next) => {
            setDraft(next)
            setUndo(null)
            setDraftLoadError('')
            setNotice('')
            setDraftOpen(next.summary.outlookStatus === 'unknown')
            calendar.current?.getApi().changeView(next.mode === 'week' ? WORKING_WEEK_VIEW : 'timeGridDay', next.date)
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
          conflicts={conflictsByEvent.get(scheduleDetails.eventId)} outlook={outlookFor(scheduleDetails, me.id)}
          onRelease={scheduleDetails.accepted && releasable(scheduleDetails) ? () => releaseBlock(scheduleDetails) : undefined}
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
          onManageExceptions={() => { setPreferencesOpen(false); setExceptionsOpen(true) }} onSaved={(preferences) => {
          setWorkingPreferences(preferences)
          setPreferencesError(false)
          setPreferencesOpen(false)
          setNotice('Schedule preferences saved. Existing commitments were not changed.')
          // Reload so any commitment the new preferences no longer fit is flagged (Phase 3D.2 Sub-batch 4B).
          setRefresh((value) => value + 1)
        }} />
      )}
      {exceptionsOpen && <AvailabilityExceptionsDialog getToken={getToken} formatTime={formatTime}
        onClose={() => setExceptionsOpen(false)} onChanged={() => setRefresh((value) => value + 1)} />}
      {mine && draft && proposalEdit && <ProposalTimeDialog {...proposalEdit} draftDate={draft.date}
        formatTime={formatTime} onClose={() => setProposalEdit(null)}
        onSave={(startAt) => changeProposal(proposalEdit.entry, startAt)} />}
      {taskEdit && <AddTaskDialog task={taskEdit.task} prefill={taskEdit.prefill} categories={categories} getToken={getToken}
        onClose={() => setTaskEdit(null)} onSave={(body) => saveTask(taskEdit.task, body)} />}
      {edit && (
        <AssignDutyDialog options={edit} officers={edit.duty ? eligible.filter(({ teamId }) => teamId === edit.duty.teamId) : eligible}
          categories={categories} priorityFactors={priorityFactors} getToken={getToken}
          onClose={() => setEdit(null)} onSave={save} />
      )}
    </div>
  )
}

