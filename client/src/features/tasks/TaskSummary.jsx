import { CheckmarkCircle20Regular, Clock20Regular, ErrorCircle20Regular, TaskListLtr20Regular } from '@fluentui/react-icons'
import { useT } from '../../lib/i18n.js'

const CARDS = [
  { key: 'active', tone: 'brand', Icon: TaskListLtr20Regular },
  { key: 'today', tone: 'warning', Icon: Clock20Regular },
  { key: 'overdue', tone: 'danger', Icon: ErrorCircle20Regular },
  { key: 'completed', tone: 'success', Icon: CheckmarkCircle20Regular },
]

// The four summary cards (§7; cards instead of the counter strip at the user's request, 31 Dec 2026). Each card is a
// toggle that filters the list. While the list first loads the cards keep their place without a number, so nothing moves
// when it arrives and no zero is shown that is not true.
export default function TaskSummary({ counts, pressed, loading, onSelect }) {
  const t = useT()
  return (
    <div className="my-tasks-summary" role="group" aria-label={t('tasks.counter.label')} aria-busy={loading || undefined}>
      {CARDS.map(({ key, tone, Icon }) => {
        const head = (
          <span className="my-tasks-counter-head">
            <Icon className="my-tasks-counter-icon" aria-hidden="true" />
            <span className="my-tasks-counter-label">{t('tasks.counter.' + key)}</span>
          </span>
        )
        return loading ? (
          <div key={key} className="my-tasks-card my-tasks-card-placeholder" data-tone={tone} aria-hidden="true">
            {head}
            <span className="my-tasks-placeholder-value" />
          </div>
        ) : (
          <button key={key} type="button" className="my-tasks-card my-tasks-counter" data-tone={tone} data-count={counts[key]}
            aria-pressed={pressed === key} onClick={() => onSelect(key)}>
            {head}
            <span className="my-tasks-counter-value">{counts[key]}</span>
          </button>
        )
      })}
    </div>
  )
}
