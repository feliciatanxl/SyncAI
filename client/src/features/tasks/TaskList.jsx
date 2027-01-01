import { useMemo } from 'react'
import { ProgressBar } from '@fluentui/react-components'
import { CalendarLtr16Regular } from '@fluentui/react-icons'
import { useLocale, useT } from '../../lib/i18n.js'
import { SINGAPORE } from '../../lib/time.js'
import { deadlineState, effort, schedulingState, taskSource } from './taskView.js'

// The task rows (§7, refined 31 Dec 2026): the title first, then where the task comes from, then its deadline, priority
// and how far it is planned, with the effort left beside it. In Stage 1 a row only describes its task; the details dialog
// comes in Stage 2. Times are Singapore time, as in My Plan.
export default function TaskList({ tasks, view, now }) {
  const t = useT()
  const locale = useLocale()
  const formats = useMemo(() => ({
    date: new Intl.DateTimeFormat(locale, { timeZone: SINGAPORE, day: 'numeric', month: 'short' }),
    time: new Intl.DateTimeFormat(locale, { timeZone: SINGAPORE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    dateTime: new Intl.DateTimeFormat(locale, {
      timeZone: SINGAPORE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }),
  }), [locale])
  const format = (kind, value) => formats[kind].format(new Date(value))
  return (
    <ul className="my-tasks-list" aria-label={t('tasks.list.label')}>
      {tasks.map((task) => <TaskRow key={task.id} task={task} view={view} now={now} t={t} format={format} />)}
    </ul>
  )
}

function TaskRow({ task, view, now, t, format }) {
  const active = view === 'active'
  const deadline = deadlineState(task, now)
  // History rows show the deadline as a date: a finished task is not overdue.
  const state = active || deadline.state === 'none' ? deadline.state : 'later'
  const key = (name) => 'tasks.due.' + (deadline.sla ? 'sla' + name[0].toUpperCase() + name.slice(1) : name)
  const due = state === 'none' ? t('tasks.due.none')
    : state === 'overdue' ? t(key('overdue'), { date: format('date', deadline.due) })
      : state === 'today' ? t(key('today'), { time: format('time', deadline.due) })
        : t(key('date'), { date: format('date', deadline.due) })
  const scheduling = active ? schedulingState(task, now) : null
  const source = taskSource(task)
  const { left, total } = effort(task)
  const priority = task.priority && t('tasks.priority.' + task.priority)
  return (
    <li className="my-task" data-tone={active ? state : view}>
      <h3 className="my-task-title">{task.title}</h3>
      <p className="my-task-meta">
        <span>{task.category}</span>
        {task.linkedCase && <span className="my-task-case">{task.linkedCase.number}</span>}
        <span className="my-task-source" data-source={source}>{t('tasks.source.' + source)}</span>
      </p>
      <p className="my-task-chips">
        <span className="my-task-due" data-state={state}>
          <CalendarLtr16Regular aria-hidden="true" />
          {due}
        </span>
        {priority && (
          <span className="my-task-chip my-task-priority" data-priority={task.priority}>
            <span aria-hidden="true">{priority}</span>
            <span className="visually-hidden">{t('tasks.priority.badge', { priority })}</span>
          </span>
        )}
        {scheduling && (
          <span className="my-task-chip my-task-scheduling" data-state={scheduling.state}>
            {scheduling.at ? t('tasks.scheduling.' + scheduling.state + 'At', { time: format('dateTime', scheduling.at) })
              : t('tasks.scheduling.' + scheduling.state)}
          </span>
        )}
      </p>
      <div className="my-task-effort">
        {active ? (
          <>
            <span className="my-task-effort-text">
              <span aria-hidden="true">{t('tasks.effort.remaining', { left })}</span>
              <span className="visually-hidden">{t('tasks.effort.left', { left, total })}</span>
            </span>
            <ProgressBar className="my-task-progress" aria-hidden="true" thickness="large" max={1} value={total ? (total - left) / total : 0} />
          </>
        ) : (
          <span className="my-task-finished">
            {view === 'completed' ? t('tasks.completedAt', { date: format('dateTime', task.completedAt) })
              : t('tasks.cancelledAt', { date: format('dateTime', task.cancelledAt) })}
          </span>
        )}
      </div>
    </li>
  )
}
