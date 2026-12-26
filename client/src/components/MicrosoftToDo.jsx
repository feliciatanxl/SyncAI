import { useState } from 'react'
import { Badge, Button, Select, Spinner } from '@fluentui/react-components'
import { ArrowSync20Regular, ChevronRight20Regular, Mail16Regular, PlugConnected20Regular, ShieldKeyhole20Regular, TaskListLtr20Regular, TaskListLtr24Regular } from '@fluentui/react-icons'
import { GRAPH_SCOPES } from '../auth/msal.js'
import { formatDue, listTaskLists, listTasks } from '../lib/graph.js'
import { useLocale, useT } from '../lib/i18n.js'
import { useGraph, useGraphData } from '../auth/useGraph.js'
import GraphErrorBar from './GraphErrorBar.jsx'
import MicrosoftTaskDetails from './MicrosoftTaskDetails.jsx'
import { EmailImportQueue } from './EmailPlanningReview.jsx'
import './MicrosoftToDo.css'

const STATUS_COLOR = { completed: 'success', inProgress: 'brand', waitingOnOthers: 'warning', deferred: 'informative', notStarted: 'informative' }
const IMPORTANCE_COLOR = { high: 'danger', normal: 'informative', low: 'subtle' }

// The person's lists, then the tasks of the chosen one (their default list until they pick another).
async function fetchToDo(tokenFor, interactive, listId) {
  const getToken = tokenFor(GRAPH_SCOPES.tasks, interactive)
  const lists = await listTaskLists({ getToken })
  const list = lists.find((l) => l.id === listId) ?? lists[0]
  if (!list) return { lists, listId: null, tasks: [], truncated: false }
  return { lists, listId: list.id, ...(await listTasks({ getToken, listId: list.id })) }
}

// The signed-in person's own Microsoft To Do lists and tasks, read live from Microsoft Graph.
// Read-only and never saved by SyncAI: nothing here creates, completes, edits or deletes a task, and these
// tasks are not SyncAI tasks. Rendered only for active accounts (see memberSections).
export default function MicrosoftToDo({ me, getToken, onOpenPlan }) {
  const { accountId, tokenFor } = useGraph()
  if (me.status !== 'active') return null
  return <ToDoPanel key={me.id + ':' + accountId} me={me} tokenFor={tokenFor} getToken={getToken} onOpenPlan={onOpenPlan} />
}

function ToDoPanel({ me, tokenFor, getToken, onOpenPlan }) {
  const t = useT()
  const locale = useLocale()
  const active = me.status === 'active'
  const { phase, data, error, load } = useGraphData('todo', 'tasks', active, fetchToDo)
  const [selected, setSelected] = useState(null)

  if (!active) return null
  const connected = Boolean(data)
  const busy = phase === 'loading'

  return (
    <><section className="panel cal-panel todo-panel" aria-labelledby="todo-h" aria-busy={busy}>
      <div className="cal-head">
        <span className="card-icon" aria-hidden="true"><TaskListLtr24Regular /></span>
        <div className="cal-head-text">
          <h2 id="todo-h">{t('todo.title')}</h2>
          <p className="muted">Your Microsoft To Do tasks, available read-only from Microsoft Graph.</p>
        </div>
        <Badge appearance="tint" color={connected ? 'success' : 'informative'} icon={<PlugConnected20Regular />}>
          {connected ? t('cal.live') : t('cal.notConnected')}
        </Badge>
      </div>

      {error && <GraphErrorBar error={error} />}

      <div className="cal-bar">
        {connected ? (
          <>
            <span className="cal-bar-text">
              {data.lists.length > 0 && (
                <Select aria-label={t('todo.list')} value={data.listId} disabled={busy} onChange={(_, { value }) => { setSelected(null); load(false, value) }}>
                  {data.lists.map((list) => <option key={list.id} value={list.id}>{list.name ?? t('cal.untitled')}</option>)}
                </Select>
              )}
            </span>
            {busy && <Spinner size="tiny" label={t('todo.loading')} />}
            <Button icon={<ArrowSync20Regular />} disabled={busy} onClick={() => { setSelected(null); load(false, data.listId) }}>{t('cal.refresh')}</Button>
          </>
        ) : busy ? (
          <Spinner size="tiny" label={t('todo.loading')} />
        ) : (
          <>
            <span className="cal-bar-text small"><ShieldKeyhole20Regular aria-hidden="true" />{t('todo.connectHint')}</span>
            <Button appearance="primary" icon={<TaskListLtr20Regular />} onClick={() => load(true)}>{t('todo.connect')}</Button>
          </>
        )}
      </div>

      {connected && data.tasks.length === 0 && (
        <p className="cal-empty muted">{data.lists.length === 0 ? t('todo.noLists') : t('todo.empty')}</p>
      )}
      {connected && data.tasks.length > 0 && (
        <ol className="cal-list">
          {data.tasks.map((task) => (
            <li key={task.id} className={task.done ? 'todo-done' : ''}>
              <button type="button" className="cal-item todo-task-row" onClick={() => setSelected(task)}>
              <span className="cal-what"><strong>{task.title ?? t('cal.untitled')}</strong>
                {task.emailGenerated && <span className="todo-email-source"><Mail16Regular aria-hidden="true" /> Email</span>}
              </span>
              <span className="cal-when">
                {task.due ? <time dateTime={task.due.toISOString()}>{formatDue(task, locale)}</time> : <span>{t('todo.noDue')}</span>}
              </span>
              <span className="cal-meta">
                <Badge appearance="outline" color={IMPORTANCE_COLOR[task.importance]}>{t(`todo.importance.${task.importance}`)}</Badge>
                <Badge appearance="tint" color={STATUS_COLOR[task.status]}>{t(`todo.status.${task.status}`)}</Badge>
                <ChevronRight20Regular aria-hidden="true" className="todo-task-chevron" />
              </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {connected && data.truncated && <p className="cal-foot small muted">{t('todo.truncated', { count: data.tasks.length })}</p>}
      {connected && <p className="cal-foot small muted">Select a task to see its details. Microsoft To Do remains read-only.</p>}
      {selected && <MicrosoftTaskDetails key={data.listId + ':' + selected.id} task={selected} listId={data.listId}
        listName={data.lists.find((list) => list.id === data.listId)?.name} tokenFor={tokenFor} getToken={getToken} me={me} onOpenPlan={onOpenPlan} onClose={() => setSelected(null)} />}
    </section>{me.role === 'manager' && <EmailImportQueue getToken={getToken} />}</>
  )
}
