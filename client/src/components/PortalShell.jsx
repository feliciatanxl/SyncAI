import { useEffect, useState } from 'react'
import { Button, Tooltip } from '@fluentui/react-components'
import { Info20Regular, PanelLeftContract20Regular, PanelLeftExpand20Regular } from '@fluentui/react-icons'
import AccountMenu from './AccountMenu.jsx'
import NotificationBell from './NotificationBell.jsx'
import { BrandLink } from './Brand.jsx'
import { useT } from '../lib/i18n.js'

const COLLAPSE_KEY = 'syncai.sidebarCollapsed'

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === 'true'
  } catch {
    return false
  }
}

// Shared authenticated enterprise shell: top command bar, collapsible left navigation rail
// (scrollable strip on small screens), notification center, account card, and main workspace.
export default function PortalShell({
  tag,
  sections,
  section,
  onSection,
  badges = {},
  account,
  notifications,
  notificationProps,
  userId,
  topBanner,
  children,
}) {
  const t = useT()
  const [collapsed, setCollapsed] = useState(readCollapsed)

  useEffect(() => {
    try { localStorage.setItem(COLLAPSE_KEY, String(collapsed)) } catch { /* ignore blocked storage */ }
  }, [collapsed])

  useEffect(() => {
    if (typeof document === 'undefined' || !section) return
    const label = t(`nav.${section}`)
    if (label && label !== `nav.${section}`) {
      document.title = `${label} · SyncAI`
    }
  }, [section, t])

  return (
    <div className={`portal${collapsed ? ' is-nav-collapsed' : ''}`}>
      <a className="skip-link" href="#main">{t('nav.skipToMain')}</a>
      <header className="portal-header">
        <Button
          appearance="subtle"
          size="small"
          className="portal-collapse-btn"
          icon={collapsed ? <PanelLeftExpand20Regular /> : <PanelLeftContract20Regular />}
          aria-expanded={!collapsed}
          aria-controls="portal-sidebar-nav"
          aria-label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
          title={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
          onClick={() => setCollapsed((v) => !v)}
        />
        <BrandLink />
        {tag && <span className="portal-tag">{tag}</span>}
        <div className="portal-account">
          {notifications && <NotificationBell key={userId} userId={userId} items={notifications} onOpen={onSection} {...notificationProps} />}
          <AccountMenu {...account} />
        </div>
      </header>

      <div className="portal-body">
        <nav id="portal-sidebar-nav" className="portal-nav" aria-label={t('app.portal')}>
          <div className="portal-nav-list">
            {sections.map((s) => {
              const label = t(`nav.${s.id}`)
              const active = section === s.id
              const item = (
                <button
                  key={s.id}
                  type="button"
                  className="portal-nav-item"
                  aria-current={active ? 'page' : undefined}
                  aria-label={collapsed ? label : undefined}
                  onClick={() => onSection(s.id)}
                >
                  <span className="portal-nav-icon" aria-hidden="true">{s.icon}</span>
                  <span className="portal-nav-label">{label}</span>
                  {badges[s.id] && <span className="portal-nav-badge">{badges[s.id]}</span>}
                </button>
              )
              return collapsed ? (
                <Tooltip key={s.id} content={label} relationship="label" positioning="after">
                  {item}
                </Tooltip>
              ) : item
            })}
          </div>
          {!collapsed && (
            <p className="portal-nav-note small">
              <Info20Regular aria-hidden="true" /> <span>{t('nav.note')}</span>
            </p>
          )}
        </nav>

        <main id="main" className="portal-main" tabIndex={-1}>
          {topBanner}
          {children}
        </main>
      </div>
    </div>
  )
}
