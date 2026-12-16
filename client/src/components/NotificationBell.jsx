import { useRef, useState } from 'react'
import { Popover, PopoverSurface, PopoverTrigger, Spinner } from '@fluentui/react-components'
import { Alert20Filled, Alert20Regular, ArrowRight16Regular } from '@fluentui/react-icons'
import { useT } from '../lib/i18n.js'

const SEEN_KEY = 'syncai.notifications.seen'

function readSeen(userId) {
  try {
    return new Set(JSON.parse(localStorage.getItem(`${SEEN_KEY}.${userId}`)) ?? [])
  } catch {
    return new Set()
  }
}

// In-app notifications in the header. Supports server-backed persistent `read` + `onMarkRead` when supplied,
// falling back to browser-local convenience storage for portals without a notification endpoint.
export default function NotificationBell({ userId, items, onOpen, onMarkRead, loading = false, error = null, onRetry }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('all')
  const [seen, setSeen] = useState(() => readSeen(userId))
  const tabRefs = useRef({})

  const isUnread = (n) => (typeof n.read === 'boolean' && onMarkRead ? !n.read && !seen.has(n.id) : !seen.has(n.id))
  const unreadItems = items.filter(isUnread)
  const shown = filter === 'unread' ? unreadItems : items

  const saveLocal = (next) => {
    setSeen(next)
    try { localStorage.setItem(`${SEEN_KEY}.${userId}`, JSON.stringify([...next])) } catch { /* storage blocked: keep in memory */ }
  }
  const markRead = (ids) => {
    const clean = ids.filter(Boolean)
    if (!clean.length) return
    saveLocal(new Set([...seen, ...clean]))
    onMarkRead?.(clean)
  }
  const go = (n) => {
    markRead([n.id])
    setOpen(false)
    onOpen(n.section, n)
  }
  const tabs = [['all', t('notif.all', { n: items.length })], ['unread', t('notif.unread', { n: unreadItems.length })]]

  const handleTabKeyDown = (e, currentId) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const nextId = e.key === 'Home'
      ? 'all'
      : e.key === 'End'
        ? 'unread'
        : currentId === 'all' ? 'unread' : 'all'
    setFilter(nextId)
    tabRefs.current[nextId]?.focus()
  }

  return (
    <Popover open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-end" withArrow={false}>
      <PopoverTrigger disableButtonEnhancement>
        <button type="button" className="notif-trigger" aria-label={unreadItems.length ? t('notif.labelUnread', { n: unreadItems.length }) : t('notif.label')}>
          <Alert20Filled aria-hidden="true" />
          {unreadItems.length > 0 && <span className="notif-count" aria-hidden="true">{unreadItems.length > 9 ? '9+' : unreadItems.length}</span>}
        </button>
      </PopoverTrigger>
      <PopoverSurface className="notif-card" aria-label={t('notif.title')}>
        <div className="notif-head">
          <div className="notif-head-text">
            <h2>{t('notif.title')}</h2>
            <p>{t('notif.unreadCount', { n: unreadItems.length })}</p>
          </div>
          {unreadItems.length > 0 && (
            <button type="button" className="notif-link" onClick={() => markRead(unreadItems.map((n) => n.id))}>{t('notif.markRead')}</button>
          )}
        </div>

        <div className="notif-tabs" role="tablist" aria-label={t('notif.title')}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              ref={(el) => { tabRefs.current[id] = el }}
              id={`notif-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={filter === id}
              aria-controls="notif-tabpanel"
              tabIndex={filter === id ? 0 : -1}
              className="notif-tab"
              onClick={() => setFilter(id)}
              onKeyDown={(e) => handleTabKeyDown(e, id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div id="notif-tabpanel" role="tabpanel" aria-labelledby={`notif-tab-${filter}`} className="notif-tabpanel">
          {loading && items.length === 0 ? (
            <div className="notif-empty"><Spinner size="tiny" label={t('app.loading')} /></div>
          ) : error ? (
            <div className="notif-empty">
              <span>{t('notif.loadError')}</span>
              {onRetry && <button type="button" className="notif-link" onClick={onRetry}>{t('app.retry')}</button>}
            </div>
          ) : shown.length === 0 ? (
            <p className="notif-empty"><Alert20Regular aria-hidden="true" /> {filter === 'unread' && items.length ? t('notif.noneUnread') : t('notif.empty')}</p>
          ) : (
            <ul className="notif-list">
              {shown.map((n) => {
                const unread = isUnread(n)
                return (
                  <li key={n.id} className={`notif-item${unread ? ' is-unread' : ''}`}>
                    <div className="notif-item-head">
                      <strong>{n.title}</strong>
                      {n.tag && <span className={`notif-tag tone-${n.tone ?? 'info'}`}>{n.tag}</span>}
                    </div>
                    {n.detail && <p className="notif-detail">{n.detail}</p>}
                    <div className="notif-item-actions">
                      <button type="button" className="notif-link" onClick={() => go(n)}>{n.action} <ArrowRight16Regular aria-hidden="true" /></button>
                      {unread && <button type="button" className="notif-link" onClick={() => markRead([n.id])}>{t('notif.markOne')}</button>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </PopoverSurface>
    </Popover>
  )
}
