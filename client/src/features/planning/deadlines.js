// A duty's effective deadline, as the planner uses it: the earlier of its deadline and its SLA due time, where they exist,
// and whether that is the SLA. Both are UTC timestamps from the server, so the earlier sorts first. Shared by Unscheduled
// Tasks and My Tasks (Phase 5B, D3c), so both show the same deadline; moved unchanged from UnscheduledTasks.jsx.
export function effectiveDue(duty) {
  const due = [duty.deadline, duty.slaDue].filter(Boolean).sort()[0]
  return { due, sla: due && due === duty.slaDue }
}

// Overdue once the effective deadline is at or before now, as Unscheduled Tasks has always shown it.
export const isOverdue = (due, now) => due && Date.parse(due) <= +now
