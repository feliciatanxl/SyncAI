const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit', hour12: true })

function clock(value) {
  const parts = Object.fromEntries(time.formatToParts(value).map(({ type, value }) => [type, value]))
  return { text: `${parts.hour}:${parts.minute}`, period: parts.dayPeriod.toLowerCase() }
}

export function formatDuplicateSlot(start, end) {
  const from = new Date(start), to = new Date(end)
  if (!start || !end || !Number.isFinite(+from) || !Number.isFinite(+to)) return ''
  const first = clock(from), last = clock(to)
  if (date.format(from) !== date.format(to)) return `${date.format(from)} · ${first.text} ${first.period} – ${date.format(to)} · ${last.text} ${last.period} SGT`
  return `${date.format(from)} · ${first.text}${first.period === last.period ? '' : ' ' + first.period}–${last.text} ${last.period} SGT`
}
