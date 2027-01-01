import { useEffect, useRef, useState } from 'react'
import {
  Accordion, AccordionHeader, AccordionItem, AccordionPanel, Button, MessageBar, MessageBarActions, MessageBarBody,
} from '@fluentui/react-components'
import { Add20Regular, Dismiss16Regular, TaskListSquareLtr20Regular } from '@fluentui/react-icons'
import MicrosoftToDo from '../../components/MicrosoftToDo.jsx'
import { apiRequest } from '../../lib/api.js'
import { useLocale, useT } from '../../lib/i18n.js'
import { useNow } from '../../lib/time.js'
import AddTaskDialog from '../planning/AddTaskDialog.jsx'
import TaskList from './TaskList.jsx'
import TaskSummary from './TaskSummary.jsx'
import TaskToolbar from './TaskToolbar.jsx'
import { NO_FILTERS, filterTasks, hasFilters, historyPath, linkedCases, searchText, sortTasks, taskCounts } from './taskView.js'
// The shared Add task dialog is styled by My Plan's stylesheet; it is loaded here too, so the dialog looks the same
// whichever page opens it first.
import '../planning/planning.css'
import './myTasks.css'

const SEARCH_DELAY = 300

// Typing in the search box asks the server for history pages only after a short pause.
function useDebounced(value, delay) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

// Phase 5B (My Tasks, approved 31 Dec 2026, D1–D14): an officer's own SyncAI tasks in one list, with Microsoft To Do
// below. Tasks are read from GET /planning/tasks (the same records My Plan shows) and planned in My Plan; this page
// keeps no copy of its own. Active tasks come complete and are counted, filtered and sorted here (D2); completed and
// cancelled ones are paged and filtered by the server.
export default function MyTasks({ me, getToken, onOpenPlan }) {
  const t = useT()
  const locale = useLocale()
  const now = useNow()
  const [view, setView] = useState('active')
  const [filters, setFilters] = useState(NO_FILTERS)
  const [sort, setSort] = useState('deadline')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  // Each result records the request it answers (`key`), so a list is loading exactly while its key differs from the
  // current request's: nothing is set at the start of a request.
  const [activeResult, setActiveResult] = useState({ key: null, tasks: [], categories: [], truncated: false, error: null })
  const [totals, setTotals] = useState({ completedCount: 0, cancelledCount: 0 })
  const [history, setHistory] = useState({ key: null, tasks: [], nextCursor: null, error: null, more: false, moreError: null })
  const q = useDebounced(searchText(filters.q), SEARCH_DELAY)
  const path = view === 'active' ? null : historyPath(view, { ...filters, q })
  const historyKey = path && path + '#' + reload
  const current = useRef(historyKey)
  const active = { ...activeResult, phase: activeResult.key !== reload ? 'loading' : activeResult.error ? 'error' : 'ready' }

  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/planning/tasks', { getToken, signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return
      setActiveResult({ key: reload, tasks: data.tasks, categories: data.categories, truncated: data.truncated, error: null })
      setTotals({ completedCount: data.completedCount, cancelledCount: data.cancelledCount })
    }, (error) => {
      if (!controller.signal.aborted) setActiveResult((state) => ({ ...state, key: reload, error }))
    })
    return () => controller.abort()
  }, [getToken, reload])

  useEffect(() => {
    current.current = historyKey
    if (!historyKey) return
    const controller = new AbortController()
    apiRequest(path, { getToken, signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return
      setHistory({ key: historyKey, tasks: data.tasks, nextCursor: data.nextCursor, error: null, more: false, moreError: null })
      setTotals({ completedCount: data.completedCount, cancelledCount: data.cancelledCount })
    }, (error) => {
      if (!controller.signal.aborted) setHistory({ key: historyKey, tasks: [], nextCursor: null, error, more: false, moreError: null })
    })
    return () => controller.abort()
  }, [getToken, path, historyKey])

  async function loadMore() {
    const from = history.key
    setHistory((state) => ({ ...state, more: true, moreError: null }))
    try {
      const data = await apiRequest(historyPath(view, { ...filters, q }, history.nextCursor), { getToken })
      // A page that arrives after the filters changed belongs to the old list.
      if (current.current !== from) return
      setHistory((state) => ({ ...state, tasks: [...state.tasks, ...data.tasks], nextCursor: data.nextCursor, more: false }))
    } catch (error) {
      if (current.current === from) setHistory((state) => ({ ...state, more: false, moreError: error }))
    }
  }

  async function saveTasks(body) {
    // The same request as My Plan's Add task (A001). An error is thrown back to the dialog, which shows it.
    const result = await apiRequest('/planning/tasks', { getToken, method: 'POST', body })
    const count = result.tasks.length
    setAdding(false)
    setNotice(count === 1 ? t('tasks.added.one') : t('tasks.added.many', { n: count }))
    setReload((value) => value + 1)
  }

  const counts = taskCounts(active.tasks, now, totals.completedCount)
  // The server sends at most 500 active tasks, so the list is simply derived on each render.
  const shown = sortTasks(filterTasks(active.tasks, filters, now), sort)
  const cases = linkedCases(active.tasks, history.tasks)
  const filtered = hasFilters(filters, view)
  const pressed = view === 'active' ? filters.due || 'active' : view === 'completed' ? 'completed' : null
  const tasksCount = (n) => t('tasks.count.' + (new Intl.PluralRules(locale).select(n) === 'one' ? 'one' : 'other'), { n })
  // Active tasks are counted here; a history list is paged, so only its unfiltered total (from the server) is known.
  const count = view === 'active'
    ? active.phase === 'ready' && (filtered ? t('tasks.shown', { shown: shown.length, total: active.tasks.length }) : tasksCount(active.tasks.length))
    : !filtered && history.key === historyKey && !history.error && tasksCount(view === 'completed' ? totals.completedCount : totals.cancelledCount)

  const changeView = (next) => {
    setView(next)
    setFilters((state) => ({ ...state, due: '', scheduling: next === 'active' ? state.scheduling : '' }))
  }
  const selectCounter = (key) => {
    if (key === 'completed') return changeView(view === 'completed' ? 'active' : 'completed')
    if (view !== 'active') changeView('active')
    setFilters((state) => ({ ...state, due: key === 'active' || (view === 'active' && state.due === key) ? '' : key }))
  }
  const setFilter = (key, value) => setFilters((state) => ({ ...state, [key]: value }))
  const clearFilters = () => setFilters(NO_FILTERS)
  const retry = () => setReload((value) => value + 1)

  return (
    <div className="my-tasks-page">
      <section className="panel my-tasks-workspace" aria-labelledby="my-tasks-title">
        <header className="my-tasks-header">
          <h1 id="my-tasks-title">{t('nav.tasks')}</h1>
          <Button appearance="primary" icon={<Add20Regular />} disabled={active.phase !== 'ready'} onClick={() => setAdding(true)}>
            {t('tasks.add')}
          </Button>
        </header>

        {notice && (
          <MessageBar intent="success" className="my-tasks-notice">
            <MessageBarBody role="status">{notice}</MessageBarBody>
            <MessageBarActions containerAction={
              <Button size="small" appearance="transparent" aria-label={t('tasks.dismiss')} icon={<Dismiss16Regular />} onClick={() => setNotice('')} />
            } />
          </MessageBar>
        )}

        {/* The cards keep their place while the list first loads, and are left out after a load error: zeros beside the
            error would say there is nothing to do. */}
        {!activeResult.error && (
          <TaskSummary counts={counts} pressed={pressed} loading={activeResult.key === null} onSelect={selectCounter} />
        )}
        <TaskToolbar view={view} count={count || ''} filters={filters} sort={sort} cases={cases} filtered={filtered}
          filtersOpen={filtersOpen} onFiltersOpen={setFiltersOpen} onFilter={setFilter} onSort={setSort} onView={changeView} onClear={clearFilters} />
        {view === 'active'
          ? <ActiveTasks state={active} tasks={shown} filtered={filtered} now={now} onRetry={retry} onClear={clearFilters} />
          : <HistoryTasks state={history} current={historyKey} view={view} filtered={filtered} now={now} onRetry={retry} onClear={clearFilters} onMore={loadMore} />}

        {/* Fel's Microsoft To Do panel, unchanged, in its own section. It is opened on request, so it reads nothing from
            Microsoft until the officer asks for it. */}
        <Accordion collapsible className="my-tasks-todo">
          <AccordionItem value="todo">
            <AccordionHeader as="h2" expandIconPosition="end" icon={<TaskListSquareLtr20Regular />}>{t('tasks.todo.label')}</AccordionHeader>
            <AccordionPanel className="my-tasks-todo-panel">
              <p className="muted my-tasks-todo-lead">{t('tasks.todo.lead')}</p>
              <MicrosoftToDo me={me} getToken={getToken} onOpenPlan={onOpenPlan} />
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      </section>

      {adding && <AddTaskDialog categories={active.categories} getToken={getToken} onClose={() => setAdding(false)} onSave={saveTasks} />}
    </div>
  )
}

function LoadError({ error, onRetry }) {
  const t = useT()
  return (
    <MessageBar intent="error" className="my-tasks-message">
      <MessageBarBody>{error?.status === 403 ? t('tasks.error.forbidden') : t('tasks.error')}</MessageBarBody>
      {error?.status !== 403 && <MessageBarActions><Button size="small" onClick={onRetry}>{t('app.retry')}</Button></MessageBarActions>}
    </MessageBar>
  )
}

// Placeholders in the shape of the rows that replace them, so the list does not jump when it arrives.
function Loading() {
  const t = useT()
  return (
    <div className="my-tasks-loading" role="status">
      <span className="visually-hidden">{t('tasks.loading')}</span>
      <ul className="my-tasks-list" aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <li key={n} className="my-task my-task-placeholder">
            <span className="my-task-placeholder-title" />
            <span className="my-task-placeholder-meta" />
            <span className="my-task-placeholder-chips" />
          </li>
        ))}
      </ul>
    </div>
  )
}

function NoMatch({ onClear }) {
  const t = useT()
  return (
    <div className="my-tasks-empty">
      <p>{t('tasks.empty.filtered')}</p>
      <Button size="small" onClick={onClear}>{t('tasks.filters.clear')}</Button>
    </div>
  )
}

function ActiveTasks({ state, tasks, filtered, now, onRetry, onClear }) {
  const t = useT()
  if (state.phase === 'loading' && !state.tasks.length) return <Loading />
  if (state.phase === 'error') return <LoadError error={state.error} onRetry={onRetry} />
  return (
    <>
      {state.truncated && (
        <MessageBar intent="warning" className="my-tasks-message">
          <MessageBarBody>{t('tasks.truncated', { n: state.tasks.length })}</MessageBarBody>
        </MessageBar>
      )}
      {tasks.length ? <TaskList tasks={tasks} view="active" now={now} />
        : filtered && state.tasks.length ? <NoMatch onClear={onClear} />
          : <p className="my-tasks-empty">{t('tasks.empty.active')}</p>}
    </>
  )
}

function HistoryTasks({ state, current, view, filtered, now, onRetry, onClear, onMore }) {
  const t = useT()
  // Until the list for the chosen view and filters arrives, the previous one is not shown under them.
  if (state.key !== current) return <Loading />
  if (state.error) return <LoadError error={state.error} onRetry={onRetry} />
  if (!state.tasks.length) return filtered ? <NoMatch onClear={onClear} /> : <p className="my-tasks-empty">{t('tasks.empty.' + view)}</p>
  return (
    <>
      <TaskList tasks={state.tasks} view={view} now={now} />
      {state.moreError && <LoadError error={state.moreError} onRetry={onMore} />}
      {state.nextCursor && !state.moreError && (
        <div className="my-tasks-more">
          <Button size="small" disabled={state.more} onClick={onMore}>{t('tasks.loadMore')}</Button>
        </div>
      )}
    </>
  )
}
