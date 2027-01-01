// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { deadlineState } from '../tasks/taskView.js'
import UnscheduledTasks from './UnscheduledTasks.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Phase 5B (D3c): Unscheduled Tasks' deadline wording, pinned after its rule moved to deadlines.js, and the same verdict
// as My Tasks on the same tasks at the same moment. Synthetic data only.
const now = new Date('2100-04-05T06:00:00.000Z')
const task = (id, extra) => ({ id, title: 'Task ' + id, category: 'Inspection', status: 'unscheduled', type: 'flexible', deadline: null,
  slaDue: null, durationMinutes: 30, progress: { remainingMinutes: 30, unscheduledMinutes: 30 }, ...extra })
const tasks = [
  task('past', { deadline: '2100-04-05T05:00:00.000Z' }),
  task('exact', { deadline: '2100-04-05T06:00:00.000Z' }),
  task('slaPast', { deadline: '2100-04-09T09:00:00.000Z', slaDue: '2100-04-05T01:00:00.000Z' }),
  task('slaLater', { deadline: '2100-04-09T09:00:00.000Z', slaDue: '2100-04-06T01:00:00.000Z' }),
  task('later', { deadline: '2100-04-05T06:00:00.001Z', slaDue: '2100-04-07T01:00:00.000Z' }),
  task('none'),
]

let root
let node
afterEach(() => {
  act(() => root?.unmount())
  node?.remove()
})

describe('Unscheduled Tasks deadlines', () => {
  it('reads as before the move, and marks overdue exactly the tasks My Tasks counts as overdue', async () => {
    node = document.body.appendChild(document.createElement('div'))
    root = createRoot(node)
    await act(async () => root.render(
      <FluentProvider theme={webLightTheme}>
        <UnscheduledTasks wide open onClose={() => {}} tasks={tasks} loading={false} error={null} filtered={false} viewDuty={() => {}}
          mine priorityFactors={[]} deadlineLabel={(value) => value} now={now} canDrag={false} />
      </FluentProvider>,
    ))
    const shown = [...document.querySelectorAll('.planning-task-timing > span:first-child')]
    expect(shown.map((item) => [item.textContent, item.dataset.overdue])).toEqual([
      ['Overdue · 2100-04-05T05:00:00.000Z', 'true'],
      ['Overdue · 2100-04-05T06:00:00.000Z', 'true'],
      ['SLA overdue · 2100-04-05T01:00:00.000Z', 'true'],
      ['SLA due 2100-04-06T01:00:00.000Z', 'false'],
      ['Due 2100-04-05T06:00:00.001Z', 'false'],
      ['No deadline', 'false'],
    ])
    expect(shown.map((item) => item.dataset.overdue === 'true')).toEqual(tasks.map((item) => deadlineState(item, now).state === 'overdue'))
  })
})
