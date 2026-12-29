import { Warning12Filled } from '@fluentui/react-icons'
import { dayName, describeDay, duration, headerLabels, loadState, meterParts, reviewDays } from './workload.js'

// Phase 3D.2 Sub-batch 4D (B012, F-07, F-47): per-day workload, as the server counts it, in the Work Week and Day view
// headers and in the schedule review. Accepted and proposed work are kept apart; nothing is counted here.

// One compact line and a thin meter under a day's date in the calendar header. The words carry the state, so colour is
// never the only signal, and the full sentence is read out and shown on hover.
export function DayLoad({ day }) {
  const state = loadState(day)
  const { full, short, extra } = headerLabels(day)
  const meter = meterParts(day)
  const description = describeDay(day)
  return (
    <span className="planning-day-load" data-state={state} data-outlook={day.outlook}
      data-proposed={day.proposedMinutes > 0 || undefined} title={description}>
      <span className="planning-day-load-text" aria-hidden="true">
        {state === 'over' && <Warning12Filled className="planning-day-load-icon" />}
        <span className="planning-day-load-full">{full}</span>
        <span className="planning-day-load-short">{short}</span>
        {day.working && day.outlook !== 'confirmed' && <span className="planning-day-load-unknown">?</span>}
        {extra && <span className="planning-day-load-extra">{extra}</span>}
      </span>
      {day.working && (
        <span className="planning-day-meter" aria-hidden="true">
          <span className="planning-day-meter-committed" style={{ inlineSize: meter.committed + '%' }} />
          {meter.proposed > 0 && <span className="planning-day-meter-proposed" style={{ inlineSize: meter.proposed + '%' }} />}
        </span>
      )}
      <span className="visually-hidden">{'Workload. ' + description}</span>
    </span>
  )
}

const remainingCell = (day) => day.working ? day.excessMinutes > 0
  ? <><Warning12Filled className="planning-workload-icon" aria-hidden="true" /> {duration(day.excessMinutes)} over</>
  : duration(day.remainingMinutes) : 'Non-working day'

// The review's compact per-day table: committed, proposed, limit and what remains, with the period's totals. Excess is
// reported for each day separately, so unused capacity on another day never offsets it.
export function DailyWorkloadTable({ days, period, proposal = true }) {
  const rows = reviewDays(days)
  if (!rows.length) return null
  const over = period.overLimit ?? []
  const travel = rows.some((day) => day.travelMinutes > 0 || day.proposedTravelMinutes > 0)
  return (
    <div className="planning-workload" role="group" aria-labelledby="planning-workload-heading">
      <h4 id="planning-workload-heading">Daily workload</h4>
      <table className="planning-workload-table">
        <thead>
          <tr><th scope="col">Day</th><th scope="col">Committed</th>{proposal && <th scope="col">Proposed</th>}
            <th scope="col">Limit</th><th scope="col">Remaining</th></tr>
        </thead>
        <tbody>
          {rows.map((day) => (
            <tr key={day.date} data-state={loadState(day)}>
              <th scope="row">{dayName(day.date)}</th>
              <td>{duration(day.committedMinutes)}</td>
              {proposal && <td>{day.proposedMinutes ? '+' + duration(day.proposedMinutes) : '—'}</td>}
              <td>{day.working ? duration(day.limitMinutes) : '—'}</td>
              <td>{remainingCell(day)}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{duration(period.committedMinutes)}</td>
              {proposal && <td>{period.proposedMinutes ? '+' + duration(period.proposedMinutes) : '—'}</td>}
              <td>{duration(period.limitMinutes)}</td>
              <td>{duration(period.remainingMinutes)}</td>
            </tr>
          </tfoot>
        )}
      </table>
      {travel && <p className="planning-review-secondary planning-workload-travel">Committed and proposed times include travel before field visits.</p>}
      {over.length > 0 && (
        <p className="planning-workload-over">
          <Warning12Filled className="planning-workload-icon" aria-hidden="true" />{' '}
          Over the daily limit: {over.map(({ date, excessMinutes }) => `${dayName(date)} by ${duration(excessMinutes)}`).join(', ')}.
          {rows.length > 1 && ' Remaining capacity on other days doesn’t offset it.'}
        </p>
      )}
      {period.outlook !== 'confirmed' && (
        <p className="planning-review-secondary">Outlook couldn’t be verified, so meetings may be missing and free time isn’t confirmed.</p>
      )}
    </div>
  )
}

const PARTS = [
  ['recordedMinutes', 'Recorded work'],
  ['travelMinutes', 'Travel'],
  ['bookedMinutes', 'Booked appointments'],
  ['plannedMinutes', 'Accepted blocks'],
  ['outlookMinutes', 'Outlook meetings'],
]

// One day's committed time by kind (each minute counted once), its actual effort, hours and free time.
function DayBreakdown({ day }) {
  const parts = PARTS.filter(([field]) => day[field] > 0).map(([field, label]) => {
    if (field === 'recordedMinutes') return label + ' ' + duration(day[field]) + ` (actual effort ${duration(day.actualMinutes)})`
    if (field === 'travelMinutes' && day.recordedTravelMinutes > 0) return label + ' ' + duration(day[field]) + ` (${duration(day.recordedTravelMinutes)} recorded)`
    return label + ' ' + duration(day[field])
  })
  if (day.proposedTravelMinutes > 0) parts.push(`Proposed travel ${duration(day.proposedTravelMinutes)}`)
  if (day.working) {
    parts.push('Working time ' + duration(day.workingMinutes) + (day.hours?.temporary ? ' (temporary hours)' : ''))
    if (day.unavailableMinutes > 0) parts.push('Unavailable ' + duration(day.unavailableMinutes))
    parts.push(day.freeMinutes === null ? 'Free time not confirmed' : 'Free time ' + duration(day.freeMinutes))
  }
  return <li><strong>{dayName(day.date)}</strong> {parts.join(' · ')}</li>
}

// Inside the review's collapsed "Capacity and workload": why recorded work and travel use the limit (F-47), each day by
// kind, and the period's confirmed free time, which can be less than its remaining capacity.
export function WorkloadDetails({ days, period, children }) {
  const shown = reviewDays(days)
  return (
    <>
      <p className="planning-workload-note">
        Recorded work keeps its original calendar reservation. Actual effort determines how much of the duty remains unfinished.
        Travel before field visits also uses the daily limit.
      </p>
      <dl className="planning-details">
        <dt>Confirmed free time</dt>
        <dd>{period.freeMinutes === null ? 'Not confirmed: Outlook unverified' : duration(period.freeMinutes)}</dd>
        <dt>Actual effort recorded</dt><dd>{duration(period.actualMinutes)}</dd>
        {children}
      </dl>
      <p className="planning-review-secondary">
        Remaining capacity is what the daily limit still allows. Working hours, lunch, unavailable periods, Outlook meetings and
        appointment windows can leave less free time than that.
      </p>
      {shown.length > 0 && <ul className="planning-workload-breakdown">{shown.map((day) => <DayBreakdown key={day.date} day={day} />)}</ul>}
    </>
  )
}
