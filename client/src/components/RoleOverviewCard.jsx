import { useId } from 'react'
import { Avatar, Badge, Button } from '@fluentui/react-components'
import { ArrowRight16Regular, PeopleTeam20Regular, Person24Regular, ShieldPerson20Regular } from '@fluentui/react-icons'
import { useT } from '../lib/i18n.js'

export default function RoleOverviewCard({ me, onViewTeam }) {
  const t = useT()
  const headingId = useId()
  if (me.status !== 'active') return null

  const manager = me.role === 'manager'
  const teams = (me.teams ?? []).filter((team) => team.kind === me.role)
  const assigned = teams[0]

  return (
    <section className="panel member-side role-overview" aria-labelledby={headingId}>
      <header className="role-overview-header">
        <h2 id={headingId}>{t('member.role.title')}</h2>
        <Badge appearance="tint" color="brand">{t(`role.${me.role}`)}</Badge>
      </header>
      <div className="role-overview-identity">
        <span className="role-overview-icon" aria-hidden="true">{manager ? <ShieldPerson20Regular /> : <Person24Regular />}</span>
        <div className="role-overview-title">
          <p className="role-overview-designation">{t(`member.designation.${me.role}`)}</p>
          <p className="muted role-overview-description">{t(`member.roleSummary.${me.role}`)}</p>
        </div>
      </div>
      <div className="role-overview-section">
        <div className="role-overview-section-header">
          <h3>{manager ? t('member.managedTeams', { count: teams.length }) : t('member.assignedTeam')}</h3>
          {manager && assigned && (
            <Button className="role-overview-action" appearance="transparent" icon={<ArrowRight16Regular />} iconPosition="after" onClick={onViewTeam}>
              {t('nav.team')}
            </Button>
          )}
        </div>
        {assigned ? (
          <ul>
            {(manager ? teams : [assigned]).map((team) => (
              <li key={team.id}>
                <span className="role-overview-row-icon" aria-hidden="true"><PeopleTeam20Regular /></span>
                <span>{team.name}</span>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t(manager ? 'member.noTeamManager' : 'member.noTeam')}</p>}
      </div>
      {!manager && assigned && (
        <div className="role-overview-section">
          <h3>{t('member.yourManagers')}</h3>
          {assigned.managers?.length ? (
            <ul>
              {assigned.managers.map((person) => {
                const name = person.displayName || person.email || t('app.unnamed')
                return <li key={person.id}><Avatar name={name} size={28} color="colorful" aria-hidden="true" /><span>{name}</span></li>
              })}
            </ul>
          ) : <p className="muted">{t('teams.noManagers')}</p>}
        </div>
      )}
    </section>
  )
}
