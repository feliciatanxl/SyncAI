export function groupScheduledDuties(entries) {
  const duties = new Map()
  for (const entry of entries) {
    const duty = duties.get(entry.assignmentId) ?? { id: entry.assignmentId, title: entry.title, entries: [] }
    duty.entries.push(entry)
    duties.set(duty.id, duty)
  }
  return [...duties.values()]
}

export function actionableDraftInsights(highlights, unscheduled) {
  const signalsByDuty = new Map()
  for (const { assignmentId, signal } of highlights) {
    if (signal !== 'deadline_risk' && signal !== 'unscheduled') continue
    const signals = signalsByDuty.get(assignmentId) ?? new Set()
    signals.add(signal)
    signalsByDuty.set(assignmentId, signals)
  }
  return unscheduled.flatMap(({ id, title }) => {
    const signals = signalsByDuty.get(id)
    if (!signals) return []
    return [{ id, title, deadlineRisk: signals.has('deadline_risk') }]
  }).sort((first, second) => Number(second.deadlineRisk) - Number(first.deadlineRisk))
}
