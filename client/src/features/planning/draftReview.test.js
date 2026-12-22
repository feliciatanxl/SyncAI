import { describe, expect, it } from 'vitest'
import { actionableDraftInsights, groupScheduledDuties } from './draftReview.js'

describe('draft review presentation', () => {
  it('counts a split duty once and preserves its segment order and details', () => {
    const entries = [
      { assignmentId: 'split', title: 'Inspection', segmentIndex: 1 },
      { assignmentId: 'single', title: 'Follow-up', segmentIndex: 1 },
      { assignmentId: 'split', title: 'Inspection', segmentIndex: 2 },
    ]
    expect(groupScheduledDuties(entries)).toEqual([
      { id: 'split', title: 'Inspection', entries: [entries[0], entries[2]] },
      { id: 'single', title: 'Follow-up', entries: [entries[1]] },
    ])
  })

  it('consolidates follow-ups on a duty, prioritises deadline risk, and drops generic placement facts', () => {
    const highlight = (assignmentId, signal) => ({ assignmentId, signal })
    const unscheduled = [{ id: 'later', title: 'Report' }, { id: 'due', title: 'Inspection' }]
    const highlights = [highlight('scheduled', 'slot'), highlight('later', 'unscheduled'),
      highlight('due', 'unscheduled'), highlight('due', 'deadline_risk'), highlight('unknown', 'deadline_risk')]
    expect(actionableDraftInsights(highlights, unscheduled)).toEqual([
      { id: 'due', title: 'Inspection', deadlineRisk: true },
      { id: 'later', title: 'Report', deadlineRisk: false },
    ])
    expect(actionableDraftInsights([highlight('scheduled', 'priority')], unscheduled)).toEqual([])
  })
})
