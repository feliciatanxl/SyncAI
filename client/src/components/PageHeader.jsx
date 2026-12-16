import { ChevronRight16Regular } from '@fluentui/react-icons'
import { useT } from '../lib/i18n.js'

// Consistent enterprise page header bar shared across authenticated portal views.
// `breadcrumbs` renders clickable workflow navigation above the title; `children` go on the right (HeroStat summaries or actions).
export default function PageHeader({ icon, eyebrow, title, badge, description, breadcrumbs, children }) {
  const t = useT()
  return (
    <header className="page-hero">
      {Array.isArray(breadcrumbs) && breadcrumbs.length > 0 && (
        <nav className="page-breadcrumbs" aria-label={t('nav.breadcrumbs')}>
          <ol>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1
              return (
                <li key={`${crumb.label}-${idx}`}>
                  {idx > 0 && <ChevronRight16Regular className="page-breadcrumb-sep" aria-hidden="true" />}
                  {crumb.onClick && !isLast ? (
                    <button type="button" className="page-breadcrumb-link" onClick={crumb.onClick}>
                      {crumb.label}
                    </button>
                  ) : (
                    <span aria-current={isLast ? 'page' : undefined}>{crumb.label}</span>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>
      )}
      <div className="page-hero-row">
        {icon && <span className="page-hero-icon" aria-hidden="true">{icon}</span>}
        <div className="page-hero-text">
          {eyebrow && <p className="page-hero-eyebrow">{eyebrow}</p>}
          <h1>{title} {badge}</h1>
          {description && <p>{description}</p>}
        </div>
        {children && <div className="page-hero-aside">{children}</div>}
      </div>
    </header>
  )
}

export function HeroStat({ value, label, tone }) {
  return (
    <div className={`hero-stat ${tone ? `hero-stat-${tone}` : ''}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}
