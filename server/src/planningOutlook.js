const GRAPH = 'https://graph.microsoft.com'
const PATH = '/v1.0/me/calendarView'
const BUSY = new Set(['tentative', 'busy', 'oof', 'workingElsewhere', 'unknown'])
const TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)?$/

function boundary(stamp, allDay) {
  const match = typeof stamp?.dateTime === 'string' && stamp.dateTime.match(TIME)
  if (!match) return NaN
  if (allDay) {
    if (match[1].slice(11) !== '00:00:00' || Number(match[2] || 0) !== 0) return NaN
    return Date.parse(match[1].slice(0, 10) + 'T00:00:00+08:00')
  }
  const offset = match[3] || (stamp.timeZone === 'Singapore Standard Time' || stamp.timeZone === 'Asia/Singapore' ? '+08:00'
    : stamp.timeZone === 'UTC' ? 'Z' : null)
  return offset ? Date.parse(match[1] + '.' + (match[2] ?? '').padEnd(3, '0').slice(0, 3) + offset) : NaN
}

export function createPlanningOutlook({ clientId, clientSecret, fetchImpl = fetch, maxPages = 12 } = {}) {
  return async function readOutlook(officerId, range, auth) {
    if (!clientId || !clientSecret || !auth?.assertion || auth.officerId !== officerId
      || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(auth.tenantId)) return null
    const busy = []
    let complete = true
    try {
      const signal = AbortSignal.timeout(12_000)
      const response = await fetchImpl('https://login.microsoftonline.com/' + auth.tenantId + '/oauth2/v2.0/token', {
        method: 'POST', signal, redirect: 'error',
        body: new URLSearchParams({
          client_id: clientId, client_secret: clientSecret, assertion: auth.assertion,
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', requested_token_use: 'on_behalf_of',
          scope: GRAPH + '/Calendars.Read',
        }),
      })
      if (!response.ok) return null
      const { access_token: token } = await response.json()
      if (typeof token !== 'string' || !token) return null
      const query = new URLSearchParams({
        startDateTime: range.start, endDateTime: range.end, $top: '100',
        $select: 'start,end,isAllDay,isCancelled,showAs',
      })
      let next = GRAPH + PATH + '?' + query
      for (let page = 0; next && page < maxPages; page++) {
        const url = new URL(next)
        if (url.origin !== GRAPH || url.pathname !== PATH || url.username || url.password) return { range, complete: false, busy }
        const result = await fetchImpl(url, {
          signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + token, Prefer: 'outlook.timezone="Singapore Standard Time"' },
        })
        if (!result.ok) return { range, complete: false, busy }
        const data = await result.json()
        if (!Array.isArray(data.value)) return { range, complete: false, busy }
        for (const event of data.value) {
          if (event?.isCancelled === true || event?.showAs === 'free') continue
          const start = boundary(event?.start, event?.isAllDay)
          const end = boundary(event?.end, event?.isAllDay)
          if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
            complete = false
            continue
          }
          if (!BUSY.has(event.showAs)) complete = false
          busy.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() })
        }
        next = data['@odata.nextLink']
      }
      return { range, busy, complete: complete && !next }
    } catch {
      return { range, busy, complete: false }
    }
  }
}
