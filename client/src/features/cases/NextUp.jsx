import { useState } from 'react'
import { Badge, Button } from '@fluentui/react-components'
import { ArrowRight16Regular, CheckmarkCircle24Regular, Flash20Regular } from '@fluentui/react-icons'
import { useT } from '../../lib/i18n.js'
import { caseStage, detectFollowUps } from './caseLogic.js'
import { CountBadge, Countdown, UrgencyBadge } from './CaseViews.jsx'

// The few cases to work on first this shift, in priority order, each with one obvious button.
// Note: preserves client-approved deadline-first order while surfacing a distinct Safety-Critical indicator.
export default function NextUp({ cases, now, officerName, onStart }) {
  const t = useT()
  const [showAll, setShowAll] = useState(false)
  const queue = cases.filter((c) => caseStage(c) !== 'closed')
  const safetyCritical = queue.filter((c) => c.urgency === 'critical').length
  const next = showAll ? queue : queue.slice(0, 3)
  return (
    <details id="next-up" className="panel case-next case-collapsible">
      <summary className="panel-head">
        <h2 id="next-h">
          <Flash20Regular /> {t('cases.next.title')} <CountBadge n={queue.length} urgent />
          {safetyCritical > 0 && (
            <Badge appearance="tint" color="danger" size="small" className="case-safety-flag">
              {t('cases.next.safetyCritical', { n: safetyCritical })}
            </Badge>
          )}
        </h2>
      </summary>
      <p className="muted small case-queue-note">{t('cases.next.lead')}</p>
      {next.length === 0 ? (
        <p className="empty"><CheckmarkCircle24Regular /> {t('cases.next.clear')}</p>
      ) : (
        <>
          <ol className="next-list">
            {next.map((c, i) => {
              const top = detectFollowUps(c, now)[0]
              return (
                <li key={c.id} className={`next-item urgency-${c.urgency}`}>
                  <span className="next-rank" aria-hidden="true">{i + 1}</span>
                  <div className="next-main">
                    <div className="next-top">
                      <span className="case-id">{c.number}</span>
                      <UrgencyBadge urgency={c.urgency} />
                      <Countdown due={c.deadline} now={now} />
                    </div>
                    <strong className="case-title">{c.title}</strong>
                    <span className="muted small">{[c.block, c.unit].filter(Boolean).join(' · ') || c.estate || '—'} · {officerName(c.ownerId)}</span>
                    <p className="next-step small"><strong>{t('cases.next')}:</strong> {top ? top.nextStep : t('cases.next.review')}</p>
                  </div>
                  <Button
                    appearance={i === 0 ? 'primary' : 'secondary'}
                    size="small"
                    icon={<ArrowRight16Regular />}
                    iconPosition="after"
                    onClick={() => onStart(c.id, top ? 'followUps' : 'overview')}
                    aria-label={t('cases.next.startNamed', { case: c.number })}
                  >
                    {t('cases.next.start')}
                  </Button>
                </li>
              )
            })}
          </ol>
          {queue.length > 3 && (
            <div className="radar-more-wrap">
              <Button appearance="subtle" size="small" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                {showAll ? t('cases.radar.less') : t('cases.next.more', { n: queue.length })}
              </Button>
            </div>
          )}
        </>
      )}
    </details>
  )
}
